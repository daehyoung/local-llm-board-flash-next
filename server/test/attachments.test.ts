import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request, { type Agent } from 'supertest';

import { DEFAULT_ATTACHMENT_MAX_BYTES, DEFAULT_ATTACHMENT_MAX_COUNT, loadConfig } from '../src/config';
import { ATTACHMENT_EXTENSIONS } from '../src/lib/attachments';
import {
  createTestContext,
  TEST_ATTACHMENT_MAX_BYTES,
  TEST_ATTACHMENT_MAX_COUNT,
  type TestContext,
  type TestUser,
} from './helpers';

/**
 * 첨부 파일 서버(03-api §9, 요구사항 §3.7 FR-ATT-01~07와 §4의 첨부 두 행).
 * 테스트 설정의 한도는 1KB와 3개다(`test/helpers.ts`) — 한도를 넘는 요청을 작은 파일로 시험한다(FR-ATT-03).
 * 올리기는 `express.raw` 본문이라 `Content-Type: application/octet-stream` + 쿼리 `filename` + Buffer를 보낸다.
 * 변경 요청은 NFR-SEC-03에 따라 `Origin` 헤더를 넣는다(넣지 않는 칸이 있다는 뜻인 테스트도 있다).
 */

let ctx: TestContext;
let admin: TestUser;
let adminAgent: Agent;
/** 글과 첨부 소유자가 되는 회원(§4 표의 `회원 (자기 글)` 열). */
let owner: TestUser;
let ownerAgent: Agent;
/** 남의 글을 건드리는 회원(표의 `회원 (남의 글)` 열). */
let other: TestUser;
let otherAgent: Agent;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await ctx.createUser({ displayName: '첨부관리자', role: 'admin' });
  adminAgent = await ctx.loginAs(admin);
  owner = await ctx.createUser({ displayName: '글주인' });
  ownerAgent = await ctx.loginAs(owner);
  other = await ctx.createUser({ displayName: '남의회원' });
  otherAgent = await ctx.loginAs(other);
});

afterAll(async () => {
  await ctx.close();
});

type Attachment = { id: number; filename: string; sizeBytes: number; createdAt: string };
type WriteRole = 'user' | 'admin';
type PostDetail = {
  id: number;
  title: string;
  updatedAt: string;
  attachments: Attachment[];
  permissions: { canEdit: boolean; canDelete: boolean; canRecategorize: boolean };
};

function origin(): string {
  return ctx.config.appOrigin;
}

function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

/** 같은 상위 안의 이름은 unique이므로 카테고리도 테스트마다 새로 만든다. */
async function createCategory(input: { name: string; writeRole: WriteRole }): Promise<{ id: number }> {
  const res = await adminAgent.post('/api/admin/categories').set('Origin', origin()).send(input);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: number };
}

function freeCategory(): Promise<{ id: number }> {
  return createCategory({ name: uniqueName('자유'), writeRole: 'user' });
}

function noticeCategory(): Promise<{ id: number }> {
  return createCategory({ name: uniqueName('공지'), writeRole: 'admin' });
}

async function createPost(agent: Agent, categoryId: number, title = '첨부 테스트 글'): Promise<PostDetail> {
  const res = await agent
    .post('/api/posts')
    .set('Origin', origin())
    .send({ categoryId, title, bodyMd: '첨부 테스트 본문' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as PostDetail;
}

/** 상세 보기. `agent`를 생략하면 쿠키 없는 요청(비회원)이다. */
async function detail(id: number, agent?: Agent): Promise<{ status: number; body: PostDetail }> {
  const req = agent ?? request(ctx.app);
  const res = await req.get(`/api/posts/${id}`);
  return { status: res.status, body: res.body as PostDetail };
}

type UploadOptions = {
  /** 기본값과 다르게 보내는 요청 본문 형식(FR-ATT-04가 아니라 본문을 읽지 못하는 경우를 만든다). */
  contentType?: string;
  /** `null`이면 `Origin` 헤더를 넣지 않는다(NFR-SEC-03). */
  origin?: string | null;
};

/** 첨부 올리기(03-api §9): 본문 = 파일 바이트, 이름은 쿼리 `filename`. */
function upload(agent: Agent, postId: number, filename: string, data: Buffer, options: UploadOptions = {}) {
  const req = agent
    .post(`/api/posts/${postId}/attachments`)
    .set('Content-Type', options.contentType ?? 'application/octet-stream')
    .query({ filename })
    .send(data);
  const value = options.origin === undefined ? origin() : options.origin;
  return value === null ? req : req.set('Origin', value);
}

/** 올리고 201을 기대한 뒤 첨부 객체를 돌려준다. 실패하면 이 테스트가 실패한다. */
async function uploadOk(agent: Agent, postId: number, filename: string, data = payload()): Promise<Attachment> {
  const res = await upload(agent, postId, filename, data);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Attachment;
}

/**
 * 내려받기. 응답이 파일 바이트이므로 직접 읽는다(404의 JSON도 같이 읽을 수 있게 content-type을 본다).
 * `agent`가 `null`이면 비회원 요청이다.
 */
function download(agent: Agent | null, postId: number, attachmentId: number) {
  const path = `/api/posts/${postId}/attachments/${attachmentId}`;
  const req = agent === null ? request(ctx.app).get(path) : agent.get(path);
  return req.buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    res.on('end', () => {
      const all = Buffer.concat(chunks);
      const type = String(res.headers['content-type'] ?? '');
      cb(null, type.includes('json') ? JSON.parse(all.toString('utf8')) : all);
    });
  });
}

