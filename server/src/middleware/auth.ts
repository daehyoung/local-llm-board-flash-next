import type { RequestHandler } from 'express';
import type { Pool } from 'pg';

import { AppError } from '../lib/errors';
import { hashSessionToken, readSessionCookie } from '../lib/session';
import { findSession } from '../repositories/sessions';
import type { UserRole } from '../repositories/users';

/**
 * 역할 판정(01-permissions §1). `null`은 비회원: 쿠키가 없거나, 세션이 없거나 만료됐거나, 사용자가 비활성이다.
 * 01-permissions §3은 이 타입의 자리를 `lib/permissions.ts`로 적지만 그 파일은 I-1.5의 할 일이므로
 * 여기 둔다(I-1.5의 `lib/permissions.ts`가 여기서 타입만 import 한다 — 타입 home을 두 곳에 두지 않는다).
 */
export type Role = UserRole;
export type Actor = { id: number; role: Role } | null;

declare global {
  namespace Express {
    interface Request {
      actor: Actor;
    }
  }
}

/**
 * 모든 `/api` 요청에서 쿠키 `sid`를 읽어 회원을 실체에 붙인다(01-permissions §4).
 * 세션이 없거나 만료되거나 사용자가 비활성이면 `actor = null`이고, 요청은 계속한다(비회원도 볼 수 있는 화면이 있다).
 */
export function loadActor(pool: Pool): RequestHandler {
  return async (req, _res, next) => {
    req.actor = null;
    const token = readSessionCookie(req.cookies);
    if (token === null) {
      next();
      return;
    }
    try {
      const session = await findSession(pool, hashSessionToken(token));
      if (session !== null && session.user.status === 'active') {
        req.actor = { id: session.user.id, role: session.user.role };
      }
    } catch (err) {
      next(err);
      return;
    }
    next();
  };
}

/** 로그인 필요(01-permissions §2). */
export const requireAuth: RequestHandler = (req, _res, next) => {
  if (req.actor === null) {
    throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
  }
  next();
};

/** 비회원 401, 회원인데 관리자가 아니면 403(01-permissions §4). */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.actor === null) {
    throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
  }
  if (req.actor.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', '권한이 없습니다.');
  }
  next();
};
