import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request, { type Agent } from 'supertest';

import { createTestContext, type TestContext, type TestUser } from './helpers';

/**
 * 카테고리 API(03-api §4, FR-CAT-01~06).
 * 글 저장 라우터는 아직 없다(I-1.5). FR-CAT-05·06이 필요로 하는 글은 SQL INSERT로 준비한다(05-plan §I-1.4).
 * 변경 요청은 NFR-SEC-03에 따라 `Origin` 헤더를 넣는다.
 */

let ctx: TestContext;
let admin: TestUser;
let adminAgent: Agent;
/** 글 행을 만들 때 쓰는 작성자(posts.author_id는 users(id)를 참조한다). */
let author: TestUser;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await ctx.createUser({ displayName: '카테고리관리자', role: 'admin' });
  adminAgent = await ctx.loginAs(admin);
  author = await ctx.createUser({ displayName: '글작성자' });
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
type CategoryJson = {
  id: number;
  parentId: number | null;
  name: string;
  sortOrder: number;
  writeRole: WriteRole;
  children: CategoryJson[];
};

/** FR-CAT-01: 누구나 본다. 비회원으로 읽는다. */
async function fetchTree(): Promise<CategoryJson[]> {
  const res = await request(ctx.app).get('/api/categories');
  expect(res.status).toBe(200);
  return res.body as CategoryJson[];
}

function flatten(nodes: CategoryJson[]): CategoryJson[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}

async function findCategoryNode(id: number): Promise<CategoryJson | null> {
  return flatten(await fetchTree()).find((node) => node.id === id) ?? null;
}

function postCreate(payload: Record<string, unknown>, agent: Agent = adminAgent) {
  return agent.post('/api/admin/categories').set('Origin', origin()).send(payload);
}

/** 관리자 API로 카테고리를 만들고 201 응답을 돌려준다. 실패하면 이 테스트가 실패한다. */
async function createCategory(input: {
  name: string;
  parentId?: number | null;
  writeRole?: WriteRole;
}): Promise<CategoryJson> {
  const res = await postCreate(input);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as CategoryJson;
}

/** I-1.5 전이므로 글을 SQL로 직접 넣는다(05-plan §I-1.4). */
async function insertPost(
  categoryId: number,
  options: { deleted?: boolean; title?: string } = {},
): Promise<{ id: number; updatedAt: Date }> {
  const inserted = await ctx.pool.query(
    `insert into posts (category_id, author_id, title, body_md, body_text, deleted_at)
     values ($1, $2, $3, $4, $5, $6)
     returning id, updated_at`,
    [categoryId, author.id, options.title ?? '카테고리 테스트 글', '본문', '본문', options.deleted ? new Date() : null],
  );
  const row = inserted.rows[0] as { id: string; updated_at: Date };
  return { id: Number(row.id), updatedAt: row.updated_at };
}

async function postRows(postIds: number[]): Promise<{ id: string; category_id: string; deleted_at: Date | null }[]> {
  const found = await ctx.pool.query(
    `select id, category_id, deleted_at, updated_at from posts where id = ANY($1::bigint[]) order by id`,
    [postIds],
  );
  return found.rows as { id: string; category_id: string; deleted_at: Date | null }[];
}

async function categoryRowExists(id: number): Promise<boolean> {
  const found = await ctx.pool.query('select 1 as hit from categories where id = $1', [id]);
  return (found.rows as { hit: number }[]).length === 1;
}