/** 내려받기 응답에서 바이트만 꺼낸다(200일 때만 호출한다). */
async function downloadBytes(agent: Agent | null, postId: number, attachmentId: number): Promise<Buffer> {
  const res = await download(agent, postId, attachmentId);
  expect(res.status, `${attachmentId} 내려받기 실패`).toBe(200);
  expect(Buffer.isBuffer(res.body), `본문이 Buffer가 아니다: ${JSON.stringify(res.body)}`).toBe(true);
  return res.body as Buffer;
}

function deleteAttachment(agent: Agent, postId: number, attachmentId: number) {
  return agent.delete(`/api/posts/${postId}/attachments/${attachmentId}`).set('Origin', origin());
}

/** 서버가 파일을 어디에 두든(DB) 첨부 행을 SQL로 확인한다(FR-ATT-07: 첨부 기록은 남는다). */
async function attachmentRows(postId: number): Promise<{ id: string; filename: string; size_bytes: number }[]> {
  const rows = await ctx.pool.query(
    'select id, filename, size_bytes from attachments where post_id = $1::bigint order by id',
    [postId],
  );
  return rows.rows as { id: string; filename: string; size_bytes: number }[];
}

/** 한도를 작은 파일로 시험할 수 있게, 한도 바로 아래 크기의 본문을 만든다. */
function payload(): Buffer {
  return Buffer.from(`%PDF-1.4 첨부 테스트 바이트 ${randomUUID().slice(0, 8)}`, 'utf8');
}

