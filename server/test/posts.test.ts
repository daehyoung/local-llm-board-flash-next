import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request, { type Agent } from 'supertest';

import { withTx } from '../src/db/tx';
import {
  findPost,
  findPostForUpdate,
  recategorizePost,
  softDeletePost,
  updatePost,
} from '../src/repositories/posts';
import { createTestContext, type TestContext, type TestUser } from './helpers';

/**
 * 게시글 API와 권한(03-api §5, 요구사항 §4 권한 규칙표).
 * 테스트 이름의 FR-PERM-01은 표의 칸 하나를 뜻한다. 표의 `—` 칸은 그 조합이 없는 행이라 확인하지 않는다.
 * `글 목록·검색` 행의 목록·검색은 `GET /api/posts`(I-1.6)가 생기므로 여기서 상세 보기로 확인한다.
 * `카테고리 만들기…`, `회원 목록…` 행은 I-1.4(`categories.test.ts`)·I-1.7(`admin.test.ts`)가 확인한다.
 * 변경 요청은 NFR-SEC-03에 따라 `Origin` 헤더를 넣는다.
 */

let ctx: TestContext;
let admin: TestUser;
let adminAgent: Agent;
/** 글의 소유자가 되는 회원(표의 `회원 (자기 글)` 열). */
let owner: TestUser;
let ownerAgent: Agent;
/** 남의 글을 건드리는 회원(표의 `회원 (남의 글)` 열). */
let other: TestUser;
let otherAgent: Agent;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await ctx.createUser({ displayName: '게시글관리자', role: 'admin' });
  adminAgent = await ctx.loginAs(admin);
  owner = await ctx.createUser({ displayName: '글주인' });
  ownerAgent = await ctx.loginAs(owner);
  other = await ctx.createUser({ displayName: '남의회원' });
  otherAgent = await ctx.loginAs(other);
});

afterAll(async () => {
  await ctx.close();
});

function origin(): string {
  return ctx.config.appOrigin;
}

/** 같은 상위 안의 이름은 unique(02-data-model §3)이므로 테스트마다 다른 이름을 쓴다. */
function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

type WriteRole = 'user' | 'admin';
type Permissions = { canEdit: boolean; canDelete: boolean; canRecategorize: boolean };
type PostDetail = {
  id: number;
  title: string;
  bodyMd: string;
  category: { id: number; name: string };
  author: { id: number; displayName: string };
  createdAt: string;
  updatedAt: string;
  permissions: Permissions;
};

/** 카테고리를 만들고 id를 돌려준다(관리자 API를 탄다). */
async function createCategory(input: {
  name: string;
  parentId?: number | null;
  writeRole?: WriteRole;
}): Promise<{ id: number; name: string; writeRole: WriteRole }> {
  const res = await adminAgent.post('/api/admin/categories').set('Origin', origin()).send(input);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: number; name: string; writeRole: WriteRole };
}

/** 쓰기 권한이 `user`인 카테고리(표의 `글 쓰기 — 회원` 행). */
function freeCategory(): Promise<{ id: number; name: string; writeRole: WriteRole }> {
  return createCategory({ name: uniqueName('자유'), writeRole: 'user' });
}

/** 쓰기 권한이 `admin`인 카테고리(공지사항과 같은 모양, FR-PERM-05). */
function noticeCategory(): Promise<{ id: number; name: string; writeRole: WriteRole }> {
  return createCategory({ name: uniqueName('공지'), writeRole: 'admin' });
}

function postAs(agent: Agent, input: { categoryId: number; title?: string; bodyMd?: string }) {
  return agent
    .post('/api/posts')
    .set('Origin', origin())
    .send({ title: '게시글 테스트 제목', bodyMd: '게시글 테스트 본문', ...input });
}

/** 글을 만들고 상세 응답을 돌려준다. 실패하면 이 테스트가 실패한다. */
async function createPost(
  agent: Agent,
  categoryId: number,
  overrides: { title?: string; bodyMd?: string } = {},
): Promise<PostDetail> {
  const res = await postAs(agent, { categoryId, ...overrides });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as PostDetail;
}

/** 상세 보기. `agent`를 생략하면 쿠키 없는 요청(비회원)이다. */
async function detail(id: number, agent?: Agent): Promise<{ status: number; body: PostDetail }> {
  const req = agent ?? request(ctx.app);
  const res = await req.get(`/api/posts/${id}`);
  return { status: res.status, body: res.body as PostDetail };
}

function patchPost(agent: Agent, id: number, input: { categoryId?: number; title?: string; bodyMd?: string }) {
  return agent.patch(`/api/posts/${id}`).set('Origin', origin()).send(input);
}

async function recategorize(agent: Agent, id: number, categoryId: number) {
  return agent
    .patch(`/api/admin/posts/${id}/category`)
    .set('Origin', origin())
    .send({ categoryId });
}

type PostRow = {
  id: string;
  title: string;
  body_md: string;
  body_text: string;
  category_id: string;
  author_id: string;
  updated_at: Date;
  deleted_at: Date | null;
};

async function postRow(id: number): Promise<PostRow | null> {
  const found = await ctx.pool.query(
    `select id, title, body_md, body_text, category_id, author_id, updated_at, deleted_at
       from posts where id = $1::bigint`,
    [id],
  );
  return (found.rows[0] as PostRow | undefined) ?? null;
}

