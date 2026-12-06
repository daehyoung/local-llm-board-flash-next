import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../config';
import { withTx } from '../db/tx';
import { AppError, isUniqueViolation, type ErrorDetail } from '../lib/errors';
import { hashPassword, verifyPassword } from '../lib/password';
import { emailIdPart, isReservedName } from '../lib/reservedNames';
import { rateLimitKey, type RateLimiter } from '../lib/rateLimit';
import {
  clearSessionCookie,
  hashSessionToken,
  newSessionToken,
  readSessionCookie,
  sessionExpiresAt,
  setSessionCookie,
} from '../lib/session';
import { requireAuth } from '../middleware/auth';
import { createSession, deleteExpiredSessions, deleteSession } from '../repositories/sessions';
import {
  createUser,
  findUserByEmail,
  findUserById,
  normalizeEmail,
  toPublicUser,
  type User,
} from '../repositories/users';

/**
 * 인증(03-api §3). 가입·로그인은 쿠키 `sid`를 설정하고, 로그아웃은 세션을 지운다.
 * `/api/auth/me`는 로그인 상태를 알려준다(FR-AUTH-04).
 */

/**
 * 가입 입력 규칙(03-api §3). 시드(`db/seed.ts`의 `ADMIN_*` 값)도 이 하나를 써서 같은 규칙으로 검사한다
 * (02-data-model §6의 2026-10-25 정정).
 */
export const signupSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, '이메일을 입력하세요.')
    .email('이메일 형식이 올바르지 않습니다.')
    .max(254, '이메일이 너무 깁니다.'),
  password: z
    .string()
    .min(8, '비밀번호는 8자 이상이어야 합니다.')
    .max(128, '비밀번호는 128자 이하여야 합니다.'),
  displayName: z
    .string()
    .trim()
    .min(2, '표시 이름은 2~30자여야 합니다.')
    .max(30, '표시 이름은 2~30자여야 합니다.'),
});

const RESERVED_DISPLAY_NAME_MESSAGE = '사용할 수 없는 표시 이름입니다.';
const RESERVED_EMAIL_ID_MESSAGE = '사용할 수 없는 이메일 아이디입니다.';

/** FR-AUTH-06: 형식 검사를 통과한 입력에서 금지 이름을 찾아 `details` 항목으로 만든다. 둘 다 걸리면 두 항목을 모두 준다. */
function reservedNameDetails(input: z.infer<typeof signupSchema>, list: readonly string[]): ErrorDetail[] {
  const details: ErrorDetail[] = [];
  if (isReservedName(emailIdPart(input.email), list)) details.push({ path: 'email', message: RESERVED_EMAIL_ID_MESSAGE });
  if (isReservedName(input.displayName, list)) details.push({ path: 'displayName', message: RESERVED_DISPLAY_NAME_MESSAGE });
  return details;
}

const loginSchema = z.object({
  email: z.string().trim().min(1, '이메일을 입력하세요.').email('이메일 형식이 올바르지 않습니다.'),
  password: z.string().min(1, '비밀번호를 입력하세요.').max(128, '비밀번호는 128자 이하여야 합니다.'),
});

/** 이메일이 없을 때와 비밀번호가 틀렸을 때 같은 메시지(FR-AUTH-02). */
const LOGIN_FAILED_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다.';

export function authRouter(pool: Pool, config: Config, limiter: RateLimiter): Router {
  const router = Router();

  // FR-AUTH-01: 가입하면 바로 로그인 상태가 된다(세션을 만들고 쿠키를 설정한다).
  router.post('/signup', async (req, res) => {
    const input = signupSchema.parse(req.body);

    // FR-AUTH-06: 형식 검사(400) → 금지 이름 검사(400) → 이메일 중복(409) 순서(03-api §3).
    // 시드는 이 검사를 하지 않으므로 `signupSchema`에 넣지 않고 여기에서만 본다(요구사항 FR-ADM-05의 단서).
    const reserved = reservedNameDetails(input, config.reservedAccountNames);
    if (reserved.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', '입력이 올바르지 않습니다.', reserved);
    }

    const passwordHash = await hashPassword(input.password);
    const token = newSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = sessionExpiresAt(config.sessionTtlDays);

    let user: User;
    try {
      user = await withTx(pool, async (client) => {
        const created = await createUser(client, {
          email: input.email,
          displayName: input.displayName,
          passwordHash,
        });
        await createSession(client, created.id, tokenHash, expiresAt);
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError(409, 'CONFLICT', '이미 가입된 이메일입니다.');
      }
      throw err;
    }

    setSessionCookie(res, token, config);
    res.status(201).json(user);
  });

  router.post('/login', async (req, res) => {
    const input = loginSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    // Express 5의 `req.ip`는 값이 없을 수 있다. 없으면 하나의 접속지로 묶는다(가진 정보로만 센다).
    const key = rateLimitKey(req.ip ?? 'unknown-ip', email);

    // FR-AUTH-05의 2026-10-25 정정: 같은 키의 로그인은 한 번에 하나씩 처리한다(03-api §3).
    // 거부 판정 → 사용자 조회 → 비밀번호 대조 → 실패 기록을 한 사슬 안에 넣는다. 판정과 기록 사이에
    // 조회·대조를 기다리므로, 직렬화하지 않으면 동시에 온 시도들이 같은 판정을 함께 통과해 5번을 넘긴다.
    // 다른 키(다른 이메일·접속지)는 기다리지 않는다.
    const user = await limiter.withKey(key, async () => {
      // FR-AUTH-05: 자격을 확인하기 전에 제한을 판정한다(제한 중이면 scrypt를 계산하지 않는다).
      if (limiter.isBlocked(key)) {
        throw new AppError(429, 'RATE_LIMITED', '로그인 시도 횟수를 초과했습니다. 15분 후에 다시 시도하세요.');
      }

      const found = await findUserByEmail(pool, email);
      const passwordOk = found !== null && (await verifyPassword(input.password, found.passwordHash));
      if (found === null || !passwordOk) {
        // 자격이 맞지 않는 실패만 세는다(FR-AUTH-05). 형식·출처 거부는 세지 않는다.
        limiter.recordFailure(key);
        throw new AppError(401, 'UNAUTHENTICATED', LOGIN_FAILED_MESSAGE);
      }
      return found;
    });

    // 비밀번호가 맞는 요청에서만 비활성 여부를 알려준다(FR-AUTH-02). 두 실패 경로는 구분하지 않는다.
    if (user.status !== 'active') {
      throw new AppError(403, 'FORBIDDEN', '비활성화된 계정입니다.');
    }

    // FR-AUTH-05의 2026-10-25 정정: 성공해도 실패 기록을 지우지 않는다(15분 안의 실패 횟수만 센다).
    const token = newSessionToken();
    await createSession(pool, user.id, hashSessionToken(token), sessionExpiresAt(config.sessionTtlDays));
    await deleteExpiredSessions(pool);

    setSessionCookie(res, token, config);
    res.status(200).json(toPublicUser(user));
  });

  // FR-AUTH-03: 서버에서도 그 로그인 상태를 무효로 한다. 이미 로그아웃 상태라도 204.
  router.post('/logout', async (req, res) => {
    const token = readSessionCookie(req.cookies);
    if (token !== null) {
      await deleteSession(pool, hashSessionToken(token));
    }
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const actor = req.actor;
    if (actor === null) {
      throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
    }
    const user = await findUserById(pool, actor.id);
    if (user === null) {
      throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
    }
    res.status(200).json(user);
  });

  return router;
}