describe('요구사항 §4 첨부 파일 두 행', () => {
  it('FR-PERM-01 첨부 추가·삭제: 비회원 401 / 회원 자기 글 201·204 / 회원 남의 글 403 / 관리자 자기 글 201·204 / 관리자 남의 글 403', async () => {
    const free = await freeCategory();
    const membersPost = await createPost(ownerAgent, free.id, '회원 글의 첨부');
    const adminsPost = await createPost(adminAgent, free.id, '관리자 글의 첨부');

    // 회원 자기 글: 올리고 지운다(201·204).
    const mineAttachment = await uploadOk(ownerAgent, membersPost.id, '자기-글.pdf');
    expect((await deleteAttachment(ownerAgent, membersPost.id, mineAttachment.id)).status).toBe(204);

    // 관리자 자기 글: 올리고 지운다(201·204).
    const adminAttachment = await uploadOk(adminAgent, adminsPost.id, '관리자-글.pdf');
    expect((await deleteAttachment(adminAgent, adminsPost.id, adminAttachment.id)).status).toBe(204);

    // 남의 글: 회원·관리자 모두 추가·삭제 403(관리는 삭제만 허용되는 글 수정과 다르다, §4 표).
    for (const [label, agent] of [
      ['회원', otherAgent],
      ['관리자', adminAgent],
    ] as const) {
      const added = await upload(agent, membersPost.id, '남의-글.pdf', payload());
      expect(added.status, `${label}의 남의 글 추가`).toBe(403);
      expect(added.body.error.code).toBe('FORBIDDEN');

      const still = await uploadOk(ownerAgent, membersPost.id, '삭제-대상.pdf');
      const removed = await deleteAttachment(agent, membersPost.id, still.id);
      expect(removed.status, `${label}의 남의 글 첨부 삭제`).toBe(403);
      expect((await detail(membersPost.id)).body.attachments.map((a) => a.id)).toContain(still.id);
    }

    // 비회원: 추가·삭제 모두 401(로그인 필요). 개수 한도에 얽히지 않게 글을 하나 더 쓴다.
    const anonymousTarget = await createPost(ownerAgent, free.id, '비회원 첨부 대상');
    const forAnonymous = await uploadOk(ownerAgent, anonymousTarget.id, '비회원-대상.pdf');

    const anonymousAdd = await request(ctx.app)
      .post(`/api/posts/${anonymousTarget.id}/attachments`)
      .set('Content-Type', 'application/octet-stream')
      // `Origin`은 넣는다. 넣지 않으면 NFR-SEC-03의 403이 먼저 나와서 이 칸(로그인 필요 401)을 못 본다.
      .set('Origin', origin())
      .query({ filename: '비회원-추가.pdf' })
      .send(payload());
    expect(anonymousAdd.status).toBe(401);
    expect(anonymousAdd.body.error.code).toBe('UNAUTHENTICATED');

    const anonymousDelete = await request(ctx.app)
      .delete(`/api/posts/${anonymousTarget.id}/attachments/${forAnonymous.id}`)
      .set('Origin', origin());
    expect(anonymousDelete.status).toBe(401);
    expect((await detail(anonymousTarget.id)).body.attachments.map((a) => a.id)).toEqual([forAnonymous.id]);
  });

  it('FR-PERM-01 첨부 내려받기: 비회원·회원(자기/남의 글)·관리자(자기/남의 글) 다섯 칸 모두 200', async () => {
    const free = await freeCategory();
    const membersPost = await createPost(ownerAgent, free.id, '회원 글 내려받기');
    const adminsPost = await createPost(adminAgent, free.id, '관리자 글 내려받기');
    const data = payload();
    const onMembersPost = await uploadOk(ownerAgent, membersPost.id, '회원-글.pdf', data);
    const onAdminsPost = await uploadOk(adminAgent, adminsPost.id, '관리자-글.pdf', data);

    const cells = [
      { label: '비회원', agent: null as Agent | null, post: membersPost, attachment: onMembersPost },
      { label: '회원 (자기 글)', agent: ownerAgent, post: membersPost, attachment: onMembersPost },
      { label: '회원 (남의 글)', agent: otherAgent, post: membersPost, attachment: onMembersPost },
      { label: '관리자 (자기 글)', agent: adminAgent, post: adminsPost, attachment: onAdminsPost },
      { label: '관리자 (남의 글)', agent: adminAgent, post: membersPost, attachment: onMembersPost },
    ];

    for (const cell of cells) {
      const bytes = await downloadBytes(cell.agent, cell.post.id, cell.attachment.id);
      expect(bytes.equals(data), `${cell.label}의 내려받기 바이트`).toBe(true);
    }
  });

  it('FR-PERM-05 강등된 전 관리자는 관리자 쓰기 카테고리의 자기 글에 첨부를 올릴 수 없다(403)', async () => {
    // 요구사항 §4 마지막 줄(첨부 추가·삭제는 글 수정과 같은 규칙, 01-permissions §3).
    const former = await ctx.createUser({ displayName: '강등된전관리자', role: 'admin' });
    const formerAgent = await ctx.loginAs(former);
    const notice = await noticeCategory();
    const mine = await createPost(formerAgent, notice.id, '강등된 전 관리자의 공지 글');

    await ctx.pool.query('update users set role = $2 where id = $1::bigint', [former.id, 'user']);

    expect((await detail(mine.id, formerAgent)).body.permissions.canEdit).toBe(false);
    const denied = await upload(formerAgent, mine.id, '공지-첨부.pdf', payload());
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    expect((await detail(mine.id, formerAgent)).body.attachments).toEqual([]);
    expect(await attachmentRows(mine.id)).toHaveLength(0);

    // 같은 회원이 쓰기 권한이 회원인 카테고리로 옮기면 그 글에는 첨부를 올릴 수 있다(수정 규칙과 같이 풀린다).
    const free = await freeCategory();
    const moved = await formerAgent
      .patch(`/api/posts/${mine.id}`)
      .set('Origin', origin())
      .send({ categoryId: free.id });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect((await uploadOk(formerAgent, mine.id, '자유-첨부.pdf')).filename).toBe('자유-첨부.pdf');
  });
});