/** 수정일 검사(FR-POST-05·FR-PERM-04)를 위해 저장 값의 수정일을 고정된 과거로 돌린다. */
async function fixUpdatedAt(id: number, when = '2020-01-01T00:00:00Z'): Promise<string> {
  await ctx.pool.query('update posts set updated_at = $2::timestamptz where id = $1::bigint', [id, when]);
  const row = await postRow(id);
  return (row?.updated_at ?? new Date(when)).toISOString();
}

describe('FR-PERM-01 요구사항 §4 표의 보기 행', () => {
  it('FR-PERM-01 글 상세는 비회원·회원(자기/남의)·관리자(자기/남의) 모두 볼 수 있다', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    const admins = await createPost(adminAgent, free.id);

    // 표의 `글 목록·검색·상세 보기` 행: O O O O O
    expect((await detail(mine.id)).status).toBe(200); // 비회원
    expect((await detail(mine.id, ownerAgent)).status).toBe(200); // 회원(자기 글)
    expect((await detail(mine.id, otherAgent)).status).toBe(200); // 회원(남의 글)
    expect((await detail(mine.id, adminAgent)).status).toBe(200); // 관리자(남의 글)
    expect((await detail(admins.id, adminAgent)).status).toBe(200); // 관리자(자기 글)

    // FR-POST-02가 요구하는 항목이 상세에 있다(카테고리 이름·작성자 표시 이름).
    const body = (await detail(mine.id)).body;
    expect(body.title).toBe('게시글 테스트 제목');
    expect(body.bodyMd).toBe('게시글 테스트 본문');
    expect(body.category).toEqual({ id: free.id, name: free.name });
    expect(body.author).toEqual({ id: owner.id, displayName: owner.displayName });
    expect(Date.parse(body.createdAt)).not.toBeNaN();
    expect(Date.parse(body.updatedAt)).not.toBeNaN();
  });

  it('FR-PERM-01 없거나 삭제된 글은 네 종류 누구에게나 404', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin());

    for (const agent of [undefined, ownerAgent, otherAgent, adminAgent] as (Agent | undefined)[]) {
      expect((await detail(mine.id, agent)).status).toBe(404);
    }
    expect((await detail(999_999)).status).toBe(404);
  });
});

describe('FR-PERM-05 쓰기 권한이 회원인 카테고리', () => {
  it('FR-PERM-05 회원과 관리자가 글을 쓰고 비회원은 401 UNAUTHENTICATED', async () => {
    const free = await freeCategory();

    const member = await postAs(ownerAgent, { categoryId: free.id });
    expect(member.status).toBe(201);
    expect((member.body as PostDetail).author.id).toBe(owner.id);

    const admins = await postAs(adminAgent, { categoryId: free.id });
    expect(admins.status).toBe(201);

    // 표의 `글 쓰기` 행 첫 칸: 비회원 X → 로그인 필요(01-permissions §2).
    const anonymous = await request(ctx.app).post('/api/posts').set('Origin', origin()).send({
      categoryId: free.id,
      title: '비회원 글',
      bodyMd: '비회원 본문',
    });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });

    // 없는 카테고리는 404(03-api §5의 실패 열).
    const missingCategory = await postAs(ownerAgent, { categoryId: 999_999 });
    expect(missingCategory.status).toBe(404);
    expect(missingCategory.body.error.code).toBe('NOT_FOUND');
  });

  it('FR-PERM-05 카테고리의 쓰기 권한을 관리자로 바꾸면 그 직후 회원의 글쓰기는 403', async () => {
    const free = await freeCategory();
    expect((await postAs(ownerAgent, { categoryId: free.id })).status).toBe(201);

    const changed = await adminAgent
      .patch(`/api/admin/categories/${free.id}`)
      .set('Origin', origin())
      .send({ writeRole: 'admin' });
    expect(changed.status).toBe(200);

    const denied = await postAs(ownerAgent, { categoryId: free.id });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    // 권한 없는 요청은 저장되지 않는다.
    const count = await ctx.pool.query('select count(*)::int as n from posts where category_id = $1', [free.id]);
    expect((count.rows[0] as { n: number }).n).toBe(1);
  });
});