describe('FR-CAT-01 카테고리 트리와 접근 권한', () => {
  it('FR-CAT-01 최상위·하위 트리와 같은 상위 안의 순서대로 나온다', async () => {
    const first = await createCategory({ name: uniqueName('최상위') });
    const second = await createCategory({ name: uniqueName('최상위') });
    const firstChild = await createCategory({ name: uniqueName('하위'), parentId: first.id });
    await createCategory({ name: uniqueName('하위'), parentId: first.id });

    const tree = await fetchTree();

    // 모든 항목이 트리 안에 있고, 하위는 children 안에만 있다(FR-CAT-01 최대 2단계).
    const firstNode = await findCategoryNode(first.id);
    const secondNode = await findCategoryNode(second.id);
    expect(firstNode).not.toBeNull();
    expect(secondNode).not.toBeNull();
    expect(firstNode?.parentId).toBeNull();
    expect(secondNode?.parentId).toBeNull();
    expect((await findCategoryNode(firstChild.id))?.parentId).toBe(first.id);
    expect(tree.some((root) => root.id === firstChild.id)).toBe(false);
    expect(firstNode?.children.map((child) => child.id)).toContain(firstChild.id);

    // 형제는 sortOrder 순(02-data-model §4). 최상위와 하위 모두에서 검사한다.
    const rootOrders = tree.map((root) => root.sortOrder);
    expect(rootOrders).toEqual([...rootOrders].sort((a, b) => a - b));
    const childOrders = (firstNode?.children ?? []).map((child) => child.sortOrder);
    expect(childOrders.length).toBe(2);
    expect(childOrders).toEqual([...childOrders].sort((a, b) => a - b));
    // 만든 순서대로 같은 상위 안의 다음 번호가 붙는다.
    expect(second.sortOrder).toBeGreaterThan(first.sortOrder);
  });

  it('FR-CAT-01 카테고리를 만드는 일은 비회원 401, 회원은 403', async () => {
    const member = await ctx.createUser({ displayName: '일반회원' });
    const memberAgent = await ctx.loginAs(member);
    const name = uniqueName('회원이만든카테고리');

    const anonymous = await request(ctx.app)
      .post('/api/admin/categories')
      .set('Origin', origin())
      .send({ name });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });

    const forbidden = await postCreate({ name }, memberAgent);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });

    // 거부는 저장되지 않는다.
    const names = await ctx.pool.query('select id from categories where name = $1', [name]);
    expect((names.rows as unknown[]).length).toBe(0);
  });

  it('FR-PERM-05 카테고리마다 쓰기 권한을 저장하고 응답에도 넣는다', async () => {
    const name = uniqueName('공지용');
    const created = await createCategory({ name, writeRole: 'admin' });
    expect(created.writeRole).toBe('admin');
    expect((await findCategoryNode(created.id))?.writeRole).toBe('admin');

    const changed = await adminAgent
      .patch(`/api/admin/categories/${created.id}`)
      .set('Origin', origin())
      .send({ writeRole: 'user' });
    expect(changed.status).toBe(200);
    expect(changed.body.writeRole).toBe('user');
    expect((await findCategoryNode(created.id))?.writeRole).toBe('user');
  });
});