describe('FR-ATT-01·FR-ATT-02 첨부를 바꿔도 글 수정일은 그대로', () => {
  it('FR-ATT-01 올린 뒤 상세 attachments에 이름·크기가 있고 글 updatedAt이 그대로다', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '첨부 목록');
    const before = (await detail(post.id)).body.updatedAt;
    const data = Buffer.from('한글 이름 첨부 본문', 'utf8');

    const first = await uploadOk(ownerAgent, post.id, '첫 파일.txt', data);
    const second = await uploadOk(ownerAgent, post.id, '두 번째.png', payload());

    const body = (await detail(post.id)).body;
    expect(body.attachments.map((a) => a.filename)).toEqual(['첫 파일.txt', '두 번째.png']); // id 순서
    expect(body.attachments.map((a) => a.sizeBytes)).toEqual([data.length, second.sizeBytes]);
    expect(first.sizeBytes).toBe(data.length);
    expect(Date.parse(body.attachments[0].createdAt)).not.toBeNaN();
    expect(body.updatedAt, '첨부는 글 수정일이 아니다(FR-ATT-01)').toBe(before);
    expect((await postRow(post.id))?.updated_at.toISOString()).toBe(before);
  });

  it('FR-ATT-02 삭제 204 뒤 상세에서 빠지고 내려받을 수 없고, 다른 글의 첨부 id로 삭제해도 404, updatedAt 그대로', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '첨부 삭제');
    const otherPost = await createPost(ownerAgent, free.id, '다른 글의 첨부');
    const before = (await detail(post.id)).body.updatedAt;

    const kept = await uploadOk(ownerAgent, post.id, '남기는 파일.pdf');
    const removed = await uploadOk(ownerAgent, post.id, '지우는 파일.pdf');
    const onOther = await uploadOk(ownerAgent, otherPost.id, '다른-글.pdf');

    const res = await deleteAttachment(ownerAgent, post.id, removed.id);
    expect(res.status, JSON.stringify(res.body)).toBe(204);

    const body = (await detail(post.id)).body;
    expect(body.attachments.map((a) => a.id)).toEqual([kept.id]);
    const gone = await download(null, post.id, removed.id);
    expect(gone.status).toBe(404);
    expect(gone.body.error.code).toBe('NOT_FOUND');
    // 같은 id를 다시 지워도 404.
    expect((await deleteAttachment(ownerAgent, post.id, removed.id)).status).toBe(404);
    expect(body.updatedAt, '첨부 삭제도 글 수정일이 아니다').toBe(before);
    expect((await postRow(post.id))?.updated_at.toISOString()).toBe(before);

    // 다른 글의 첨부 id로 삭제하면 404이고 그 첨부는 그대로 남는다(그 글의 것만 찾는다).
    const cross = await deleteAttachment(ownerAgent, post.id, onOther.id);
    expect(cross.status).toBe(404);
    expect((cross.body.error.details as { path: string }[]).some((d) => d.path === 'attachmentId')).toBe(true);
    expect((await detail(otherPost.id)).body.attachments.map((a) => a.id)).toEqual([onOther.id]);
  });
});