describe('FR-PERM-05 쓰기 권한이 관리자 category', () => {
  it('FR-PERM-05 공지 카테고리에는 관리자만 글을 쓴다(회원 403, 비회원 401)', async () => {
    const notice = await noticeCategory();
    expect(notice.writeRole).toBe('admin');

    // 표의 `글 쓰기 — 관리자` 행: X X — — O
    const admins = await postAs(adminAgent, { categoryId: notice.id });
    expect(admins.status).toBe(201);
    expect((admins.body as PostDetail).author.id).toBe(admin.id);

    const member = await postAs(ownerAgent, { categoryId: notice.id });
    expect(member.status).toBe(403);
    expect(member.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    const anonymous = await request(ctx.app).post('/api/posts').set('Origin', origin()).send({
      categoryId: notice.id,
      title: '비회원 공지',
      bodyMd: '본문',
    });
    expect(anonymous.status).toBe(401);

    // 거부는 저장되지 않는다(관리자가 쓴 글 하나).
    const rows = await ctx.pool.query('select author_id from posts where category_id = $1', [notice.id]);
    expect(rows.rows.map((row) => Number((row as { author_id: string }).author_id))).toEqual([admin.id]);
  });
});

describe('FR-PERM-02 글 수정은 소유자만', () => {
  it('FR-PERM-02 회원은 자기 글만 수정할 수 있다(비회원 401, 남의 글 403)', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    const theirs = await createPost(otherAgent, free.id);

    const edited = await patchPost(ownerAgent, mine.id, { title: '주인이 고친 제목' });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect((edited.body as PostDetail).title).toBe('주인이 고친 제목');

    const stranger = await patchPost(otherAgent, mine.id, { title: '남이 고친 제목' });
    expect(stranger.status).toBe(403);
    expect(stranger.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    const anonymous = await request(ctx.app)
      .patch(`/api/posts/${mine.id}`)
      .set('Origin', origin())
      .send({ title: '비회원이 고친 제목' });
    expect(anonymous.status).toBe(401);

    // 03-api §5: 바꿀 값은 하나 이상.
    const empty = await patchPost(ownerAgent, theirs.id, {});
    expect(empty.status).toBe(400);

    // 남의 글 수정 거부는 저장되지 않는다.
    expect((await postRow(theirs.id))?.title).toBe('게시글 테스트 제목');
  });

  it('FR-PERM-02 관리자는 남의 글의 제목과 본문을 수정할 수 없다(403), 자기 글은 O', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    const admins = await createPost(adminAgent, free.id);

    // 표의 `글 수정` 행: 관리자(남의 글) X — 요구 FR-PERM-02의 수용 기준.
    const denied = await patchPost(adminAgent, mine.id, { title: '관리자가 고친 제목', bodyMd: '관리자가 고친 본문' });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    expect((await postRow(mine.id))?.title).toBe('게시글 테스트 제목');

    // 관리자(자기 글) O.
    const allowed = await patchPost(adminAgent, admins.id, { title: '관리자가 고친 자기 글' });
    expect(allowed.status).toBe(200);

    // 카테고리를 바꾸는 것도 남의 글이면 거부된다(재분류는 FR-PERM-04의 관리자 API만 가능).
    const notice = await noticeCategory();
    const moved = await patchPost(adminAgent, mine.id, { categoryId: notice.id });
    expect(moved.status).toBe(403);
    expect((await postRow(mine.id))?.category_id).toBe(String(free.id));
  });

  it('FR-PERM-05 자기 글이어도 관리자 쓰기 카테고리로 옮기는 수정은 403', async () => {
    const free = await freeCategory();
    const notice = await noticeCategory();
    const mine = await createPost(ownerAgent, free.id);

    const res = await patchPost(ownerAgent, mine.id, { categoryId: notice.id, title: '공지로 옮기기' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');

    const row = await postRow(mine.id);
    expect(row?.category_id).toBe(String(free.id));
    expect(row?.title).toBe('게시글 테스트 제목');
  });
});

describe('FR-PERM-03 글 삭제는 소유자 또는 관리자', () => {
  it('FR-PERM-03 소유자와 관리자는 삭제할 수 있다(관리자는 남의 글도)', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    const theirs = await createPost(otherAgent, free.id);
    const admins = await createPost(adminAgent, free.id);

    expect((await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin())).status).toBe(204);
    // 관리자(자기 글) O, 관리자(남의 글) O.
    expect((await adminAgent.delete(`/api/posts/${admins.id}`).set('Origin', origin())).status).toBe(204);
    expect((await adminAgent.delete(`/api/posts/${theirs.id}`).set('Origin', origin())).status).toBe(204);

    // 행은 남는다(FR-POST-06).
    const rows = await ctx.pool.query(
      `select id, deleted_at from posts where id in ($1::bigint, $2::bigint, $3::bigint)`,
      [mine.id, theirs.id, admins.id],
    );
    expect((rows.rows as { deleted_at: Date | null }[]).every((row) => row.deleted_at !== null)).toBe(true);
  });

  it('FR-PERM-03 회원은 남의 글을 삭제할 수 없고(403) 비회원은 로그인 필요하다(401)', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);

    const stranger = await otherAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin());
    expect(stranger.status).toBe(403);
    expect(stranger.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    const anonymous = await request(ctx.app).delete(`/api/posts/${mine.id}`).set('Origin', origin());
    expect(anonymous.status).toBe(401);

    // 거부는 저장되지 않는다.
    expect((await postRow(mine.id))?.deleted_at).toBeNull();
    expect((await detail(mine.id)).status).toBe(200);
  });

  it('FR-POST-06 삭제한 글의 상세는 404, 이미 삭제된 글을 다시 지우려 해도 404', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);
    // 삭제 전의 수정일을 고정해, 삭제가 수정일을 갱신하지 않는 것도 확인한다(02-data-model §5).
    const updatedAt = await fixUpdatedAt(mine.id, '2021-05-05T00:00:00Z');
    expect((await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin())).status).toBe(204);

    // 상세 어디에서도 보이지 않는다(FR-POST-06). 목록·검색에서 제외되는 것은 I-1.6에서 확인한다.
    for (const agent of [undefined, ownerAgent, otherAgent, adminAgent] as (Agent | undefined)[]) {
      expect((await detail(mine.id, agent)).status).toBe(404);
    }

    const again = await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin());
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe('NOT_FOUND');

    // 기록은 데이터에 남는다.
    const row = await postRow(mine.id);
    expect(row?.deleted_at).not.toBeNull();
    expect(row?.updated_at.toISOString()).toBe(updatedAt);
  });
});

