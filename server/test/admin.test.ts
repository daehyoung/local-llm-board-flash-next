import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request, { type Agent } from 'supertest';

import { countActiveAdmins } from '../src/repositories/users';
import {
  createTestContext,
  type CreateUserOptions,
  type TestContext,
  type TestUser,
} from './helpers';

/**
 * 관리자 — 사용자 관리 API(03-api §7, FR-ADM-01~04).
 * 접근 권한은 요구사항 §4 표의 `회원 목록, 역할 변경, 계정 상태 변경` 행(비회원 401, 회원 403, 관리자 O).
 * 역할·상태 변경은 활성 관리자 행을 `FOR UPDATE`로 잠근 뒤 수를 판정한다(03-api §7의 2026-10-25 정정).
 * 변경 요청은 NFR-SEC-03에 따라 `Origin` 헤더를 넣는다.
 */

let ctx: TestContext;
/** 이 파일의 기준 관리자. FR-ADM-04 테스트가 역할만 잠시 바꿨다가 되돌린다(afterEach). */
let admin: TestUser;
let adminAgent: Agent;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await ctx.createUser({ displayName: '회원관리자', role: 'admin' });
  adminAgent = await ctx.loginAs(admin);
});

afterAll(async () => {
  await ctx.close();
});

function origin(): string {
  return ctx.config.appOrigin;
}

/** 같은 상위의 이름 unique(02-data-model §3)처럼, 표시 이름·이메일도 테스트마다 겹치지 않게 쓴다. */
function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

type UserJson = {
  id: number;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
  createdAt: string;
};
type UserPage = { items: UserJson[]; page: number; size: number; total: number };
type CategoryJson = { id: number };

function getUsers(agent: Agent, query = '') {
  return agent.get(`/api/admin/users${query ? `?${query}` : ''}`);
}

function patchUser(id: number, payload: Record<string, unknown>, agent: Agent = adminAgent) {
  return agent.patch(`/api/admin/users/${id}`).set('Origin', origin()).send(payload);
}

/** FR-ADM-03의 글이 남는 지 확인에 쓰는 카테고리(회원 쓰기 권한). */
async function createCategory(prefix = '회원카테고리'): Promise<CategoryJson> {
  const res = await adminAgent
    .post('/api/admin/categories')
    .set('Origin', origin())
    .send({ name: uniqueName(prefix), writeRole: 'user' });
  expect(res.status, res.text).toBe(201);
  return res.body as CategoryJson;
}

/** 페이지 응답(03-api §1)을 읽는다. 200이 아니면 이 테스트가 실패한다. */
async function fetchUsers(agent: Agent, query = ''): Promise<UserPage> {
  const res = await getUsers(agent, query);
  expect(res.status, res.text).toBe(200);
  return res.body as UserPage;
}