describe('FR-ATT-03 크기와 개수 한도', () => {
  it('FR-ATT-03 한도와 같은 크기는 201, 한도 + 1바이트는 400(details path file)', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '크기 한도');
    const max = ctx.config.attachmentMaxBytes;
    expect(max).toBe(TEST_ATTACHMENT_MAX_BYTES);

    const edge = await upload(ownerAgent, post.id, '딱-한도.pdf', Buffer.alloc(max, 0x41));
    expect(edge.status, JSON.stringify(edge.body)).toBe(201);
    expect((edge.body as Attachment).sizeBytes).toBe(max);

    const over = await upload(ownerAgent, post.id, '한-자-크.pdf', Buffer.alloc(max + 1, 0x42));
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('VALIDATION_ERROR');
    const details = over.body.error.details as { path: string; message: string }[];
    expect(details.some((d) => d.path === 'file')).toBe(true);
    expect(details.some((d) => d.message.includes('파일이 너무 큽니다'))).toBe(true);
    // 한도를 넘는 본문을 읽지 않았으므로 첨부는 그대로 1개다.
    expect(await attachmentRows(post.id)).toHaveLength(1);
  });

  it('FR-ATT-03 0바이트와, 본문을 읽지 못하는 요청은 400(details path file)', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '빈 파일');

    const empty = await upload(ownerAgent, post.id, '빈-파일.pdf', Buffer.alloc(0));
    expect(empty.status).toBe(400);
    expect((empty.body.error.details as { path: string }[]).some((d) => d.path === 'file')).toBe(true);

    // 본문 형식이 다르면 서버가 바이트를 읽지 못한다 → 같은 400(03-api §9 3번 ③).
    const wrongType = await upload(ownerAgent, post.id, '형식-다름.pdf', Buffer.from('txt'), {
      contentType: 'text/plain',
    });
    expect(wrongType.status).toBe(400);
    expect((wrongType.body.error.details as { path: string }[]).some((d) => d.path === 'file')).toBe(true);
    expect(await attachmentRows(post.id)).toHaveLength(0);
  });

  it('FR-ATT-03 한도 개수까지는 201, 그다음은 409이고 DB 첨부 수도 한도다', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '개수 한도');
    const max = ctx.config.attachmentMaxCount;
    expect(max).toBe(TEST_ATTACHMENT_MAX_COUNT);

    for (let i = 1; i <= max; i += 1) {
      const res = await upload(ownerAgent, post.id, `첨부-${i}.pdf`, Buffer.from(`본문 ${i}`, 'utf8'));
      expect(res.status, `${i}번째 첨부`).toBe(201);
    }

    const over = await upload(ownerAgent, post.id, '너무-많은.pdf', Buffer.from('본문', 'utf8'));
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('CONFLICT');
    expect(over.body.error.message).toBe(`첨부 파일은 글당 ${max}개까지입니다.`);
    expect(await attachmentRows(post.id)).toHaveLength(max);

    // 하나를 지우면 그 자리만큼 다시 들어간다.
    const listed = (await detail(post.id)).body.attachments;
    expect((await deleteAttachment(ownerAgent, post.id, listed[0].id)).status).toBe(204);
    expect((await upload(ownerAgent, post.id, '다시.pdf', Buffer.from('다시', 'utf8'))).status).toBe(201);
    expect(await attachmentRows(post.id)).toHaveLength(max);
  });

  it('FR-ATT-03 같은 글에 (한도 + 1)개를 동시에 올리면 201이 한도 개수, 409가 하나이고 DB 행도 한도다', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '동시 첨부');
    const max = ctx.config.attachmentMaxCount;

    const responses = await Promise.all(
      Array.from({ length: max + 1 }, (_unused, index) =>
        upload(ownerAgent, post.id, `동시-${index}.pdf`, Buffer.from(`본문 ${index}`, 'utf8')),
      ),
    );

    const codes = responses.map((res) => res.status).sort((left, right) => left - right);
    expect(codes).toEqual([...Array(max).fill(201), 409]);
    expect(responses.some((res) => res.status === 500), '500이 있으면 안 된다').toBe(false);
    expect(await attachmentRows(post.id)).toHaveLength(max);
    expect((await detail(post.id)).body.attachments).toHaveLength(max);
  });

  it('FR-ATT-03 한도보다 크게(한도 + 5) 동시에 올리면 201은 한도 개수뿐이고 나머지는 409다', async () => {
    // 위에서 한 개 더 보탠 동시(한도 + 1)는 창이 좁아 **자물쇠를 빼도 맞는 값이 나오는 때가 있다**(실측: 세 번 중 한 번 통과).
    // 그래서 창을 넓게 쓴다: 자물쇠가 없으면 201이 한도를 넘고(DB 행도 같이 늘어난다) 아래 잠금 관찰 테스트도 걸린다.
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '동시 첨부 넓은 창');
    const max = ctx.config.attachmentMaxCount;
    const sent = max + 5;

    const responses = await Promise.all(
      Array.from({ length: sent }, (_unused, index) =>
        upload(ownerAgent, post.id, `넓은-동시-${index}.pdf`, Buffer.from(`본문 ${index}`, 'utf8')),
      ),
    );

    const codes = responses.map((res) => res.status);
    expect(codes.filter((code) => code >= 500), `500이 있으면 안 된다: ${codes.join(',')}`).toHaveLength(0);
    expect(codes.filter((code) => code === 201).length, `201 개수: ${codes.join(',')}`).toBe(max);
    expect(codes.filter((code) => code === 409).length, `409 개수: ${codes.join(',')}`).toBe(sent - max);
    expect(await attachmentRows(post.id)).toHaveLength(max);
  });

  it('FR-ATT-03 올리기는 글 행을 잠근 뒤 개수를 센다(다른 트랜잭션의 잠금에서 기다리는 것이 보인다)', async () => {
    // 잠금 자체를 고정한다. `posts.test.ts`의 같은 방법: 다른 연결이 글 행을 먼저 잡으면 올리기는 거기서 기다린다.
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '잠을 기다리는 첨부');

    const blocker = await ctx.pool.connect();
    try {
      await blocker.query('begin');
      await blocker.query('select p.id from posts p where p.id = $1::bigint for update of p', [post.id]);

      // 보낸 뒤 기다린다(`Promise.resolve`가 superagent의 thenable을 깨워 실제로 보낸다).
      const pending = Promise.resolve(upload(ownerAgent, post.id, '잠기.pdf', payload()));
      await expectBlockedOnPost(1);
      await blocker.query('commit');

      const res = await pending;
      expect(res.status, '잠금을 기다린 올리기는 실패하지 않는다').toBe(201);
      expect((await detail(post.id)).body.attachments.map((a) => a.filename)).toEqual(['잠기.pdf']);
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }
  });

  it('FR-ATT-03 환경 변수가 없으면 설정 기본값은 10485760과 5다', () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    expect(DEFAULT_ATTACHMENT_MAX_BYTES).toBe(10_485_760);
    expect(DEFAULT_ATTACHMENT_MAX_COUNT).toBe(5);
    expect(config.attachmentMaxBytes).toBe(10_485_760);
    expect(config.attachmentMaxCount).toBe(5);

    // 값이 있으면 환경 변수가 우선한다(00-overview §6).
    const custom = loadConfig({ NODE_ENV: 'test', ATTACHMENT_MAX_BYTES: '2048', ATTACHMENT_MAX_COUNT: '2' });
    expect(custom.attachmentMaxBytes).toBe(2048);
    expect(custom.attachmentMaxCount).toBe(2);
  });
});