describe('FR-PERM-04 관리자는 모든 글의 카테고리를 바꾼다', () => {
  it('FR-PERM-04 재분류해도 제목·본문·소유자·수정일은 그대로다', async () => {
    const free = await freeCategory();
    const notice = await noticeCategory();
    const mine = await createPost(ownerAgent, free.id, { title: '재분류 대상 제목', bodyMd: '재분류 대상 **본문**' });
    const updatedAt = await fixUpdatedAt(mine.id);
    const before = await postRow(mine.id);

    // 남의 글 재분류(관리자(남의 글) O)와 자기 글 재분류(관리자(자기 글) O) 모두 성공한다.
    const adminsPost = await createPost(adminAgent, free.id);
    const theirs = await recategorize(adminAgent, mine.id, notice.id);
    expect(theirs.status, JSON.stringify(theirs.body)).toBe(200);
    expect((theirs.body as PostDetail).category).toEqual({ id: notice.id, name: notice.name });
    expect((await recategorize(adminAgent, adminsPost.id, notice.id)).status).toBe(200);

    const after = await postRow(mine.id);
    expect(after?.category_id).toBe(String(notice.id));
    // FR-PERM-04의 수용 기준: 제목, 본문, 소유자, 수정일은 바뀌지 않는다.
    expect(after?.title).toBe(before?.title);
    expect(after?.body_md).toBe(before?.body_md);
    expect(after?.author_id).toBe(String(owner.id));
    expect(after?.updated_at.toISOString()).toBe(updatedAt);

    // 재분류 응답의 수정일도 같다(수정일이 갱신되지 않는다는 것을 응답으로 본다).
    expect((theirs.body as PostDetail).updatedAt).toBe(updatedAt);
  });

  it('FR-PERM-04 회원은 재분류할 수 없다(자기 글·남의 글 403, 비회원 401)', async () => {
    const free = await freeCategory();
    const notice = await noticeCategory();
    const mine = await createPost(ownerAgent, free.id);
    const theirs = await createPost(otherAgent, free.id);

    // 표의 `글 재분류` 행: X X X — O
    for (const [agent, id] of [
      [ownerAgent, theirs.id],
      [otherAgent, mine.id],
    ] as [Agent, number][]) {
      const res = await recategorize(agent, id, notice.id);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    const anonymous = await request(ctx.app)
      .patch(`/api/admin/posts/${mine.id}/category`)
      .set('Origin', origin())
      .send({ categoryId: notice.id });
    expect(anonymous.status).toBe(401);

    // 거부는 저장되지 않는다.
    expect((await postRow(mine.id))?.category_id).toBe(String(free.id));
    expect((await postRow(theirs.id))?.category_id).toBe(String(free.id));

    // 없는 글·없는 카테고리는 404.
    expect((await recategorize(adminAgent, 999_999, notice.id)).status).toBe(404);
    expect((await recategorize(adminAgent, mine.id, 999_999)).status).toBe(404);

    // 03-api §5: 바꿀 값은 하나 이상.
    const empty = await adminAgent
      .patch(`/api/admin/posts/${mine.id}/category`)
      .set('Origin', origin())
      .send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('FR-PERM-04 삭제된 글은 재분류 대상이 아니다(404)', async () => {
    const free = await freeCategory();
    const notice = await noticeCategory();
    const mine = await createPost(ownerAgent, free.id);
    await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin());

    const res = await recategorize(adminAgent, mine.id, notice.id);
    expect(res.status).toBe(404);
    expect((await postRow(mine.id))?.category_id).toBe(String(free.id));
  });
});

describe('FR-PERM-06 서버가 판단한 권한(상세 응답의 permissions)', () => {
  it('FR-PERM-06 비회원은 전부 false, 소유자는 수정·삭제, 관리자는 삭제·재분류', async () => {
    const free = await freeCategory();
    const mine = await createPost(ownerAgent, free.id);

    expect((await detail(mine.id)).body.permissions).toEqual({
      canEdit: false,
      canDelete: false,
      canRecategorize: false,
    });
    expect((await detail(mine.id, ownerAgent)).body.permissions).toEqual({
      canEdit: true,
      canDelete: true,
      canRecategorize: false,
    });
    // 남의 글: 회원은 아무 동작도 못 한다.
    expect((await detail(mine.id, otherAgent)).body.permissions).toEqual({
      canEdit: false,
      canDelete: false,
      canRecategorize: false,
    });
    // 관리자(남의 글): 수정은 못 하고 삭제·재분류만.
    expect((await detail(mine.id, adminAgent)).body.permissions).toEqual({
      canEdit: false,
      canDelete: true,
      canRecategorize: true,
    });
    // 관리자(자기 글)는 셋 다.
    const admins = await createPost(adminAgent, free.id);
    expect((await detail(admins.id, adminAgent)).body.permissions).toEqual({
      canEdit: true,
      canDelete: true,
      canRecategorize: true,
    });
  });

  it('FR-PERM-05 강등된 전 관리자는 공지 카테고리의 자기 글이 수정 false이고 수정하면 403, 다른 카테고리로 옮기면 O', async () => {
    // 요구사항 §4 마지막 줄: 회원이 관리자에서 강등되면 관리자 쓰기 카테고리의 자기 글은 옮기기 전까지 수정할 수 없다.
    const former = await ctx.createUser({ displayName: '강등된전관리자', role: 'admin' });
    const formerAgent = await ctx.loginAs(former);
    const notice = await noticeCategory();
    const free = await freeCategory();
    const mine = await createPost(formerAgent, notice.id);

    // 강등(역할 변경은 그 회원의 다음 요청부터 적용된다, FR-ADM-02와 같은 기준).
    await ctx.pool.query('update users set role = $2 where id = $1::bigint', [former.id, 'user']);

    expect((await detail(mine.id, formerAgent)).body.permissions).toEqual({
      canEdit: false,
      canDelete: true,
      canRecategorize: false,
    });

    const denied = await patchPost(formerAgent, mine.id, { title: '강등이 고친 제목' });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    expect((await postRow(mine.id))?.title).toBe('게시글 테스트 제목');

    // 다른 카테고리로 옮기기는 그와 동시에 허용된다(수정 후 카테고리의 쓰기 권한으로 판정한다).
    const moved = await patchPost(formerAgent, mine.id, { categoryId: free.id, title: '옮기면서 고친 제목' });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await postRow(mine.id))?.category_id).toBe(String(free.id));
    expect((await detail(mine.id, formerAgent)).body.permissions.canEdit).toBe(true);
  });
});