describe('회원 목록·역할 변경·계정 상태 변경의 접근 권한(요구사항 §4 표)', () => {
  it('FR-PERM-01 §4 표의 `회원 목록, 역할 변경, 계정 상태 변경` 행: 비회원 401', async () => {
    const listed = await request(ctx.app).get('/api/admin/users');
    expect(listed.status).toBe(401);
    expect((listed.body as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');

    const changed = await request(ctx.app)
      .patch(`/api/admin/users/${admin.id}`)
      .set('Origin', origin())
      .send({ role: 'user' });
    expect(changed.status).toBe(401);
  });

  it('FR-PERM-01 §4 표의 같은 행: 회원(자기·남의 계정) 403', async () => {
    const member = await ctx.createUser({ displayName: '권한없는회원' });
    const memberAgent = await ctx.loginAs(member);

    const listed = await getUsers(memberAgent);
    expect(listed.status).toBe(403);
    expect((listed.body as { error: { code: string } }).error.code).toBe('FORBIDDEN');

    // 남의 계정(관리자)과 자기 계정 모두 회원은 바꿀 수 없다.
    const others = await patchUser(admin.id, { role: 'user' }, memberAgent);
    expect(others.status).toBe(403);
    const self = await patchUser(member.id, { status: 'disabled' }, memberAgent);
    expect(self.status).toBe(403);
  });

  it('FR-PERM-06 §4 표의 같은 행 관리자 O 두 칸: 남의 계정과 자기 계정을 모두 바꾼다', async () => {
    // 남의 계정(회원 → 관리자).
    const promoted = await ctx.createUser({ displayName: '남의계정승격' });
    const promotedRes = await patchUser(promoted.id, { role: 'admin' });
    expect(promotedRes.status, promotedRes.text).toBe(200);
    expect((promotedRes.body as UserJson).role).toBe('admin');

    // 자기 계정(관리자 → 회원). 다른 활성 관리자가 남아 있으므로 FR-ADM-04에 걸리지 않는다.
    const selfAdmin = await ctx.createUser({ displayName: '자기계정강등', role: 'admin' });
    const selfAgent = await ctx.loginAs(selfAdmin);
    const selfRes = await patchUser(selfAdmin.id, { role: 'user' }, selfAgent);
    expect(selfRes.status, selfRes.text).toBe(200);
    expect((selfRes.body as UserJson).role).toBe('user');
  });
});

describe('FR-ADM-01 회원 목록 검색(이메일·표시 이름)', () => {
  it('FR-ADM-01 이메일의 일부로 검색하고 역할·상태·가입일을 함께 본다', async () => {
    const marker = uniqueName('이메일검색');
    const target = await ctx.createUser({ email: `${marker}@test.local`, displayName: '이메일대상' });
    await ctx.createUser({ email: `${marker}2@test.local`, displayName: '이메일두번째' });

    const page = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}`);
    const found = page.items.find((item) => item.email === `${marker}@test.local`);
    expect(found, `items=${JSON.stringify(page.items.map((i) => i.email))}`).toBeDefined();
    expect(found?.id).toBe(target.id);
    // FR-ADM-01의 "역할, 상태, 가입일을 함께 보인다".
    expect(found?.role).toBe('user');
    expect(found?.status).toBe('active');
    expect(typeof found?.createdAt).toBe('string');
    expect(Number.isNaN(Date.parse(found?.createdAt ?? ''))).toBe(false);
  });

  it('FR-ADM-01 표시 이름의 일부로 검색한다(부분 일치)', async () => {
    const marker = uniqueName('이름검색');
    await ctx.createUser({ displayName: `${marker}앞` });
    await ctx.createUser({ displayName: `${marker}뒤` });
    await ctx.createUser({ displayName: '무관한이름' });

    const page = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}`);
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.displayName).sort()).toEqual([`${marker}앞`, `${marker}뒤`].sort());
  });

  it('FR-ADM-01 조건이 없으면 전체이고 가입일 최신순이며 페이지로 잘린다', async () => {
    const marker = uniqueName('순서');
    const first = await ctx.createUser({ displayName: `${marker}첫째` });
    const second = await ctx.createUser({ displayName: `${marker}둘째` });
    const third = await ctx.createUser({ displayName: `${marker}셋째` });

    const all = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}`);
    expect(all).toMatchObject({ page: 1, size: 20, total: 3 });
    // 가입일 최신순(같은 시각에는 id 내림차순) → 나중에 만든 회원이 앞.
    expect(all.items.map((item) => item.id)).toEqual([third.id, second.id, first.id]);

    const firstPage = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}&size=2&page=1`);
    expect(firstPage).toMatchObject({ page: 1, size: 2, total: 3 });
    expect(firstPage.items.map((item) => item.id)).toEqual([third.id, second.id]);

    const lastPage = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}&size=2&page=2`);
    expect(lastPage.items.map((item) => item.id)).toEqual([first.id]);

    const beyond = await fetchUsers(adminAgent, `q=${encodeURIComponent(marker)}&size=2&page=3`);
    expect(beyond).toMatchObject({ page: 3, size: 2, total: 3, items: [] });
  });

  it('NFR-SEC-05 검색어에 든 %·_는 전체를 찾는 문자가 아니라 그 문자 자체다', async () => {
    await ctx.createUser({ displayName: '이스케이프대상' });
    const withPercent = await ctx.createUser({ displayName: '이스케이프%이름' });

    const percent = await fetchUsers(adminAgent, 'q=%25');
    expect(percent.items.map((item) => item.id)).toEqual([withPercent.id]);

    const underscore = await fetchUsers(adminAgent, 'q=%5F');
    expect(underscore.total).toBe(0);
  });

  it('FR-ADM-01 회원 목록 쿼리 검증(NFR-SEC-06): 페이지·검색어 범위를 벗어나면 400', async () => {
    const cases: [string, string][] = [
      ['page=0', 'page'],
      ['page=abc', 'page'],
      ['size=0', 'size'],
      ['size=51', 'size'],
      [`q=${encodeURIComponent('가'.repeat(101))}`, 'q'],
    ];
    for (const [query, path] of cases) {
      const res = await getUsers(adminAgent, query);
      expect(res.status, `${query} → ${res.text}`).toBe(400);
      expect((res.body as { error: { code: string } }).error.code, query).toBe('VALIDATION_ERROR');
      const paths = ((res.body as { error: { details?: { path: string }[] } }).error.details ?? []).map(
        (detail) => detail.path,
      );
      expect(paths, `${query} details=${JSON.stringify(res.body)}`).toContain(path);
    }

    // 경계 값(검색어 100자, 페이지 크기 50)은 받아들인다.
    const boundary = await getUsers(adminAgent, `q=${encodeURIComponent('가'.repeat(100))}&size=50`);
    expect(boundary.status).toBe(200);
    expect(boundary.body.size).toBe(50);
  });
});

describe('FR-ADM-02 역할 변경', () => {
  it('FR-ADM-02 회원을 관리자로 바꾸면 그 회원의 다음 요청부터 관리자다', async () => {
    const member = await ctx.createUser({ displayName: '승격대상' });
    const memberAgent = await ctx.loginAs(member);

    expect((await getUsers(memberAgent)).status).toBe(403);

    const res = await patchUser(member.id, { role: 'admin' });
    expect(res.status, res.text).toBe(200);
    expect((res.body as UserJson).role).toBe('admin');

    // 다시 로그인하지 않아도 같은 쿠키의 다음 요청부터 관리자다.
    const after = await getUsers(memberAgent);
    expect(after.status).toBe(200);
    const me = await memberAgent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect((me.body as UserJson).role).toBe('admin');
  });

  it('FR-ADM-02 관리자를 회원으로 강등하면 그 다음 요청부터 권한이 없다', async () => {
    const other = await ctx.createUser({ displayName: '강등대상', role: 'admin' });
    const otherAgent = await ctx.loginAs(other);
    expect((await getUsers(otherAgent)).status).toBe(200);

    const res = await patchUser(other.id, { role: 'user' });
    expect(res.status, res.text).toBe(200);
    expect((res.body as UserJson).role).toBe('user');

    // 로그인 상태는 그대로지만 역할은 회원이 됐다(FR-ADM-03과 다른 지점).
    const me = await otherAgent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect((me.body as UserJson).role).toBe('user');
    expect((await getUsers(otherAgent)).status).toBe(403);
  });

  it('FR-ADM-02 없는 회원 id는 404, 바꿀 값이 없거나 그 밖의 값은 400(NFR-SEC-06)', async () => {
    const missing = await patchUser(900000, { role: 'user' });
    expect(missing.status).toBe(404);
    expect((missing.body as { error: { code: string } }).error.code).toBe('NOT_FOUND');

    const empty = await patchUser(admin.id, {});
    expect(empty.status).toBe(400);
    expect((empty.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    const emptyMessages = ((empty.body as { error: { details?: { message: string }[] } }).error.details ?? []).map(
      (detail) => detail.message,
    );
    expect(emptyMessages.join(' ')).toContain('바꿀 값을 입력하세요');

    const badRole = await patchUser(admin.id, { role: 'superuser' });
    expect(badRole.status).toBe(400);
    const paths = ((badRole.body as { error: { details?: { path: string }[] } }).error.details ?? []).map(
      (detail) => detail.path,
    );
    expect(paths).toContain('role');

    // `:id` 형식 검사(0과 문자열은 400).
    expect((await patchUser(0, { role: 'user' })).status).toBe(400);
  });
});

describe('FR-ADM-03 계정 상태 변경', () => {
  it('FR-ADM-03 비활성화하면 그 회원의 기존 쿠키로 /me 401, 서버 세션은 지워지고 글은 남는다', async () => {
    const category = await createCategory();
    const author = await ctx.createUser({ displayName: '비활성화글남음' });
    const authorAgent = await ctx.loginAs(author);

    const title = uniqueName('비활성화이후글');
    const created = await authorAgent
      .post('/api/posts')
      .set('Origin', origin())
      .send({ categoryId: category.id, title, bodyMd: '본문 내용' });
    expect(created.status, created.text).toBe(201);
    const postId = (created.body as { id: number }).id;

    // 로그인 상태가 살아 있는 상태에서 비활성화한다.
    expect((await authorAgent.get('/api/auth/me')).status).toBe(200);
    const disabled = await patchUser(author.id, { status: 'disabled' });
    expect(disabled.status, disabled.text).toBe(200);
    expect((disabled.body as UserJson).status).toBe('disabled');

    // FR-ADM-03의 "로그인 상태가 즉시 모두 무효": 이전 쿠키는 통하지 않는다.
    expect((await authorAgent.get('/api/auth/me')).status).toBe(401);
    expect((await authorAgent.get('/api/admin/users')).status).toBe(401);
    const sessions = await ctx.pool.query('select count(*)::int as n from sessions where user_id = $1', [
      author.id,
    ]);
    expect(Number((sessions.rows[0] as { n: number }).n)).toBe(0);

    // 글은 그대로 남는다(상세·목록에 보이고 삭제 표시되지 않는다).
    const detail = await request(ctx.app).get(`/api/posts/${postId}`);
    expect(detail.status).toBe(200);
    expect((detail.body as { author: { id: number }; title: string }).author.id).toBe(author.id);
    const listed = await request(ctx.app).get(`/api/posts?q=${encodeURIComponent(title)}`);
    expect(listed.status).toBe(200);
    expect((listed.body as { total: number }).total).toBe(1);
    const row = await ctx.pool.query('select deleted_at from posts where id = $1', [postId]);
    expect((row.rows[0] as { deleted_at: Date | null }).deleted_at).toBeNull();
  });

  it('FR-ADM-03 다시 활성화하면 로그인할 수 있다', async () => {
    const member = await ctx.createUser({ displayName: '재활성화대상' });
    const loginPayload = { email: member.email, password: member.password };

    const disabled = await patchUser(member.id, { status: 'disabled' });
    expect(disabled.status, disabled.text).toBe(200);

    // 비활성 계정은 로그인할 수 없고 그 사실을 알린다(FR-AUTH-02).
    const blocked = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send(loginPayload);
    expect(blocked.status).toBe(403);
    expect((blocked.body as { error: { message: string } }).error.message).toContain('비활성');

    const enabled = await patchUser(member.id, { status: 'active' });
    expect(enabled.status, enabled.text).toBe(200);
    expect((enabled.body as UserJson).status).toBe('active');

    const again = await request(ctx.app)
      .post('/api/auth/login')
      .set('Origin', origin())
      .send(loginPayload);
    expect(again.status, again.text).toBe(200);
    expect((again.body as UserJson).status).toBe('active');
  });

  it('FR-ADM-03 상태 값이 그 밖이면 400, 없는 회원은 404', async () => {
    expect((await patchUser(admin.id, { status: 'gone' })).status).toBe(400);
    expect((await patchUser(900001, { status: 'disabled' })).status).toBe(404);
  });
});

/**
 * `lockActiveAdmins`의 `for update`가 잠금에서 기다리는 연결 수를 센다(pg_stat_activity).
 * 기다리는 모습이 보여야 두 요청이 실제로 겹친다(안 겹치면 판정까지 가기 전에 권한 확인에서 걸린다).
 */
async function expectBlockedOnAdmins(expected: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const waiting = await ctx.pool.query(
      `select count(*)::int as n
         from pg_stat_activity
        where state = 'active' and wait_event_type = 'Lock' and query like '%for update%'`,
    );
    if (Number((waiting.rows[0] as { n: number }).n) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`활성 관리자 잠금에서 기다리는 연결 ${expected}개를 확인하지 못했다`);
}

describe('FR-ADM-04 활성 관리자 보호', () => {
  /**
   * 이 describe는 `활성 관리자가 몇 명인지`가 기준이다. 기존 회원의 역할만 내려(상태는 그대로 두어)
   * 테스트가 만든 회원으로 그 수를 정확히 채리고, 끝나면 되돌린다(세션·다른 테스트에 영향이 없다).
   */
  let savedAdminIds: number[] = [];
  let scoped: TestUser[] = [];

  async function createScopedUser(options: CreateUserOptions): Promise<TestUser> {
    const created = await ctx.createUser(options);
    scoped.push(created);
    return created;
  }

  beforeEach(async () => {
    const admins = await ctx.pool.query('select id from users where role = $1', ['admin']);
    savedAdminIds = (admins.rows as { id: string }[]).map((row) => Number(row.id));
    await ctx.pool.query('update users set role = $1 where role = $2', ['user', 'admin']);
    scoped = [];
  });

  afterEach(async () => {
    const ids = scoped.map((user) => user.id);
    if (ids.length > 0) {
      await ctx.pool.query('delete from sessions where user_id = any($1::bigint[])', [ids]);
      await ctx.pool.query('delete from users where id = any($1::bigint[])', [ids]);
    }
    if (savedAdminIds.length > 0) {
      await ctx.pool.query('update users set role = $1 where id = any($2::bigint[])', ['admin', savedAdminIds]);
    }
    savedAdminIds = [];
    scoped = [];
  });

  it('FR-ADM-04 마지막 활성 관리자를 강등할 수 없다(409)', async () => {
    const only = await createScopedUser({ displayName: '유일관리자', role: 'admin' });
    const onlyAgent = await ctx.loginAs(only);
    expect(await countActiveAdmins(ctx.pool)).toBe(1);

    const res = await patchUser(only.id, { role: 'user' }, onlyAgent);
    expect(res.status, res.text).toBe(409);
    expect((res.body as { error: { code: string } }).error.code).toBe('CONFLICT');

    expect(await countActiveAdmins(ctx.pool)).toBe(1);
    expect((await getUsers(onlyAgent)).status).toBe(200);
  });

  it('FR-ADM-04 마지막 활성 관리자를 비활성화할 수 없다(409). 도달 경로는 자기 계정뿐이다', async () => {
    // 요청자는 활성 관리자여야 하므로, 활성 관리자가 한 명일 때 그 회원을 비활성화하는 요청은 본인 요청뿐이다.
    const only = await createScopedUser({ displayName: '유일관리자비활성', role: 'admin' });
    const onlyAgent = await ctx.loginAs(only);

    const res = await patchUser(only.id, { status: 'disabled' }, onlyAgent);
    expect(res.status, res.text).toBe(409);
    expect(await countActiveAdmins(ctx.pool)).toBe(1);
    // 비활성화되지 않았으므로 로그인 상태도 그대로다.
    expect((await onlyAgent.get('/api/auth/me')).status).toBe(200);
  });

  it('FR-ADM-04 관리자는 자기 계정을 비활성화할 수 없다(409). 활성 관리자가 남아도 안 된다', async () => {
    const self = await createScopedUser({ displayName: '자기비활성대상', role: 'admin' });
    const other = await createScopedUser({ displayName: '다른관리자', role: 'admin' });
    const selfAgent = await ctx.loginAs(self);
    expect(await countActiveAdmins(ctx.pool)).toBe(2);

    const res = await patchUser(self.id, { status: 'disabled' }, selfAgent);
    expect(res.status, res.text).toBe(409);
    expect((res.body as { error: { message: string } }).error.message).toContain('자기 계정');

    expect(await countActiveAdmins(ctx.pool)).toBe(2);
    expect((await selfAgent.get('/api/auth/me')).status).toBe(200);
    // 남의 계정을 비활성화하는 것은 여전히 가능하다(FR-ADM-03).
    const others = await patchUser(other.id, { status: 'disabled' }, selfAgent);
    expect(others.status, others.text).toBe(200);
  });

  it('FR-ADM-04 둘이 동시에 서로를 강등하면 하나만 200이고 하나는 409이며 활성 관리자가 1명 남는다', async () => {
    const a = await createScopedUser({ displayName: '동시강등A', role: 'admin' });
    const b = await createScopedUser({ displayName: '동시강등B', role: 'admin' });
    const agentA = await ctx.loginAs(a);
    const agentB = await ctx.loginAs(b);
    expect(await countActiveAdmins(ctx.pool)).toBe(2);

    // 이 테스트는 두 요청의 판정이 서로에게 보이도록 한다. 한 요청이 끝나고 다른 요청이 시작하면
    // 뒤 요청은 관리자 확인(`requireAdmin`)에서 403이 나가고 판정까지 가지 못한다.
    // 그래서 다른 연결이 두 관리자 행을 미리 잠그고, 두 요청이 `lockActiveAdmins`에서 기다린 것을 확인한 뒤 잠금을 놓는다.
    const blocker = await ctx.pool.connect();
    try {
      await blocker.query('begin');
      await blocker.query('select id from users where id = any($1::bigint[]) order by id for update', [
        [a.id, b.id],
      ]);

      // 보낸 뒤 기다리지 않는다(아직은 잠금에서 멈춘다).
      const pending = [
        Promise.resolve(patchUser(b.id, { role: 'user' }, agentA)),
        Promise.resolve(patchUser(a.id, { role: 'user' }, agentB)),
      ];
      await expectBlockedOnAdmins(2);
      await blocker.query('commit');

      const [aDemotingB, bDemotingA] = await Promise.all(pending);
      const codes = [aDemotingB.status, bDemotingA.status].sort((left, right) => left - right);
      expect(codes, `A→B=${aDemotingB.text} B→A=${bDemotingA.text}`).toEqual([200, 409]);
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }

    // 강등된 회원은 정확히 한 명이고, 활성 관리자는 1명 남는다.
    expect(await countActiveAdmins(ctx.pool)).toBe(1);
    const left = await ctx.pool.query(
      'select count(*)::int as n from users where id = any($1::bigint[]) and role = $2 and status = $3',
      [[a.id, b.id], 'admin', 'active'],
    );
    expect(Number((left.rows[0] as { n: number }).n)).toBe(1);
  });

  it('FR-ADM-04 마지막 활성 관리자의 승격은 막지 않는다(활성 관리자가 늘어나는 변경)', async () => {
    const only = await createScopedUser({ displayName: '승격하는관리자', role: 'admin' });
    const member = await createScopedUser({ displayName: '승격되는회원' });
    const onlyAgent = await ctx.loginAs(only);

    const res = await patchUser(member.id, { role: 'admin' }, onlyAgent);
    expect(res.status, res.text).toBe(200);
    expect((res.body as UserJson).role).toBe('admin');
    expect(await countActiveAdmins(ctx.pool)).toBe(2);
  });

  it('FR-ADM-04 비활성 상태의 관리자는 강등할 수 있다(활성 관리자가 안 줄어든다)', async () => {
    const active = await createScopedUser({ displayName: '남아있는관리자', role: 'admin' });
    const inactive = await createScopedUser({ displayName: '이미비활성관리자', role: 'admin', status: 'disabled' });
    const activeAgent = await ctx.loginAs(active);
    expect(await countActiveAdmins(ctx.pool)).toBe(1);

    const res = await patchUser(inactive.id, { role: 'user' }, activeAgent);
    expect(res.status, res.text).toBe(200);
    expect((res.body as UserJson).role).toBe('user');
    expect(await countActiveAdmins(ctx.pool)).toBe(1);
  });
});
