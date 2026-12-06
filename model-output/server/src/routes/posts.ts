import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { withTx } from '../db/tx';
import { AppError } from '../lib/errors';
import { canDeletePost, canEditPost, canWriteCategory, postPermissions, type PostPermissions } from '../lib/permissions';
import { MAX_PAGE_SIZE, parseKstDate } from '../lib/search';
import { requireAuth, type Actor } from '../middleware/auth';
import { listAttachments, type Attachment } from '../repositories/attachments';
import { findCategory } from '../repositories/categories';
import {
  createPost,
  findPost,
  findPostForUpdate,
  searchPosts,
  softDeletePost,
  updatePost,
  type Post,
} from '../repositories/posts';

/**
 * 게시글(03-api §5). `GET /api/posts/:id`는 누구나, 쓰기는 회원(FR-PERM-03~05).
 * 목록·검색 `GET /api/posts`는 05-plan §I-1.6에서 이 라우터에 붙인다(03-api §6).
 * 권한 판정은 `lib/permissions.ts`의 순수 함수만 쓰고, 그 결과와 다른 기준으로 응답을 만들지 않는다(FR-PERM-06).
 */

/** URL의 `:id`. 숫자만 받고 그 밖은 400으로 묶는다(카테고리 라우트와 같은 기준). */
const idParamSchema = z.coerce.number().int().positive('id가 올바르지 않습니다.');
const categoryIdSchema = z.number().int().positive('id가 올바르지 않습니다.');

/** FR-POST-07: 앞뒤 공백을 버린 값으로 길이를 재므로 공백만 있는 값은 빈 값이 된다. */
const titleSchema = z
  .string()
  .trim()
  .min(1, '제목은 1~200자여야 합니다.')
  .max(200, '제목은 1~200자여야 합니다.');
const bodySchema = z
  .string()
  .trim()
  .min(1, '본문은 1~100,000자여야 합니다.')
  .max(100_000, '본문은 1~100,000자여야 합니다.');

const createPostSchema = z.object({
  categoryId: categoryIdSchema,
  title: titleSchema,
  bodyMd: bodySchema,
});

const updatePostSchema = z
  .object({
    categoryId: categoryIdSchema.optional(),
    title: titleSchema.optional(),
    bodyMd: bodySchema.optional(),
  })
  .refine((value) => value.categoryId !== undefined || value.title !== undefined || value.bodyMd !== undefined, {
    message: '바꿀 값을 입력하세요.',
  });

/** FR-SRCH-04: 기간은 `YYYY-MM-DD`(KST 날짜)만 받고 2월 30일 같은 실재하지 않는 날짜는 400으로 보낸다. */
const kstDateSchema = z
  .string()
  .refine((value) => parseKstDate(value) !== null, { message: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });

/**
 * 목록·검색 쿼리(03-api §6의 파라미터 표). 값이 없으면 기본값(`field=all`, `sort=latest`, `page=1`, `size=20`)을 쓰고,
 * 응답에도 그 값을 그대로 돌려준다(§1의 페이지 응답).
 */
const searchQuerySchema = z.object({
  q: z.string().max(100, '검색어는 100자 이하여야 합니다.').optional(),
  field: z.enum(['all', 'title', 'author'], { message: '검색 범위가 올바르지 않습니다.' }).default('all'),
  // 목록 쿼리는 문자열로 오므로 `categoryId`는 coerce로 읽는다(본문 요청의 `categoryIdSchema`는 숫자 값 그대로).
  categoryId: z.coerce.number().int().positive('카테고리가 올바르지 않습니다.').optional(),
  from: kstDateSchema.optional(),
  to: kstDateSchema.optional(),
  sort: z.enum(['latest', 'relevance'], { message: '정렬 기준이 올바르지 않습니다.' }).default('latest'),
  page: z.coerce.number().int().min(1, '페이지가 올바르지 않습니다.').default(1),
  size: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE, `페이지 크기는 1~${MAX_PAGE_SIZE}여야 합니다.`).default(20),
});

/**
 * 03-api §2의 `PostDetail`. `excerpt`는 목록 전용 값이고, `category.writeRole`은 응답에 넣지 않는다.
 * `attachments`는 그 글의 첨부(id 순, 03-api §9 6번). **목록·검색 응답(`PostSummary`)에는 넣지 않는다.**
 */
export type PostDetail = {
  id: number;
  title: string;
  bodyMd: string;
  category: { id: number; name: string };
  author: { id: number; displayName: string };
  createdAt: string;
  updatedAt: string;
  permissions: PostPermissions;
  attachments: Attachment[];
};

/**
 * 저장소의 글 + 요청 실체 + 그 글의 첨부 → 응답 객체. 상세(`GET /api/posts/:id`)·작성·수정·재분류가 같은 모양을 준다.
 * 재분류 라우트(`routes/admin.ts`)도 같은 객체를 주므로 여기서 만든다.
 * 첨부는 호출자가 읽어온다(저장소는 글과 첨부를 같이 조인하지 않는다 — 목록 쿼리가 파일 바이트를 읽지 않게).
 */
export function toPostDetail(post: Post, actor: Actor, attachments: Attachment[]): PostDetail {
  return {
    id: post.id,
    title: post.title,
    bodyMd: post.bodyMd,
    category: { id: post.category.id, name: post.category.name },
    author: post.author,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    permissions: postPermissions(actor, { authorId: post.author.id, category: post.category }),
    attachments,
  };
}