describe('FR-POST-07 입력 길이', () => {
  it('FR-POST-07 제목 201자·본문 100,001자·공백만 있는 제목은 400, 끝 값(200자·100,000자)은 201', async () => {
    const free = await freeCategory();

    const longTitle = await postAs(ownerAgent, { categoryId: free.id, title: '가'.repeat(201) });
    expect(longTitle.status).toBe(400);
    expect((longTitle.body.error.details as { path: string }[]).some((d) => d.path === 'title')).toBe(true);

    const longBody = await postAs(ownerAgent, { categoryId: free.id, bodyMd: '가'.repeat(100_001) });
    expect(longBody.status).toBe(400);
    expect((longBody.body.error.details as { path: string }[]).some((d) => d.path === 'bodyMd')).toBe(true);

    // 앞뒤 공백만 있는 값은 빈 값이다(FR-POST-07).
    const blankTitle = await postAs(ownerAgent, { categoryId: free.id, title: '   ' });
    expect(blankTitle.status).toBe(400);
    expect((blankTitle.body.error.details as { path: string }[]).some((d) => d.path === 'title')).toBe(true);

    const blankBody = await postAs(ownerAgent, { categoryId: free.id, bodyMd: '\n\t \n' });
    expect(blankBody.status).toBe(400);

    // 끝 값(제목 200자, 본문 100,000자)은 통과한다.
    const edge = await postAs(ownerAgent, { categoryId: free.id, title: '가'.repeat(200), bodyMd: '가'.repeat(100_000) });
    expect(edge.status, JSON.stringify(edge.body)).toBe(201);
    expect((edge.body as PostDetail).title.length).toBe(200);
  });

  it('FR-POST-07 앞뒤 공백은 버린 값이 저장되고 수정에서도 같은 기준이다', async () => {
    const free = await freeCategory();
    const created = await createPost(ownerAgent, free.id, { title: '  공백 글  ', bodyMd: '\n\n 공백 본문 \n' });
    expect(created.title).toBe('공백 글');
    expect(created.bodyMd).toBe('공백 본문');

    const edited = await patchPost(ownerAgent, created.id, { title: '  고친 글  ' });
    expect(edited.status).toBe(200);
    expect((edited.body as PostDetail).title).toBe('고친 글');
    expect((await postRow(created.id))?.title).toBe('고친 글');
  });
});

describe('FR-SRCH-03 검색용 본문', () => {
  it('FR-SRCH-03 body_text에는 Markdown 기호가 없고 내용은 있다', async () => {
    const free = await freeCategory();
    const bodyMd = [
      '# 서버 공지',
      '',
      '이것은 **강조**이고 [링크](https://example.com)이며 `code`다.',
      '',
      '- 항목1',
      '- 항목2',
    ].join('\n');
    const created = await createPost(ownerAgent, free.id, { bodyMd });

    // 본문 원문은 Markdown 그대로 저장된다(FR-POST-04).
    expect(created.bodyMd).toBe(bodyMd);

    const row = await postRow(created.id);
    if (row === null) throw new Error('글 행이 없다');
    expect(row.body_text).not.toContain('**');
    expect(row.body_text).not.toContain('#');
    expect(row.body_text).not.toContain('`');
    expect(row.body_text).toContain('강조');
    expect(row.body_text).toContain('링크');
    expect(row.body_text).toContain('항목1');
    // 연속 공백(줄바꿈 포함)은 한 칸으로 줄어든다(03-api §5).
    expect(row.body_text).toBe(row.body_text.replace(/\s+/g, ' ').trim());
  });

  it('FR-SRCH-03 본문을 수정하면 body_text도 함께 바뀐다', async () => {
    const free = await freeCategory();
    const created = await createPost(ownerAgent, free.id, { bodyMd: '# 원래 본문' });
    expect((await postRow(created.id))?.body_text).toBe('원래 본문');

    const edited = await patchPost(ownerAgent, created.id, { bodyMd: '**바뀐 본문** 서버' });
    expect(edited.status).toBe(200);

    const row = await postRow(created.id);
    expect(row?.body_md).toBe('**바뀐 본문** 서버');
    expect(row?.body_text).toBe('바뀐 본문 서버');
  });
});