describe('FR-ATT-04 허용한 종류의 파일만 받는다', () => {
  it('FR-ATT-04 확장자 대소문자는 가리지 않는다(보고서.PDF 201)', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '확장자 대소문자');
    const created = await uploadOk(ownerAgent, post.id, '보고서.PDF', Buffer.from('pdf', 'utf8'));
    expect(created.filename).toBe('보고서.PDF');
  });

  it('FR-ATT-04 목록 밖 확장자·이상한 이름은 400(details path filename)', async () => {
    const free = await freeCategory();
    const rejected: { filename: string; label: string }[] = [
      { filename: 'run.exe', label: '목록 밖 확장자' },
      { filename: 'noext', label: '확장자 없음' },
      { filename: '.pdf', label: '이름이 없는 .pdf' },
      { filename: 'a/b.pdf', label: '경로 문자' },
      { filename: 'a\\b.pdf', label: '역슬래시' },
      { filename: 'x.svg', label: '본문에 넣는 이미지' },
      { filename: `${'가'.repeat(256)}.pdf`, label: '256자 넘는 이름' },
      { filename: '   ', label: '공백만 있는 이름' },
    ];

    for (const cell of rejected) {
      const post = await createPost(ownerAgent, free.id, `거부-${cell.label}`);
      const res = await upload(ownerAgent, post.id, cell.filename, Buffer.from('본문', 'utf8'));
      expect(res.status, `${cell.label}(${cell.filename})`).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      const details = res.body.error.details as { path: string }[];
      expect(details.some((d) => d.path === 'filename'), `${cell.label}의 details.path`).toBe(true);
      expect(await attachmentRows(post.id)).toHaveLength(0);
    }

    // 이름이 없는 요청은 400이어야 한다(쿼리 `filename`이 없는 경우).
    const post = await createPost(ownerAgent, free.id, '이름 없음');
    const noName = await ownerAgent
      .post(`/api/posts/${post.id}/attachments`)
      .set('Content-Type', 'application/octet-stream')
      .set('Origin', origin())
      .send(Buffer.from('본문', 'utf8'));
    expect(noName.status).toBe(400);
    expect((noName.body.error.details as { path: string }[]).some((d) => d.path === 'filename')).toBe(true);
  });

  it('FR-ATT-04 이름 255자는 통과한다(FR-ATT-04의 끝 값)', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '이름 끝 값');
    const name = `${'가'.repeat(251)}.pdf`;
    expect(name.length).toBe(255);
    const created = await uploadOk(ownerAgent, post.id, name, Buffer.from('본문', 'utf8'));
    expect(created.filename).toBe(name);
  });

  it('FR-ATT-04 요구사항 FR-ATT-04의 허용 목록(문서·이미지·압축)을 그대로 받는다', async () => {
    // 요구사항의 목록: 문서 12 + 이미지 5 + 압축 2 = 19개. 글당 개수 한도(3)에 걸리지 않게 글도 새로 만든다.
    expect(ATTACHMENT_EXTENSIONS).toHaveLength(19);
    for (const extension of ATTACHMENT_EXTENSIONS) {
      const free = await freeCategory();
      const post = await createPost(ownerAgent, free.id, `허용 목록 ${extension}`);
      const res = await upload(ownerAgent, post.id, `파일.${extension}`, Buffer.from('본문', 'utf8'));
      expect(res.status, `.${extension}: ${JSON.stringify(res.body)}`).toBe(201);
      expect((res.body as Attachment).filename).toBe(`파일.${extension}`);
    }
  });
});

