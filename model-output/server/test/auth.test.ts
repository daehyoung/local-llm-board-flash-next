import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createRateLimiter, rateLimitKey } from '../src/lib/rateLimit';
import { DEFAULT_RESERVED_ACCOUNT_NAMES, isReservedName, normalizeName, parseReservedAccountNames } from '../src/lib/reservedNames';
import { createTestContext, type TestContext } from './helpers';

/**
 * 인증(03-api §3, 01-permissions §1~4).
 * 변경 요청은 NFR-SEC-03에 따라 `Origin` 헤더를 넣는다. 값은 설정(`ctx.config.appOrigin`)과 같게 쓴다.
 */

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.close();
});

const PASSWORD = 'password123';

/** 변경 요청의 Origin 기준(NFR-SEC-03). 라우터가 검사하는 값과 같은 출처에서 읽는다. */
function origin(): string {
  return ctx.config.appOrigin;
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}@test.local`;
}

function signupPayload(overrides: Record<string, string> = {}): Record<string, string> {
  return { email: uniqueEmail('signup'), password: PASSWORD, displayName: '가입신청자', ...overrides };
}

/** Set-Cookie 헤더의 원문. 헤더가 여러 개면 배열로 온다(개행으로 이어 붙인다). */
function setCookieText(res: { headers: { [index: string]: unknown } }): string {
  const raw = res.headers['set-cookie'];
  if (raw === undefined) return '';
  return Array.isArray(raw) ? raw.map((line) => String(line)).join('\n') : String(raw);
}

/** 응답이 설정한 `sid` 쿠키 값(토큰 원문). 없거나 지워졌으면 빈 문자열. */
function sessionCookieValue(res: { headers: { [index: string]: unknown } }): string {
  const matched = /(?:^|[,;\s])sid=([^;,]*)/.exec(setCookieText(res));
  return matched?.[1] ?? '';
}

async function sessionRows(): Promise<{ id: string; user_id: string; expires_at: Date }[]> {
  const found = await ctx.pool.query('select id, user_id, expires_at from sessions order by created_at, id');
  return found.rows as { id: string; user_id: string; expires_at: Date }[];
}

async function passwordHashOf(email: string): Promise<string> {
  const found = await ctx.pool.query('select password_hash from users where lower(email) = $1', [
    email.trim().toLowerCase(),
  ]);
  return (found.rows[0] as { password_hash: string }).password_hash;
}

describe('FR-AUTH-01 회원가입', () => {
  it('FR-AUTH-01 가입에 성공하면 201과 User, sid 쿠키가 오고 바로 로그인 상태다', async () => {
    const payload = signupPayload({ displayName: '홍길동' });
    const agent = ctx.agent();

    const res = await agent.post('/api/auth/signup').set('Origin', origin()).send(payload);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: expect.any(Number),
      email: payload.email,
      displayName: '홍길동',
      role: 'user',
      status: 'active',
      createdAt: expect.any(String),
    });
    expect(res.body).not.toHaveProperty('password');
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(sessionCookieValue(res)).not.toBe('');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(payload.email);
  });

  it('FR-AUTH-01 이미 가입된 이메일(대소문자 무시)은 409 CONFLICT이고 회원은 한 명 그대로다', async () => {
    const user = await ctx.createUser({ email: 'duplicate@test.local' });
    const payload = signupPayload({ email: 'Duplicate@Test.local' });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: 'CONFLICT', message: expect.any(String) } });
    const count = await ctx.pool.query('select count(*)::int as n from users where lower(email) = $1', [user.email]);
    expect((count.rows[0] as { n: number }).n).toBe(1);
  });

  it('FR-AUTH-01 비밀번호 7자·표시 이름 1자는 400 VALIDATION_ERROR이고 details에 항목이 있다', async () => {
    const payload = signupPayload();

    const shortPassword = await request(ctx.app)
      .post('/api/auth/signup')
      .set('Origin', origin())
      .send({ ...payload, password: '1234567' });
    expect(shortPassword.status).toBe(400);
    expect(shortPassword.body.error.code).toBe('VALIDATION_ERROR');
    const passwordDetails = (shortPassword.body.error.details as { path: string; message: string }[]) ?? [];
    expect(passwordDetails.some((d) => d.path === 'password')).toBe(true);
    expect(passwordDetails.every((d) => /[가-힣]/.test(d.message))).toBe(true);

    const shortName = await request(ctx.app)
      .post('/api/auth/signup')
      .set('Origin', origin())
      .send({ ...payload, displayName: '길' });
    expect(shortName.status).toBe(400);
    expect(shortName.body.error.code).toBe('VALIDATION_ERROR');
    const nameDetails = (shortName.body.error.details as { path: string; message: string }[]) ?? [];
    expect(nameDetails.some((d) => d.path === 'displayName')).toBe(true);

    // 형식에서 걸린 요청은 회원으로 바뀌지 않는다.
    const count = await ctx.pool.query('select count(*)::int as n from users where lower(email) = $1', [
      payload.email.toLowerCase(),
    ]);
    expect((count.rows[0] as { n: number }).n).toBe(0);
  });
});

describe('FR-AUTH-02 로그인', () => {
  it('FR-AUTH-02 등록된 이메일·비밀번호로 로그인하면 200과 User, sid 쿠키가 온다', async () => {
    const user = await ctx.createUser({ displayName: '로그인회원' });

    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: user.id, email: user.email, displayName: '로그인회원', role: 'user' });
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(sessionCookieValue(res)).not.toBe('');
  });

  it('FR-AUTH-02 이메일이 없을 때와 비밀번호가 틀릴 때의 메시지가 같다', async () => {
    const user = await ctx.createUser();

    const noSuchEmail = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: uniqueEmail('nothere'), password: user.password });
    const wrongPassword = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: '틀린비밀번호8자이상' });

    expect(noSuchEmail.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(noSuchEmail.body).toEqual(wrongPassword.body);
    expect(noSuchEmail.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });
  });

  it('FR-AUTH-02 비활성 계정은 로그인할 수 없고 그 사실을 알린다(403)', async () => {
    const user = await ctx.createUser({ status: 'disabled' });

    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.stringContaining('비활성') } });
    expect(sessionCookieValue(res)).toBe('');
  });
});

describe('FR-AUTH-05 로그인 시도 제한', () => {
  it('FR-AUTH-05 같은 접속지에서 같은 이메일로 5번 실패하면 6번째는 맞는 비밀번호도 429', async () => {
    const user = await ctx.createUser({ password: 'rightpassword' });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const failed = await request(ctx.app)
        .post('/api/auth/login')
        .set('Origin', origin())
        .send({ email: user.email, password: '틀린비밀번호8자이상' });
      expect(failed.status, `${attempt}번째 실패`).toBe(401);
    }

    const blocked = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: 'rightpassword' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: { code: 'RATE_LIMITED', message: expect.any(String) } });
  });

  it('FR-AUTH-05 사이에 로그인이 성공해도 실패 기록은 남는다: 실패 4번 → 성공 → 실패 1번 → 맞는 비밀번호도 429', async () => {
    // 03-api §3의 2026-10-25 정정: 요구사항은 15분 안의 실패 횟수만 세므로 성공으로 기록을 지우지 않는다.
    const user = await ctx.createUser({ password: 'rightpassword' });
    const attempt = (password: string) =>
      request(ctx.app).post('/api/auth/login').set('Origin', origin()).send({ email: user.email, password });

    for (let attemptNumber = 1; attemptNumber <= 4; attemptNumber += 1) {
      const failed = await attempt('틀린비밀번호8자이상');
      expect(failed.status, `${attemptNumber}번째 실패`).toBe(401);
    }

    const success = await attempt('rightpassword');
    expect(success.status).toBe(200);

    const failedAgain = await attempt('틀린비밀번호8자이상');
    expect(failedAgain.status).toBe(401);

    // 이제 15분 안의 실패가 다섯 번이므로 맞는 비밀번호도 거부된다.
    const blocked = await attempt('rightpassword');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  /**
   * 03-api §3의 2026-10-25 정정(2026-10-25, I-4.1): 같은 키의 로그인은 키 단위 직렬화(`withKey`)로
   * 한 번에 하나씩 처리한다. 아래 두 테스트는 **실제 HTTP 요청을 `Promise.all`로 동시에** 보낸다.
   * 직렬화하지 않으면 20개가 모두 거부 판정을 함께 통과해 비밀번호를 대조하므로 첫 테스트가 실패한다.
   */
  it('FR-AUTH-05 실패 4번 뒤 틀린 비밀번호 20개를 동시에 보내면 401 하나와 429 열아홉이고, 그 뒤 맞는 비밀번호도 429', async () => {
    const user = await ctx.createUser({ password: 'rightpassword' });
    const attempt = (password: string) =>
      request(ctx.app).post('/api/auth/login').set('Origin', origin()).send({ email: user.email, password });

    for (let attemptNumber = 1; attemptNumber <= 4; attemptNumber += 1) {
      const failed = await attempt('틀린비밀번호8자이상');
      expect(failed.status, `${attemptNumber}번째 실패`).toBe(401);
    }

    const results = await Promise.all(Array.from({ length: 20 }, () => attempt('틀린비밀번호8자이상')));
    const codes = results.map((res) => res.status).sort((left, right) => left - right);

    // 첫 번째가 다섯 번째 실패가 되어 401. 그 뒤 열아홉은 잠을 기다린 뒤 거부 판정을 다시 보므로 429.
    expect(codes.filter((code) => code === 401), `401 개수: ${codes.join(',')}`).toHaveLength(1);
    expect(codes.filter((code) => code === 429), `429 개수: ${codes.join(',')}`).toHaveLength(19);
    expect(codes.every((code) => code === 401 || code === 429), `그 밖의 코드: ${codes.join(',')}`).toBe(true);

    const blocked = await attempt('rightpassword');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  }, 30_000);

  it('FR-AUTH-05 같은 키를 직렬화하는 동안에도 다른 이메일의 로그인은 200이고, 같은 키는 순서대로 세진다', async () => {
    const flooded = await ctx.createUser({ password: 'rightpassword' });
    const other = await ctx.createUser({ displayName: '다른이메일동시로그인' });

    let floodSettled = false;
    // 보낸 뒤 기다리지 않는다. 이 열두 개가 키 안에서 서로 기다린다.
    const flood = Promise.all(
      Array.from({ length: 12 }, () =>
        request(ctx.app)
          .post('/api/auth/login')
          .set('Origin', origin())
          .send({ email: flooded.email, password: '틀린비밀번호8자이상' }),
      ),
    ).then((responses) => {
      floodSettled = true;
      return responses.map((res) => res.status);
    });

    // 다른 키(다른 이메일)는 사슬에 들어가지 않는다. 열두 개가 다 끝나기 전에 답이 와야 한다.
    const otherRes = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: other.email, password: other.password });
    expect(otherRes.status, otherRes.text).toBe(200);
    expect(floodSettled, '같은 키의 시도가 모두 끝나기 전에 답해야 한다').toBe(false);

    // 같은 키는 순서가 정해진다: 실패는 다섯 번까지 401, 그 뒤는 429(429는 실패로 세지 않는다).
    const codes = (await flood).sort((left, right) => left - right);
    expect(codes.filter((code) => code === 401), `401 개수: ${codes.join(',')}`).toHaveLength(5);
    expect(codes.filter((code) => code === 429), `429 개수: ${codes.join(',')}`).toHaveLength(7);
  }, 30_000);

  it('FR-AUTH-05 제한은 그 키(접속지+이메일)만 건드리고 다른 이메일은 로그인된다', async () => {
    const blocked = await ctx.createUser({ password: 'rightpassword' });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(ctx.app)
        .post('/api/auth/login')
        .set('Origin', origin())
        .send({ email: blocked.email, password: '틀린비밀번호8자이상' });
    }
    const other = await ctx.createUser();

    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: other.email, password: other.password });

    expect(res.status).toBe(200);
  });
});

/** 시각을 분 단위로 고정하는 시계(시도 제한 규칙은 시각을 넣어서 판정한다). */
function fixedClock() {
  let stamp = 0;
  return {
    /** 시계를 그 분(분은 소수 허용)의 순간으로 옮긴다. */
    at(minute: number): number {
      stamp = Math.round(minute * 60 * 1000);
      return stamp;
    },
    now: (): number => stamp,
  };
}

describe('FR-AUTH-05 lib/rateLimit.ts 시도 제한 규칙(순수 함수)', () => {
  it('FR-AUTH-05 실패를 거슬러 세는 rolling 창: 0·14·16·17·18·19분 실패하면 19분 직후부터 거부한다', () => {
    const clock = fixedClock();
    const limiter = createRateLimiter({ now: clock.now });
    const key = rateLimitKey('127.0.0.1', 'rolling@test.local');

    for (const minute of [0, 14, 16, 17, 18]) {
      clock.at(minute);
      limiter.recordFailure(key);
      // 첫 실패부터 15분씩 창을 묶는 고정 창이라면 16~19분이 새 창에 있어 다섯 번이 안 된다. 여기서는 19분이 다섯 번째다.
      expect(limiter.isBlocked(key), `${minute}분 실패 직후`).toBe(false);
    }

    clock.at(19);
    limiter.recordFailure(key);
    expect(limiter.isBlocked(key)).toBe(true); // 19분 직후
    clock.at(19.5);
    expect(limiter.isBlocked(key)).toBe(true);

    clock.at(33.99); // 5번째 실패(19분) + 15분 직전
    expect(limiter.isBlocked(key)).toBe(true);
    clock.at(34);
    expect(limiter.isBlocked(key)).toBe(false);
  });

  it('FR-AUTH-05 거부는 5번째 실패 시각부터 15분: 0·1·2·3·14분 실패 뒤 28분에도 거부되고 29분에 풀린다', () => {
    const clock = fixedClock();
    const limiter = createRateLimiter({ now: clock.now });
    const key = rateLimitKey('127.0.0.1', 'blockuntil@test.local');

    for (const minute of [0, 1, 2, 3, 14]) {
      clock.at(minute);
      limiter.recordFailure(key);
    }
    expect(limiter.isBlocked(key)).toBe(true); // 14분(5번째 실패) 직후

    // 28분에는 거슬러 세면 실패가 14분 하나뿐이지만, 거부는 14분부터 15분 동안 계속된다.
    clock.at(28);
    expect(limiter.isBlocked(key)).toBe(true);
    clock.at(28.99);
    expect(limiter.isBlocked(key)).toBe(true);

    clock.at(29); // 14분 + 15분
    expect(limiter.isBlocked(key)).toBe(false);
  });

  it('FR-AUTH-05 성공으로 실패 기록을 지우지 않으므로 제한에 성공 초기화 메서드가 없다', () => {
    const limiter = createRateLimiter({ now: () => 0 });
    // 성공 경로에서 부를 `reset`/`clear`가 없다(03-api §3의 2026-10-25 정정).
    expect((limiter as unknown as Record<string, unknown>).reset).toBeUndefined();
    expect((limiter as unknown as Record<string, unknown>).clear).toBeUndefined();

    const key = rateLimitKey('127.0.0.1', 'nosuccess@test.local');
    for (let attempt = 0; attempt < 4; attempt += 1) limiter.recordFailure(key);
    expect(limiter.isBlocked(key)).toBe(false);

    // 여기에 성공이 끼어들어도(라우터가 실패 기록을 지우지 않으므로) 다섯 번째 실패에서 거부로 바뀐다.
    limiter.recordFailure(key);
    expect(limiter.isBlocked(key)).toBe(true);
  });
});

describe('FR-AUTH-03·FR-AUTH-04 로그인 상태', () => {
  it('FR-AUTH-04 /me는 로그인 전 401, 로그인 후 200이고 세션은 7일 후 만료된다', async () => {
    const user = await ctx.createUser();
    const agent = ctx.agent();

    const before = await agent.get('/api/auth/me');
    expect(before.status).toBe(401);
    expect(before.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });

    const login = await agent
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: user.password });
    expect(login.status).toBe(200);

    const after = await agent.get('/api/auth/me');
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({ id: user.id, email: user.email });
    expect(after.body).not.toHaveProperty('passwordHash');

    const rows = await sessionRows();
    const mine = rows.filter((row) => Number(row.user_id) === user.id);
    expect(mine).toHaveLength(1);
    const ttlMs = ctx.config.sessionTtlDays * 24 * 60 * 60 * 1000;
    // 만료까지 남은 시각 = 세션을 만든 시각 + SESSION_TTL_DAYS
    const left = new Date(mine[0].expires_at).getTime() - Date.now();
    expect(left).toBeGreaterThan(ttlMs - 5 * 60 * 1000);
    expect(left).toBeLessThanOrEqual(ttlMs);
  });

  it('FR-AUTH-03 로그아웃은 쿠키를 지우고 /me를 401로 바꾼다(서버에서도 세션이 사라진다)', async () => {
    const user = await ctx.createUser();
    const agent = await ctx.loginAs(user);

    const logout = await agent.post('/api/auth/logout').set('Origin', origin()).send();
    expect(logout.status).toBe(204);
    expect(sessionCookieValue(logout)).toBe(''); // 쿠키를 지운다(Set-Cookie의 값이 비어 있다).

    expect((await agent.get('/api/auth/me')).status).toBe(401);

    // 서버에서도 그 로그인 상태가 무효가 된다: 세션 행이 사라진다.
    const rows = await sessionRows();
    expect(rows.filter((row) => Number(row.user_id) === user.id)).toEqual([]);
  });

  it('FR-AUTH-03 로그아웃 전에 발급된 쿠키 값을 그대로 재사용해도 /me는 401', async () => {
    const user = await ctx.createUser();
    const login = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: user.password });
    const token = sessionCookieValue(login);
    expect(token).not.toBe('');
    expect((await request(ctx.app).get('/api/auth/me').set('Cookie', `sid=${token}`)).status).toBe(200);

    await request(ctx.app).post('/api/auth/logout').set('Origin', origin()).set('Cookie', `sid=${token}`).send();

    const reused = await request(ctx.app).get('/api/auth/me').set('Cookie', `sid=${token}`);
    expect(reused.status).toBe(401);
  });
});

describe('NFR-SEC-01~03 저장·전달', () => {
  it('NFR-SEC-01 DB의 password_hash에 비밀번호 원문이 없다', async () => {
    const password = 'Secret1234!';
    const payload = signupPayload({ password });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);
    expect(res.status).toBe(201);

    const stored = await passwordHashOf(payload.email);
    expect(stored).toMatch(/^scrypt\$/);
    expect(stored).not.toContain(password);
    expect(stored.split('$')).toHaveLength(6);
  });

  it('NFR-SEC-02 sid 쿠키는 HttpOnly이고 DB에 저장된 세션 id가 쿠키 값과 다르다', async () => {
    const user = await ctx.createUser();

    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(200);

    const cookieText = setCookieText(res);
    expect(cookieText).toMatch(/(^|[;,]\s*)sid=/);
    expect(cookieText).toMatch(/HttpOnly/i);
    expect(cookieText).toMatch(/SameSite=Lax/i);

    const token = sessionCookieValue(res);
    const rows = await sessionRows();
    const mine = rows.filter((row) => Number(row.user_id) === user.id);
    expect(mine).toHaveLength(1);
    const storedId = mine[0].id;
    expect(storedId).not.toBe(token);
    expect(storedId).toMatch(/^[0-9a-f]{64}$/);

    // 저장소에 있는 값(해시)을 쿠키로 보내도 로그인할 수 없다(NFR-SEC-02).
    const stolen = await request(ctx.app).get('/api/auth/me').set('Cookie', `sid=${storedId}`);
    expect(stolen.status).toBe(401);
  });

  it('NFR-SEC-03 변경 요청은 Origin이 없거나 다르면 403 FORBIDDEN, 같으면 통과한다', async () => {
    const user = await ctx.createUser();
    const body = { email: user.email, password: user.password };

    const noOrigin = await request(ctx.app).post('/api/auth/login').send(body);
    expect(noOrigin.status).toBe(403);
    expect(noOrigin.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    const otherOrigin = await request(ctx.app).post('/api/auth/login').set('Origin', 'http://evil.example').send(body);
    expect(otherOrigin.status).toBe(403);
    expect(otherOrigin.body.error.code).toBe('FORBIDDEN');

    const sameOrigin = await request(ctx.app).post('/api/auth/login').set('Origin', origin()).send(body);
    expect(sameOrigin.status).toBe(200);
  });
});

/** FR-AUTH-06의 설정 값 세 경우(없음·값 있음·빈 문자열)를 만들려고 `loadConfig`에 직접 넘기는 환경 변수. */
function configWithEnv(env: Record<string, string>): Config {
  const source: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'test' };
  delete source.RESERVED_ACCOUNT_NAMES; // 이 파일이 보는 환경 변수 값을 지우고 세 경우를 직접 만든다.
  return loadConfig({ ...source, ...env });
}

/** 그 설정을 쓰는 앱을 새로 만들어 가입을 보낸다(앱마다 금지 이름 목록이 따로 있다). */
async function signupWithEnv(config: Config, overrides: Record<string, string> = {}) {
  const res = await request(createApp(ctx.pool, config))
    .post('/api/auth/signup')
    .set('Origin', config.appOrigin)
    .send(signupPayload(overrides));
  return res;
}

async function userCountWithEmail(email: string): Promise<number> {
  const found = await ctx.pool.query('select count(*)::int as n from users where lower(email) = $1', [email.trim().toLowerCase()]);
  return (found.rows[0] as { n: number }).n;
}

describe('FR-AUTH-06 가입 금지 이름', () => {
  it('FR-AUTH-06 비교 모양: Admin·ad-min·admin01·ＡＤＭＩＮ·관리자 2는 목록 낱말과 같고 badminton·administration·1admin은 다르다', () => {
    const list = parseReservedAccountNames(undefined);
    expect(list).toEqual(
      DEFAULT_RESERVED_ACCOUNT_NAMES.map((name) => normalizeName(name)),
    );

    for (const value of ['Admin', 'ad-min', 'admin01', 'ＡＤＭＩＮ', '관리자 2', 'root', 'SYSTEM', '운영자!']) {
      expect(isReservedName(value, list), value).toBe(true);
    }
    for (const value of ['badminton', 'administration', '1admin', '관리자님', 'admin2님']) {
      expect(isReservedName(value, list), value).toBe(false);
    }

    // 정규화 규칙 그 자체(03-api §3).
    expect(normalizeName('ＡＤＭＩＮ')).toBe('admin');
    expect(normalizeName('관리자 2')).toBe('관리자');
    expect(normalizeName('admin01')).toBe('admin');
    expect(normalizeName('ad-min')).toBe('admin');
    expect(normalizeName('1admin')).toBe('1admin'); // 끝 숫자만 빠진다
    expect(normalizeName('admin.e2e')).toBe('admine2e'); // 기호가 빠진 뒤에도 다른 낱말이면 허용
  });

  it('FR-AUTH-06 표시 이름이 금지 이름(Admin)이면 400과 details.path=displayName이고 회원은 만들어지지 않는다', async () => {
    const payload = signupPayload({ displayName: 'Admin' });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const details = res.body.error.details as { path: string; message: string }[];
    expect(details).toEqual([{ path: 'displayName', message: '사용할 수 없는 표시 이름입니다.' }]);
    expect(await userCountWithEmail(payload.email)).toBe(0);
  });

  it('FR-AUTH-06 이메일 아이디가 금지 이름(admin@…)이면 400과 details.path=email이다', async () => {
    // 아이디(admin)가 목록에 있고 그 앞부분만 본다. 도메인은 이 테스트만의 주소다.
    const payload = signupPayload({ email: `admin@fr-auth-06.test`, displayName: '금시아님' });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);

    expect(res.status).toBe(400);
    const details = res.body.error.details as { path: string; message: string }[];
    expect(details).toEqual([{ path: 'email', message: '사용할 수 없는 이메일 아이디입니다.' }]);
    expect(await userCountWithEmail(payload.email)).toBe(0);

    // 이미 가입된 이메일과 같아도 409보다 금지 이름 검사가 먼저다(03-api §3의 순서).
    const existing = await ctx.createUser({ email: 'admin@dup-fr-auth-06.test' });
    const duplicated = await request(ctx.app)
      .post('/api/auth/signup')
      .set('Origin', origin())
      .send(signupPayload({ email: existing.email, displayName: '금시아님' }));
    expect(duplicated.status).toBe(400);
    expect((duplicated.body.error.details as { path: string }[])[0].path).toBe('email');
  });

  it('FR-AUTH-06 표시 이름과 이메일 아이디가 둘 다 걸리면 details가 두 항목이다', async () => {
    const payload = signupPayload({ email: 'admin@fr-auth-06-both.test', displayName: 'ＡＤＭＩＮＩＳＴＲＡＴＯＲ' });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);

    expect(res.status).toBe(400);
    const paths = (res.body.error.details as { path: string }[]).map((detail) => detail.path).sort();
    expect(paths).toEqual(['displayName', 'email']);
    expect(await userCountWithEmail(payload.email)).toBe(0);
  });

  it('FR-AUTH-06 목록 낱말과 다른 이름(badminton)과 같은 아이디가 아닌 이메일(admin.e2e@…)은 201로 가입된다', async () => {
    const payload = signupPayload({ email: `badminton-${Date.now().toString(36)}@fr-auth-06.test`, displayName: 'badminton' });

    const res = await request(ctx.app).post('/api/auth/signup').set('Origin', origin()).send(payload);
    expect(res.status).toBe(201);
    expect(res.body.displayName).toBe('badminton');

    // 기호가 빠진 뒤에도 목록 낱말과 다른 아이디는 허용된다.
    const dotted = await request(ctx.app)
      .post('/api/auth/signup')
      .set('Origin', origin())
      .send(signupPayload({ email: `admin.${randomUUID().slice(0, 8)}@fr-auth-06.test`, displayName: '점 있는 아이디' }));
    expect(dotted.status, dotted.text).toBe(201);
  });

  it('FR-AUTH-06 설정: 환경 변수가 없으면 기본 목록 8개, RESERVED_ACCOUNT_NAMES=foo면 admin 201·foo 400, 빈 문자열이면 admin 201', async () => {
    const none = configWithEnv({});
    expect(none.reservedAccountNames).toHaveLength(DEFAULT_RESERVED_ACCOUNT_NAMES.length);
    expect(none.reservedAccountNames).toContain('admin');

    const foo = configWithEnv({ RESERVED_ACCOUNT_NAMES: 'foo, 관리자' });
    expect(foo.reservedAccountNames).toEqual(['foo', '관리자']);

    const empty = configWithEnv({ RESERVED_ACCOUNT_NAMES: '' });
    expect(empty.reservedAccountNames).toEqual([]);

    // 기본 목록에는 `admin`이 걸린다.
    expect((await signupWithEnv(configWithEnv({}), { email: `admin@fr-auth-06-default.test`, displayName: '금시아님' })).status).toBe(400);

    // 목록을 `foo`로 바꾸면 `admin`은 통과하고 `foo`가 걸린다.
    const adminRes = await signupWithEnv(foo, { email: 'admin@fr-auth-06-foo.test', displayName: '금시아님' });
    expect(adminRes.status, adminRes.text).toBe(201);
    const fooRes = await signupWithEnv(foo, { email: 'foo@fr-auth-06-foo.test', displayName: '금시아님' });
    expect(fooRes.status).toBe(400);
    expect((fooRes.body.error.details as { path: string }[])[0].path).toBe('email');
    const fooName = await signupWithEnv(foo, { displayName: 'FOO 1' });
    expect(fooName.status).toBe(400);
    expect((fooName.body.error.details as { path: string }[])[0].path).toBe('displayName');
    expect(await userCountWithEmail('foo@fr-auth-06-foo.test')).toBe(0);

    // 빈 문자열은 빈 목록(아무도 막지 않는다).
    const unblocked = await signupWithEnv(empty, { email: 'admin@fr-auth-06-empty.test', displayName: 'Admin' });
    expect(unblocked.status, unblocked.text).toBe(201);
  });
});