describe('FR-POST-05 소유자의 수정', () => {
  it('FR-POST-05 제목·본문·카테고리를 바꾸면 수정일이 갱신된다', async () => {
    const free = await freeCategory();
    const child = await createCategory({ name: uniqueName('하위'), parentId: free.id, writeRole: 'user' });
    const created = await createPost(ownerAgent, free.id);
    const updatedAt = await fixUpdatedAt(created.id);

    const res = await patchPost(ownerAgent, created.id, {
      title: '고쳐 쓴 제목',
      bodyMd: '고쳐 쓴 **본문**',
      categoryId: child.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await postRow(created.id);
    expect(after?.title).toBe('고쳐 쓴 제목');
    expect(after?.body_md).toBe('고쳐 쓴 **본문**');
    expect(after?.body_text).toBe('고쳐 쓴 본문');
    expect(after?.category_id).toBe(String(child.id));
    // 수정일이 갱신된다(FR-POST-05).
    if (!after) throw new Error('글 행이 없다');
    expect(after.updated_at.toISOString()).not.toBe(updatedAt);
    expect(after.updated_at.getTime()).toBeGreaterThan(Date.parse(updatedAt));
    expect((res.body as PostDetail).updatedAt).toBe(after.updated_at.toISOString());
  });

  it('FR-POST-05 카테고리를 바꾸는 것도 수정일의 갱신 대상이다(02-data-model §5의 posts 행)', async () => {
    const free = await freeCategory();
    const otherCategory = await freeCategory();
    const created = await createPost(ownerAgent, free.id);
    const updatedAt = await fixUpdatedAt(created.id);

    const res = await patchPost(ownerAgent, created.id, { categoryId: otherCategory.id });
    expect(res.status).toBe(200);
    expect((await postRow(created.id))?.updated_at.toISOString()).not.toBe(updatedAt);
  });
});

/**
 * 동시 요청(05-plan §3의 2026-10-25 정정, I-4.1). 03-api §5는 글 변경 세 가지(수정·삭제·재분류)를
 * `withTx` 안에서 `findPostForUpdate`로 글 행을 잠근 뒤 판정·저장하게 하고, 저장 문의 조건에는
 * `deleted_at is null`을 남긴다(02-data-model §5). 아래 테스트는 실제 HTTP 요청을 `Promise.all`로
 * 동시에 보낸다. 라운드마다 글을 새로 만든다(삭제·수정 대상이 라운드 사이에도 겹치지 않게 한다).
 */

/** 라운드마다 만들지 않는 카테고리(이름 unique라 한 번만 만든다). `notice`는 재분류 대상(admin 쓰기). */
let concurrentFree: { id: number; name: string; writeRole: WriteRole } | null = null;
let concurrentNotice: { id: number; name: string; writeRole: WriteRole } | null = null;

async function concurrentCategories(): Promise<{
  free: { id: number; name: string; writeRole: WriteRole };
  notice: { id: number; name: string; writeRole: WriteRole };
}> {
  concurrentFree ??= await freeCategory();
  concurrentNotice ??= await noticeCategory();
  return { free: concurrentFree, notice: concurrentNotice };
}

/**
 * 행이 몇 번 바뀌었는지 보는 가장 간단한 방법: 행 머리(`xmin`)은 UPDATE마다 그 트랜잭션 번호로 갈린다.
 * 404로 물린 요청이 행을 건드리지 않는다는 것을 이 값으로 확인한다.
 */
async function postMark(id: number): Promise<number> {
  const found = await ctx.pool.query('select xmin::text::bigint as mark from posts where id = $1::bigint', [id]);
  return Number((found.rows[0] as { mark: number | string }).mark);
}

/**
 * `for update of p`를 기다리는 연결 수를 센다(`admin.test.ts`의 같은 방법).
 * 기다리는 모습이 보여야 두 쪽이 실제로 겹친다. 안 겹치면 순서대로 끝난 것을 동시처럼 착각한다.
 */
async function expectBlockedOnPost(expected: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const waiting = await ctx.pool.query(
      `select count(*)::int as n
         from pg_stat_activity
        where state = 'active' and wait_event_type = 'Lock' and query like '%for update of p%'`,
    );
    if (Number((waiting.rows[0] as { n: number }).n) >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`글 행의 잠금에서 기다리는 연결 ${expected}개를 확인하지 못했다`);
}

/** 같은 판정을 여러 번에 걸쳐 봐야 한다(동시는 결과 순서가 매번 같은 게 아니다). */
const CONCURRENT_ROUNDS = 20;

describe('FR-POST-06 동시로 삭제·수정·재분류(03-api §5의 2026-10-25 정정)', () => {
  it('FR-POST-06 같은 글을 동시에 두 번 지우면 204 하나와 404 하나이고 삭제 시각은 그대로다(20번 반복)', async () => {
    const { free } = await concurrentCategories();

    for (let round = 1; round <= CONCURRENT_ROUNDS; round += 1) {
      const mine = await createPost(ownerAgent, free.id, { title: `동시 삭제 라운드 ${round}` });
      const before = await postMark(mine.id);

      const responses = await Promise.all([
        ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin()),
        adminAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin()),
      ]);
      const codes = responses.map((res) => res.status).sort((left, right) => left - right);
      expect(codes, `라운드 ${round}: ${codes.join(',')}`).toEqual([204, 404]);

      const deleted = await postRow(mine.id);
      if (!deleted?.deleted_at) throw new Error(`라운드 ${round}: 삭제 시각이 없다(행이 남는다, FR-POST-06)`);
      const deletedAt = deleted.deleted_at.toISOString();
      const markAfterPair = await postMark(mine.id);
      // 지우는 요청 중 하나는 실제로 행을 바꿨다.
      expect(markAfterPair, `라운드 ${round}: 행이 한 번도 안 바뀌었다`).not.toBe(before);

      // 404로 물린 쪽은 행을 건드리지 않는다. 순차로 세 번째로 지울 때도 같다.
      const third = await ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin());
      expect(third.status, `라운드 ${round}의 세 번째 삭제`).toBe(404);
      const after = await postRow(mine.id);
      expect(after?.deleted_at?.toISOString(), `라운드 ${round}: 삭제 시각이 바뀌었다`).toBe(deletedAt);
      expect(after?.updated_at.toISOString(), `라운드 ${round}: 삭제는 수정일을 갱신하지 않는다`).toBe(
        deleted.updated_at.toISOString(),
      );
      expect(await postMark(mine.id), `라운드 ${round}: 404가 행을 고쳤다`).toBe(markAfterPair);
    }
  }, 60_000);

  it('FR-POST-06 수정과 삭제를 동시에 보내도 500이 없고, 수정이 404이면 제목은 그대로다(20번 반복)', async () => {
    const { free } = await concurrentCategories();

    for (let round = 1; round <= CONCURRENT_ROUNDS; round += 1) {
      const original = `동시 수정 라운드 ${round}`;
      const mine = await createPost(ownerAgent, free.id, { title: original });

      const [patched, removed] = await Promise.all([
        ownerAgent.patch(`/api/posts/${mine.id}`).set('Origin', origin()).send({ title: '동시에 고친 제목' }),
        adminAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin()),
      ]);

      // 수정은 200(삭제가 뒤에 확정됐다) 또는 404(삭제가 먼저 확정돼 잠을 기다린 뒤 삭제된 글을 봤다). 500은 없다.
      expect([200, 404], `라운드 ${round}: 수정 ${patched.status} ${patched.text}`).toContain(patched.status);
      expect(removed.status, `라운드 ${round}: 삭제 ${removed.status}`).toBe(204);

      const row = await postRow(mine.id);
      if (!row) throw new Error(`라운드 ${round}: 행이 사라졌다`);
      expect(row.deleted_at, `라운드 ${round}: 삭제가 행에 남지 않았다`).not.toBeNull();
      // 판정과 저장이 한 트랜잭션이므로 응답과 행의 값이 갈라지지 않는다.
      expect(
        row.title,
        `라운드 ${round}: 수정 ${patched.status}인데 제목이 응답과 다르다`,
      ).toBe(patched.status === 200 ? '동시에 고친 제목' : original);
    }
  }, 60_000);

  it('FR-PERM-04 재분류와 삭제를 동시에 보내도 삭제된 글의 카테고리는 그대로다(20번 반복)', async () => {
    const { free, notice } = await concurrentCategories();

    for (let round = 1; round <= CONCURRENT_ROUNDS; round += 1) {
      const mine = await createPost(ownerAgent, free.id, { title: `동시 재분류 라운드 ${round}` });

      const [moved, removed] = await Promise.all([
        recategorize(adminAgent, mine.id, notice.id),
        ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin()),
      ]);

      expect([200, 404], `라운드 ${round}: 재분류 ${moved.status} ${moved.text}`).toContain(moved.status);
      expect(removed.status, `라운드 ${round}: 삭제 ${removed.status}`).toBe(204);

      const row = await postRow(mine.id);
      if (!row) throw new Error(`라운드 ${round}: 행이 사라졌다`);
      expect(row.deleted_at, `라운드 ${round}: 삭제가 행에 남지 않았다`).not.toBeNull();
      // 재분류가 404이면(삭제가 먼저 확정됐다) 카테고리는 그대로다.
      expect(row.category_id, `라운드 ${round}: 재분류 ${moved.status}인데 카테고리가 바뀝니다`).toBe(
        String(moved.status === 200 ? notice.id : free.id),
      );
    }
  }, 60_000);
});