describe('FR-CAT-02 카테고리 만들기', () => {
  it('FR-CAT-02 같은 상위 안에 같은 이름은 409, 다른 상위에는 같은 이름을 허용한다', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const name = uniqueName('같은이름');
    await createCategory({ name, parentId: parent.id });

    const duplicated = await postCreate({ name, parentId: parent.id });
    expect(duplicated.status).toBe(409);
    expect(duplicated.body).toEqual({ error: { code: 'CONFLICT', message: expect.any(String) } });

    // 최상위에는 같은 이름이 있을 수 있다(같은 상위 안만 검사한다).
    const elsewhere = await postCreate({ name });
    expect(elsewhere.status).toBe(201);

    const count = await ctx.pool.query('select count(*)::int as n from categories where name = $1', [name]);
    expect((count.rows[0] as { n: number }).n).toBe(2);
  });

  it('FR-CAT-02 하위의 하위와 없는 상위는 400', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const child = await createCategory({ name: uniqueName('하위'), parentId: parent.id });

    const thirdLevel = await postCreate({ name: uniqueName('3단계'), parentId: child.id });
    expect(thirdLevel.status).toBe(400);
    expect(thirdLevel.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: expect.stringContaining('두 단계') },
    });

    const missingParent = await postCreate({ name: uniqueName('없는하위'), parentId: 999_999 });
    expect(missingParent.status).toBe(400);
    expect(missingParent.body.error.code).toBe('VALIDATION_ERROR');

    // 3단계는 저장되지 않는다.
    expect(await categoryRowExists(child.id)).toBe(true);
    const deep = await ctx.pool.query('select id from categories where parent_id = $1', [child.id]);
    expect((deep.rows as unknown[]).length).toBe(0);
  });

  it('FR-CAT-02 이름 1자·31자와 없는 쓰기 권한은 400 VALIDATION_ERROR(details에 항목)', async () => {
    const tooShort = await postCreate({ name: '' });
    expect(tooShort.status).toBe(400);
    const shortDetails = (tooShort.body.error.details as { path: string; message: string }[]) ?? [];
    expect(shortDetails.some((detail) => detail.path === 'name')).toBe(true);

    const tooLong = await postCreate({ name: '가'.repeat(31) });
    expect(tooLong.status).toBe(400);
    const longDetails = (tooLong.body.error.details as { path: string; message: string }[]) ?? [];
    expect(longDetails.some((detail) => detail.path === 'name')).toBe(true);

    // 30자는 통과한다.
    const longest = '가'.repeat(21) + `-${randomUUID().slice(0, 8)}`;
    expect(longest.length).toBe(30);
    expect((await postCreate({ name: longest })).status).toBe(201);

    const badRole = await postCreate({ name: uniqueName('쓰기권한오류'), writeRole: 'everyone' });
    expect(badRole.status).toBe(400);
    const roleDetails = (badRole.body.error.details as { path: string }[]) ?? [];
    expect(roleDetails.some((detail) => detail.path === 'writeRole')).toBe(true);
  });
});