describe('FR-ATT-05·FR-ATT-06 내려받기', () => {
  it('FR-ATT-05 비회원이 내려받은 바이트가 올린 것과 같고 Content-Disposition에 UTF-8으로 인코딩한 한글 이름이 있다', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '한글 이름 내려받기');
    const filename = '2026년 사업 계획서(최종).PDF';
    const data = Buffer.from('한글 내용과 같은 바이트', 'utf8');
    const created = await uploadOk(ownerAgent, post.id, filename, data);

    const res = await download(null, post.id, created.id);
    expect(res.status).toBe(200);
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect((res.body as Buffer).equals(data)).toBe(true);

    const header = String(res.headers['content-disposition']);
    expect(header.startsWith('attachment'), header).toBe(true);
    expect(header).toContain("filename*=UTF-8''");
    const extended = header.slice(header.indexOf("filename*=UTF-8''") + "filename*=UTF-8''".length).split(';')[0];
    expect(decodeURIComponent(extended)).toBe(filename);
  });

  it('FR-ATT-06 png도 application/octet-stream + nosniff + attachment로 시작하는 Content-Disposition', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '이미지도 내려받기');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const created = await uploadOk(ownerAgent, post.id, '사진.png', png);

    const res = await download(otherAgent, post.id, created.id);
    expect(res.status).toBe(200);
    expect((res.body as Buffer).equals(png)).toBe(true);
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(String(res.headers['content-disposition']).startsWith('attachment')).toBe(true);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('FR-ATT-05·FR-ATT-07 없는 글·없는 첨부는 내려받기 404', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '내려받기 404');
    const created = await uploadOk(ownerAgent, post.id, '정상.pdf');

    const otherPost = await createPost(otherAgent, free.id, '남의 글 404');
    const cross = await download(null, post.id, (await uploadOk(otherAgent, otherPost.id, '다른-글.pdf')).id);
    expect(cross.status).toBe(404);

    const missingPost = await download(null, post.id + 1000, created.id);
    expect(missingPost.status).toBe(404);
  });
});