describe('FR-POST-06·FR-PERM-04 잠금과 삭제 조건(저장소)', () => {
  it('FR-POST-06 저장소: 삭제한 글에는 updatePost·recategorizePost는 null, softDeletePost는 false이고 행은 그대로다', async () => {
    const { free, notice } = await concurrentCategories();
    const mine = await createPost(ownerAgent, free.id, {
      title: '삭제한 글의 저장소 변경',
      bodyMd: '삭제한 글의 **본문**',
    });
    expect(await softDeletePost(ctx.pool, mine.id)).toBe(true);

    const mark = await postMark(mine.id);
    const before = await postRow(mine.id);
    if (!before?.deleted_at) throw new Error('삭제가 행에 남지 않았다');

    // 상세와 같은 기준(02-data-model §4: 항상 `deleted_at IS NULL`)으로 저장소도 대상을 걸러낸다.
    expect(await findPost(ctx.pool, mine.id)).toBeNull();
    expect(await findPostForUpdateViaTx(mine.id)).toBeNull();
    expect(await updatePost(ctx.pool, mine.id, { title: '바꾸려 합니다', bodyMd: '바꾸려 합니다' })).toBeNull();
    expect(await recategorizePost(ctx.pool, mine.id, notice.id)).toBeNull();
    expect(await softDeletePost(ctx.pool, mine.id)).toBe(false);

    const after = await postRow(mine.id);
    expect(after?.title).toBe(before.title);
    expect(after?.body_md).toBe(before.body_md);
    expect(after?.body_text).toBe(before.body_text);
    expect(after?.category_id).toBe(String(free.id));
    expect(after?.updated_at.toISOString()).toBe(before.updated_at.toISOString());
    expect(after?.deleted_at?.toISOString()).toBe(before.deleted_at.toISOString());
    // 세 함수 모두 행을 건드리지 않았다(행 머리가 그대로다).
    expect(await postMark(mine.id)).toBe(mark);
  });

  /** 글 변경의 순서(잠금 → 판정 → 저장)에서 첫 단추가 행을 잠그는지 확인한다. */
  it('FR-POST-06 findPostForUpdate는 글 행을 잠그고, 잠을 기다린 요청은 삭제된 글을 보지 못한다', async () => {
    const { free } = await concurrentCategories();
    const mine = await createPost(ownerAgent, free.id, { title: '글 행 잠금' });

    const holder = await ctx.pool.connect();
    try {
      await holder.query('begin');
      // 잠을 잡는다(이 트랜잭션이 판정·저장을 끝낼 쪽이다).
      expect((await findPostForUpdate(holder, mine.id))?.id).toBe(mine.id);

      // 다른 연결이 같은 글의 잠금을 기다린다. 기다리는 모습이 보여야 두 쪽이 실제로 겹친다.
      const waiter = withTx(ctx.pool, async (client) => await findPostForUpdate(client, mine.id));
      await expectBlockedOnPost(1);

      // 잠을 놓기 전에 이 쪽이 글을 지운다. 기다린 쪽은 READ COMMITTED로 다시 보므로 삭제된 글을 못 찾는다(라우트는 404).
      expect(await softDeletePost(holder, mine.id)).toBe(true);
      await holder.query('commit');

      expect(await waiter).toBeNull();
      expect((await postRow(mine.id))?.deleted_at).not.toBeNull();
    } finally {
      // commit까지 끝난 트랜잭션이라 rollback은 오류다(무시한다).
      await holder.query('rollback').catch(() => undefined);
      holder.release();
    }
  });

  /** 라우트가 `findPostForUpdate`를 쓰는지 HTTP 요청으로 고정한다(라우트가 `findPost`로 되돌리면 이 테스트가 잡는다). */
  it('FR-POST-06 삭제 요청은 글 행을 잠근 뒤 판정한다(다른 트랜잭션의 잠금에서 기다리는 것이 보인다)', async () => {
    const { free } = await concurrentCategories();
    const mine = await createPost(ownerAgent, free.id, { title: '잠을 기다리는 삭제' });

    const blocker = await ctx.pool.connect();
    try {
      await blocker.query('begin');
      // 글 행을 먼저 잡는다. 삭제 요청은 같은 글의 `for update of p`에서 이 잠금을 기다린다.
      await blocker.query('select p.id from posts p where p.id = $1::bigint for update of p', [mine.id]);

      // 보낸 뒤 기다린다(`Promise.resolve`가 superagent의 thenable을 깨워 실제로 보낸다).
      const pending = Promise.resolve(ownerAgent.delete(`/api/posts/${mine.id}`).set('Origin', origin()));
      await expectBlockedOnPost(1);
      await blocker.query('commit');

      expect((await pending).status, '잠금을 기다린 삭제는 실패하지 않는다').toBe(204);
      expect((await postRow(mine.id))?.deleted_at).not.toBeNull();
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }
  });

  /**
   * 잠금 읽기가 **글 행만** 잠그는 문장이어야 하는 이유를 고정한다. 조인까지 한 문장으로 잠그면
   * (EvalPlanQual) 다른 트랜잭션이 `category_id`를 바꿔 놓고 커밋했을 때 기다린 쪽이 그 행을 놓친다.
   * (0행 → 라우트는 404. 존재하고 삭제되지도 않은 글이 404가 된다 — 실측으로 확인한 결함, docs/decisions.md I-4.1)
   */
  it('FR-PERM-04 다른 요청이 카테고리를 바꾸는 동안에도 findPostForUpdate는 글을 놓치지 않는다', async () => {
    const { free, notice } = await concurrentCategories();
    const mine = await createPost(ownerAgent, free.id, { title: '재분류 중에 읽는 글' });

    const mover = await ctx.pool.connect();
    try {
      await mover.query('begin');
      // 카테고리를 바꾸는 트랜잭션이 글 행을 잡고 아직 끝내지 않았다.
      expect((await recategorizePost(mover, mine.id, notice.id))?.category.id).toBe(notice.id);

      const waiting = withTx(ctx.pool, async (client) => await findPostForUpdate(client, mine.id));
      await expectBlockedOnPost(1);
      await mover.query('commit');

      // 기다린 쪽은 글을 그대로 찾고, 바뀐 카테고리를 읽는다(조인 열쇠가 바뀌어도 행이 사라지지 않는다).
      const seen = await waiting;
      expect(seen?.id, '삭제되지 않은 글을 잠금 읽기가 놓쳤다').toBe(mine.id);
      expect(seen?.category.id).toBe(notice.id);
    } finally {
      await mover.query('rollback').catch(() => undefined);
      mover.release();
    }
  });
});

/** `withTx` 안에서 `findPostForUpdate`를 부르는 짧은 창(글 변경 라우트가 쓰는 순서와 같다). */
async function findPostForUpdateViaTx(id: number): Promise<unknown> {
  return withTx(ctx.pool, async (client) => await findPostForUpdate(client, id));
}