describe('FR-CAT-03 카테고리 이름·쓰기 권한 바꾸기', () => {
  it('FR-CAT-03 이름과 쓰기 권한을 바꾸고, 형제와 같은 이름으로 바꾸면 409, 없는 id는 404', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const first = await createCategory({ name: uniqueName('형제'), parentId: parent.id });
    const second = await createCategory({ name: uniqueName('형제'), parentId: parent.id });

    const renamed = uniqueName('바뀐이름');
    const ok = await adminAgent
      .patch(`/api/admin/categories/${first.id}`)
      .set('Origin', origin())
      .send({ name: renamed, writeRole: 'admin' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ id: first.id, name: renamed, writeRole: 'admin', parentId: parent.id });
    expect((await findCategoryNode(first.id))?.name).toBe(renamed);

    const conflict = await adminAgent
      .patch(`/api/admin/categories/${second.id}`)
      .set('Origin', origin())
      .send({ name: renamed });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({ error: { code: 'CONFLICT', message: expect.any(String) } });

    const missing = await adminAgent
      .patch('/api/admin/categories/999999')
      .set('Origin', origin())
      .send({ name: uniqueName('없는카테고리') });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    // 바꿀 값이 없으면 400(03-api §4 "하나 이상").
    const empty = await adminAgent.patch(`/api/admin/categories/${second.id}`).set('Origin', origin()).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('FR-CAT-04 카테고리 순서 바꾸기', () => {
  it('FR-CAT-04 같은 상위 안에서 순서를 바꾸면 트리에 그 순서가 반영되고 다른 상위는 그대로다', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const a = await createCategory({ name: '가', parentId: parent.id });
    const b = await createCategory({ name: '나', parentId: parent.id });
    const c = await createCategory({ name: '다', parentId: parent.id });
    // 다른 상위에 있는 형제(순서 바꾸기가 자기 상위만 건드리는지 확인한다).
    const otherParent = await createCategory({ name: uniqueName('상위') });
    const outside = await createCategory({ name: uniqueName('형제'), parentId: otherParent.id });
    const outsideSortOrder = outside.sortOrder;

    const res = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: parent.id, orderedIds: [c.id, a.id, b.id] });
    expect(res.status, JSON.stringify(res.body)).toBe(204);

    const node = await findCategoryNode(parent.id);
    expect(node?.children.map((child) => child.id)).toEqual([c.id, a.id, b.id]);
    expect(node?.children.map((child) => child.sortOrder)).toEqual([1, 2, 3]);

    const untouched = await ctx.pool.query('select sort_order from categories where id = $1', [outside.id]);
    expect((untouched.rows[0] as { sort_order: number }).sort_order).toBe(outsideSortOrder);
  });

  it('FR-CAT-04 집합이 다르면(빼거나 중복·다른 상위) 400이고 순서는 그대로다', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const a = await createCategory({ name: uniqueName('형제'), parentId: parent.id });
    const b = await createCategory({ name: uniqueName('형제'), parentId: parent.id });
    const otherParent = await createCategory({ name: uniqueName('상위') });
    const other = await createCategory({ name: uniqueName('다른상위'), parentId: otherParent.id });

    const before = (await findCategoryNode(parent.id))?.children.map((child) => child.id);

    const missingOne = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: parent.id, orderedIds: [a.id] });
    expect(missingOne.status).toBe(400);
    expect(missingOne.body.error.code).toBe('VALIDATION_ERROR');

    const duplicated = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: parent.id, orderedIds: [a.id, a.id] });
    expect(duplicated.status).toBe(400);

    // 다른 상위의 id를 섞으면 거부한다.
    const foreign = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: parent.id, orderedIds: [a.id, other.id] });
    expect(foreign.status).toBe(400);

    expect((await findCategoryNode(parent.id))?.children.map((child) => child.id)).toEqual(before);
    expect(await categoryRowExists(b.id)).toBe(true);
    expect((await findCategoryNode(other.id))?.sortOrder).toBe(other.sortOrder);
  });

  it('FR-CAT-04 최상위 순서도 같은 방식으로 바꾼다', async () => {
    const first = await createCategory({ name: uniqueName('최상위') });
    const second = await createCategory({ name: uniqueName('최상위') });

    const res = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: null, orderedIds: [] });
    // 전체 집합을 요구하므로 빈 배열은 거부된다.
    expect(res.status).toBe(400);

    const currentRoots = (await fetchTree()).map((root) => root.id);
    const reordered = [second.id, first.id, ...currentRoots.filter((id) => id !== first.id && id !== second.id)];
    const ok = await adminAgent
      .put('/api/admin/categories/order')
      .set('Origin', origin())
      .send({ parentId: null, orderedIds: reordered });
    expect(ok.status, JSON.stringify(ok.body)).toBe(204);

    const tree = await fetchTree();
    expect(tree.slice(0, 2).map((root) => root.id)).toEqual([second.id, first.id]);
  });
});