describe('FR-ATT-07 삭제한 글의 첨부', () => {
  it('FR-ATT-07 글을 삭제하면 내려받기·올리기·첨부 삭제가 404이고 첨부 행은 DB에 남는다', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, '삭제된 글의 첨부');
    const created = await uploadOk(ownerAgent, post.id, '남아하는-첨부.pdf');

    const removed = await ownerAgent.delete(`/api/posts/${post.id}`).set('Origin', origin());
    expect(removed.status).toBe(204);

    const got = await download(null, post.id, created.id);
    expect(got.status).toBe(404);
    expect((await upload(ownerAgent, post.id, '이후-첨부.pdf', payload())).status).toBe(404);
    expect((await deleteAttachment(ownerAgent, post.id, created.id)).status).toBe(404);
    expect((await detail(post.id)).status).toBe(404);

    // 첨부 기록은 글 기록과 함께 남는다(FR-ATT-07).
    const rows = await attachmentRows(post.id);
    expect(rows.map((row) => row.filename)).toEqual(['남아하는-첨부.pdf']);
    const posts = await ctx.pool.query('select deleted_at from posts where id = $1::bigint', [post.id]);
    expect((posts.rows[0] as { deleted_at: Date | null }).deleted_at).not.toBeNull();
  });

  it('FR-ATT-07 올리기와 글 삭제를 동시에 20번 보내도 500이 없다(20번 반복)', async () => {
    const free = await freeCategory();

    for (let round = 1; round <= 20; round += 1) {
      const post = await createPost(ownerAgent, free.id, `동시 삭제 라운드 ${round}`);
      const [added, removed] = await Promise.all([
        upload(ownerAgent, post.id, `동시-첨부-${round}.pdf`, payload()),
        ownerAgent.delete(`/api/posts/${post.id}`).set('Origin', origin()),
      ]);

      // 잠금을 기다린 순서에 따라 (201, 204) 또는 (404, 204)가 된다. 500은 없다.
      expect([201, 404], `라운드 ${round}의 올리기 ${added.status} ${added.text}`).toContain(added.status);
      expect(removed.status, `라운드 ${round}의 삭제 ${removed.status}`).toBe(204);

      const rows = await attachmentRows(post.id);
      expect(rows.length, `라운드 ${round}의 첨부 행 수`).toBe(added.status === 201 ? 1 : 0);
      if (added.status === 201) {
        // 행이 남아 있어도 글이 삭제됐으므로 내려받을 수 없다(FR-ATT-07).
        expect((await download(null, post.id, (added.body as Attachment).id)).status).toBe(404);
      }
    }
  }, 60_000);
});

describe('정책·CSRF·목록', () => {
  it('NFR-SEC-03 Origin 없는 올리기는 403이고 같은 요청에 Origin이 있으면 201', async () => {
    const free = await freeCategory();
    const post = await createPost(ownerAgent, free.id, 'Origin 검사');

    const noOrigin = await upload(ownerAgent, post.id, 'origin-없음.pdf', payload(), { origin: null });
    expect(noOrigin.status).toBe(403);
    expect(noOrigin.body.error.code).toBe('FORBIDDEN');
    expect(await attachmentRows(post.id)).toHaveLength(0);

    const otherOrigin = await upload(ownerAgent, post.id, 'origin-다름.pdf', payload(), {
      origin: 'http://evil.example.com',
    });
    expect(otherOrigin.status).toBe(403);

    const withOrigin = await upload(ownerAgent, post.id, 'origin-같음.pdf', payload());
    expect(withOrigin.status, JSON.stringify(withOrigin.body)).toBe(201);

    // 내려받기는 변경 요청이 아니라 Origin 없이도 200이다(03-api §9 5번).
    const got = await download(null, post.id, (withOrigin.body as Attachment).id);
    expect(got.status).toBe(200);
  });

  it('GET /api/attachments/policy는 누구나 보는 한도·확장자 값이다', async () => {
    const res = await request(ctx.app).get('/api/attachments/policy');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      maxBytes: TEST_ATTACHMENT_MAX_BYTES,
      maxCount: TEST_ATTACHMENT_MAX_COUNT,
      extensions: [...ATTACHMENT_EXTENSIONS],
    });
    expect(res.body.extensions).toContain('hwp');
    expect(res.body.extensions).toContain('7z');
  });

  it('FR-ATT-01 목록·검색 응답에는 attachments가 없다(상세에만 있다)', async () => {
    const free = await freeCategory();
    const title = uniqueName('목록에는 없는 첨부');
    const post = await createPost(ownerAgent, free.id, title);
    await uploadOk(ownerAgent, post.id, '목록-숨김.pdf');

    const listed = await request(ctx.app).get('/api/posts').query({ q: title });
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).not.toHaveProperty('attachments');

    const body = (await detail(post.id)).body;
    expect(body.attachments.map((a) => a.filename)).toEqual(['목록-숨김.pdf']);
  });
});

/**
 * `for update of p`를 기다리는 연결 수를 센다(`posts.test.ts`의 같은 방법).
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

/** `updated_at`을 SQL 원본으로 확인한다(FR-ATT-01의 "수정일 그대로"). */
async function postRow(id: number): Promise<{ updated_at: Date; deleted_at: Date | null } | null> {
  const found = await ctx.pool.query('select updated_at, deleted_at from posts where id = $1::bigint', [id]);
  const row = found.rows[0] as { updated_at: Date; deleted_at: Date | null } | undefined;
  return row ?? null;
}
