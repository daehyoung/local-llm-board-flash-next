import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import type { Pool } from 'pg';
import request, { type Agent } from 'supertest';

import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { createPool } from '../src/db/pool';
import { migrate } from '../src/db/migrate';
import { hashPassword } from '../src/lib/password';

/** 00-overview §7의 테스트 컨텍스트. 각 테스트 파일은 beforeAll에서 만들고 afterAll에서 close한다. */

export type TestRole = 'user' | 'admin';
export type TestStatus = 'active' | 'disabled';

export type CreateUserOptions = {
  email?: string;
  displayName?: string;
  password?: string;
  role?: TestRole;
  status?: TestStatus;
};

export type TestUser = {
  id: number;
  email: string;
  displayName: string;
  role: TestRole;
  status: TestStatus;
  /** 로그인 테스트가 쓰는 원문 비밀번호(DB에는 해시만 저장한다, NFR-SEC-01). */
  password: string;
};

export type TestContext = {
  pool: Pool;
  app: Express;
  config: Config;
  /** 테스트 회원을 DB에 넣는다. 이메일은 unique 위반을 피하려고 랜덤 접미를 넣는다. */
  createUser(options?: CreateUserOptions): Promise<TestUser>;
  /** 쿠키를 이어 쓰는 요청(변경 요청은 직접 Origin 헤더를 넣는다). */
  agent(): Agent;
  /** HTTP 로그인을 하고 쿠키를 이어 쓰는 agent를 돌려준다(00-overview §7). */
  loginAs(user: TestUser): Promise<Agent>;
  close(): Promise<void>;
};

export const DEFAULT_TEST_PASSWORD = 'password123';

/**
 * 테스트의 첨부 한도(FR-ATT-03). 한도를 넘는 요청을 **작은 파일로** 시험할 수 있게 실제 기본값(10MB·5개)보다 작게 둔다.
 * `test/attachments.test.ts`와 e2e(`playwright.config.ts`의 서버 env)가 같은 값으로 한도를 확인한다.
 */
export const TEST_ATTACHMENT_MAX_BYTES = 1024;
export const TEST_ATTACHMENT_MAX_COUNT = 3;

/**
 * 테스트 DB(board_test)의 스키마를 초기화하고 마이그레이션을 적용한 뒤 앱을 만든다.
 * 파일들이 같은 DB를 쓰므로 매번 초기화한다(00-overview §7). 개발용 DB(board)는 건드리지 않는다.
 */
export async function createTestContext(): Promise<TestContext> {
  const pool = createPool();
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(pool);

  // 첨부 한도는 테스트 값으로 강제로 바꾼다(환경 변수에 실제 값이 있어도 테스트는 같은 한도를 본다).
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    ATTACHMENT_MAX_BYTES: String(TEST_ATTACHMENT_MAX_BYTES),
    ATTACHMENT_MAX_COUNT: String(TEST_ATTACHMENT_MAX_COUNT),
  });
  const app = createApp(pool, config);

  async function createUser(options: CreateUserOptions = {}): Promise<TestUser> {
    const email = (options.email ?? `user-${randomUUID().slice(0, 8)}@test.local`).trim().toLowerCase();
    const displayName = options.displayName ?? '테스트회원';
    const password = options.password ?? DEFAULT_TEST_PASSWORD;
    const role: TestRole = options.role ?? 'user';
    const status: TestStatus = options.status ?? 'active';
    const passwordHash = await hashPassword(password);

    const inserted = await pool.query(
      `insert into users (email, display_name, password_hash, role, status)
       values ($1, $2, $3, $4, $5)
       returning id, email, display_name, role, status`,
      [email, displayName, passwordHash, role, status],
    );
    const row = inserted.rows[0] as {
      id: string;
      email: string;
      display_name: string;
      role: TestRole;
      status: TestStatus;
    };
    return {
      id: Number(row.id),
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      status: row.status,
      password,
    };
  }

  function agent(): Agent {
    return request.agent(app);
  }

  /** 실제 로그인 라우터를 탄다(I-1.2 결정). 실패하면 상태 코드와 응답을 남긴다. */
  async function loginAs(user: TestUser): Promise<Agent> {
    const loginAgent = agent();
    const res = await loginAgent
      .post('/api/auth/login')
      .set('Origin', config.appOrigin)
      .send({ email: user.email, password: user.password });
    if (res.status !== 200) {
      throw new Error(`loginAs 실패(${res.status}): ${user.email} ${JSON.stringify(res.body)}`);
    }
    return loginAgent;
  }

  return {
    pool,
    app,
    config,
    createUser,
    agent,
    loginAs,
    close: () => pool.end(),
  };
}