describe('FR-CAT-05·FR-CAT-06 카테고리를 지우고 글을 옮기기', () => {
  it('FR-CAT-05 하위 카테고리가 있는 카테고리는 409와 이유를 알려준다', async () => {
    const parent = await createCategory({ name: uniqueName('상위') });
    const child = await createCategory({ name: uniqueName('하위'), parentId: parent.id });

    const res = await adminAgent.delete(`/api/admin/categories/${parent.id}`).set('Origin', origin());
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: 'CONFLICT', message: expect.stringContaining('삭제할 수 없습니다') },
    });
    expect(await categoryRowExists(parent.id)).toBe(true);
    expect(await categoryRowExists(child.id)).toBe(true);
  });

  it('FR-CAT-05 글이 있는 카테고리는 409, 삭제한 글만 있어도 409', async () => {
    const withPost = await createCategory({ name: uniqueName('글있음') });
    await insertPost(withPost.id);
    expect(
      (await adminAgent.delete(`/api/admin/categories/${withPost.id}`).set('Origin', origin())).status,
    ).toBe(409);

    const withDeleted = await createCategory({ name: uniqueName('삭제한글있음') });
    await insertPost(withDeleted.id, { deleted: true });
    const deletedOnly = await adminAgent.delete(`/api/admin/categories/${withDeleted.id}`).set('Origin', origin());
    expect(deletedOnly.status).toBe(409);
    expect(deletedOnly.body.error.code).toBe('CONFLICT');
    expect(await categoryRowExists(withDeleted.id)).toBe(true);
  });

  it('FR-CAT-05 하위와 글이 없으면 204로 사라진다', async () => {
    const lonely = await createCategory({ name: uniqueName('비운카테고리') });
    expect(await categoryRowExists(lonely.id)).toBe(true);

    const res = await adminAgent.delete(`/api/admin/categories/${lonely.id}`).set('Origin', origin());
    expect(res.status).toBe(204);
    expect(await categoryRowExists(lonely.id)).toBe(false);
    expect(await findCategoryNode(lonely.id)).toBeNull();

    const missing = await adminAgent.delete('/api/admin/categories/999999').set('Origin', origin());
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('FR-CAT-06 한 카테고리의 글을 다른 카테고리로 한꺼번에 옮기고 그 수를 알려준다', async () => {
    const source = await createCategory({ name: uniqueName('옮길원본') });
    const target = await createCategory({ name: uniqueName('옮길대상') });
    const kept = await insertPost(source.id, { title: '남는 글' });
    const deleted = await insertPost(source.id, { title: '삭제한 글', deleted: true });

    const res = await adminAgent
      .post(`/api/admin/categories/${source.id}/move-posts`)
      .set('Origin', origin())
      .send({ targetCategoryId: target.id });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ moved: 2 });

    // 삭제한 글도 함께 옮긴다(FR-CAT-06). `updated_at`은 그대로(02-data-model §4).
    const rows = await postRows([kept.id, deleted.id]);
    expect(rows.map((row) => Number(row.category_id))).toEqual([target.id, target.id]);
    expect(rows.map((row) => row.deleted_at !== null)).toEqual([false, true]);
    const keptRow = await ctx.pool.query('select updated_at from posts where id = $1', [kept.id]);
    expect((keptRow.rows[0] as { updated_at: Date }).updated_at.getTime()).toBe(kept.updatedAt.getTime());

    // 비운 카테고리는 이제 삭제된다(FR-CAT-05와 이어진다).
    expect((await adminAgent.delete(`/api/admin/categories/${source.id}`).set('Origin', origin())).status).toBe(204);
    expect(await categoryRowExists(source.id)).toBe(false);
  });

  it('FR-CAT-06 자기 자신으로 옮기려 하면 400, 없는 대상은 404', async () => {
    const source = await createCategory({ name: uniqueName('원본') });

    const self = await adminAgent
      .post(`/api/admin/categories/${source.id}/move-posts`)
      .set('Origin', origin())
      .send({ targetCategoryId: source.id });
    expect(self.status).toBe(400);
    expect(self.body.error.code).toBe('VALIDATION_ERROR');

    const missingTarget = await adminAgent
      .post(`/api/admin/categories/${source.id}/move-posts`)
      .set('Origin', origin())
      .send({ targetCategoryId: 999999 });
    expect(missingTarget.status).toBe(404);
    expect(missingTarget.body.error.code).toBe('NOT_FOUND');

    const missingSource = await adminAgent
      .post('/api/admin/categories/999999/move-posts')
      .set('Origin', origin())
      .send({ targetCategoryId: source.id });
    expect(missingSource.status).toBe(404);

    // 거부는 저장되지 않는다.
    const count = await ctx.pool.query('select count(*)::int as n from posts where category_id = $1', [source.id]);
    expect((count.rows[0] as { n: number }).n).toBe(0);
  });
});