function notFoundPost(): AppError {
  return new AppError(404, 'NOT_FOUND', '글을 찾을 수 없습니다.');
}

function notFoundCategory(): AppError {
  return new AppError(404, 'NOT_FOUND', '카테고리를 찾을 수 없습니다.');
}

function forbidden(): AppError {
  return new AppError(403, 'FORBIDDEN', '권한이 없습니다.');
}

/** `requireAuth`를 통과한 요청의 실체. 타입을 떼기 위한 검사이고, 실패하면 인증 문제로 답한다. */
function actorOf(req: { actor: Actor }): NonNullable<Actor> {
  if (req.actor === null) throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
  return req.actor;
}

function parseIdParam(value: string): number {
  return idParamSchema.parse(value);
}

export function postsRouter(pool: Pool): Router {
  const router = Router();

  /**
   * 목록·검색(FR-SRCH-01~06, FR-POST-01). 누구나 볼 수 있고(FR-PERM-01의 `글 목록·검색` 행),
   * 쿼리가 03-api §6의 범위를 벗어나면 400 VALIDATION_ERROR(§5의 실패 열)가 된다.
   */
  router.get('/', async (req, res) => {
    const params = searchQuerySchema.parse(req.query);
    const { items, total } = await searchPosts(pool, params);
    res.status(200).json({ items, page: params.page, size: params.size, total });
  });

  /**
   * FR-PERM-01 표의 보기 행: 비회원·회원·관리자 모두 본다. 삭제된 글은 404(FR-POST-06).
   * 상세는 첨부를 같이 준다(03-api §9 6번, FR-ATT-05의 이름·크기). 삭제된 글의 첨부는 여기까지 오지 않는다(FR-ATT-07).
   */
  router.get('/:id', async (req, res) => {
    const id = parseIdParam(req.params.id as string);
    const post = await findPost(pool, id);
    if (post === null) throw notFoundPost();
    const attachments = await listAttachments(pool, id);
    res.status(200).json(toPostDetail(post, req.actor, attachments));
  });

  /** FR-PERM-03·FR-PERM-05: 회원만, 쓰기 권한이 있는 카테고리에만 쓴다. 없는 카테고리는 404. */
  router.post('/', requireAuth, async (req, res) => {
    const actor = actorOf(req);
    const input = createPostSchema.parse(req.body);

    const category = await findCategory(pool, input.categoryId);
    if (category === null) throw notFoundCategory();
    if (!canWriteCategory(actor, { writeRole: category.writeRole })) throw forbidden();

    const created = await createPost(pool, {
      categoryId: category.id,
      authorId: actor.id,
      title: input.title,
      bodyMd: input.bodyMd,
    });
    // 방금 만든 글의 첨부는 있을 수 없다(첨부는 글 id로 따로 올린다, 03-api §9). 그래서 읽지 않는다.
    res.status(201).json(toPostDetail(created, actor, []));
  });

  /**
   * FR-PERM-02·FR-PERM-05·FR-POST-05: 소유자만, 그마저도 **수정 후 카테고리**의 쓰기 권한이 있어야 한다.
   * 강등된 전 관리자는 자기 글이라도 관리자 쓰기 카테고리에 두는 한 수정할 수 없다(요구사항 §4 마지막 줄).
   */
  router.patch('/:id', requireAuth, async (req, res) => {
    const actor = actorOf(req);
    const id = parseIdParam(req.params.id as string);
    const input = updatePostSchema.parse(req.body);

    // 03-api §5의 2026-10-25 정정: 글 행을 잠근 뒤 판정·저장을 한 트랜잭션으로 한다.
    const updated = await withTx(pool, async (client) => {
      const post = await findPostForUpdate(client, id);
      if (post === null) throw notFoundPost();
      if (!canEditPost(actor, { authorId: post.author.id })) throw forbidden();

      // 카테고리를 바꾸는 요청은 새 카테고리가 있어야 한다(03-api §5의 실패 열: 404).
      const movedTo = input.categoryId === undefined ? null : await findCategory(client, input.categoryId);
      if (input.categoryId !== undefined && movedTo === null) throw notFoundCategory();
      const writeRole = movedTo?.writeRole ?? post.category.writeRole;
      if (!canWriteCategory(actor, { writeRole })) throw forbidden();

      const changed = await updatePost(client, id, input);
      if (changed === null) throw notFoundPost();
      return changed;
    });
    const attachments = await listAttachments(pool, updated.id);
    res.status(200).json(toPostDetail(updated, actor, attachments));
  });

  /** FR-PERM-03·FR-POST-06: 소유자 또는 관리자. 삭제된 행은 남고(FR-POST-06) 그 뒤 상세는 404. */
  router.delete('/:id', requireAuth, async (req, res) => {
    const actor = actorOf(req);
    const id = parseIdParam(req.params.id as string);

    // 삭제도 같은 순서(잠금 → 판정 → 저장). 두 번 째 삭제는 잠금을 기다린 뒤 삭제된 글이라 404다(FR-POST-06).
    const deleted = await withTx(pool, async (client) => {
      const post = await findPostForUpdate(client, id);
      if (post === null) throw notFoundPost();
      if (!canDeletePost(actor, { authorId: post.author.id })) throw forbidden();
      return await softDeletePost(client, id);
    });

    if (!deleted) throw notFoundPost();
    res.status(204).end();
  });

  return router;
}
