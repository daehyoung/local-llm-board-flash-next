import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { withTx } from '../db/tx';
import { AppError, isUniqueViolation } from '../lib/errors';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../lib/search';
import { requireAdmin } from '../middleware/auth';
import {
  childIds,
  countChildren,
  countPosts,
  createCategory,
  deleteCategory,
  findCategory,
  movePosts,
  reorderSiblings,
  updateCategory,
} from '../repositories/categories';
import { listAttachments } from '../repositories/attachments';
import { findPostForUpdate, recategorizePost } from '../repositories/posts';
import { deleteSessionsOfUser } from '../repositories/sessions';
import {
  findUserById,
  listUsers,
  lockActiveAdmins,
  updateUser,
} from '../repositories/users';
import { toPostDetail } from './posts';

/**
 * 관리자 API(03-api §4·§7). 모든 경로는 `requireAdmin`(비회원 401, 회원 403)을 거친다.
 * 이 파일은 여러 작업이 같이 키우는 라우터다: I-1.4 카테고리를 만들고,
 * 게시글 재분류(03-api §5)와 사용자 관리(§7)는 각 작업에서 같은 모양으로 아래에 붙인다.
 */

/** URL의 `:id`. 숫자만 받고 그 밖은 400으로 묶는다. */
const idParamSchema = z.coerce.number().int().positive('id가 올바르지 않습니다.');
const idBodySchema = z.number().int().positive('id가 올바르지 않습니다.');
const parentIdSchema = idBodySchema.nullable();
const nameSchema = z
  .string()
  .trim()
  .min(1, '카테고리 이름은 1~30자여야 합니다.')
  .max(30, '카테고리 이름은 1~30자여야 합니다.');
const writeRoleSchema = z.enum(['user', 'admin'], {
  message: '쓰기 권한은 회원 또는 관리자 중 하나여야 합니다.',
});

const createCategorySchema = z.object({
  name: nameSchema,
  parentId: parentIdSchema.optional(),
  writeRole: writeRoleSchema.optional(),
});

const updateCategorySchema = z
  .object({
    name: nameSchema.optional(),
    writeRole: writeRoleSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.writeRole !== undefined, {
    message: '바꿀 값을 입력하세요.',
  });

const orderSchema = z.object({
  parentId: parentIdSchema,
  orderedIds: z.array(idBodySchema).min(1, '순서를 정할 카테고리를 입력하세요.').max(200, '한 상위에는 200개까지 넣을 수 있습니다.'),
});

const movePostsSchema = z.object({
  targetCategoryId: idBodySchema,
});

/** FR-ADM-01의 회원 목록 쿼리. 페이지 기준(03-api §1)은 글 목록과 같은 상수를 쓴다. */
const userQuerySchema = z.object({
  q: z.string().trim().max(100, '검색어는 100자 이하여야 합니다.').optional(),
  page: z.coerce.number().int().min(1, '페이지가 올바르지 않습니다.').default(1),
  size: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE, `페이지 크기는 1~${MAX_PAGE_SIZE}여야 합니다.`)
    .default(DEFAULT_PAGE_SIZE),
});

const roleSchema = z.enum(['user', 'admin'], { message: '역할은 회원 또는 관리자 중 하나여야 합니다.' });
const userStatusSchema = z.enum(['active', 'disabled'], { message: '계정 상태가 올바르지 않습니다.' });

const updateUserSchema = z
  .object({
    role: roleSchema.optional(),
    status: userStatusSchema.optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: '바꿀 값을 입력하세요.',
  });

/** FR-PERM-04: 글의 카테고리만 바꾼다(03-api §5). 없는 글·없는 카테고리는 404. */
const recategorizeSchema = z.object({
  categoryId: idBodySchema,
});

function notFoundCategory(): AppError {
  return new AppError(404, 'NOT_FOUND', '카테고리를 찾을 수 없습니다.');
}

function notFoundUser(): AppError {
  return new AppError(404, 'NOT_FOUND', '회원을 찾을 수 없습니다.');
}

function nameConflict(): AppError {
  return new AppError(409, 'CONFLICT', '같은 상위 안에 같은 이름의 카테고리가 이미 있습니다.');
}

function parseIdParam(value: string): number {
  return idParamSchema.parse(value);
}

export function adminRouter(pool: Pool): Router {
  const router = Router();

  router.use(requireAdmin);

  // ---- 카테고리(03-api §4, FR-CAT-02~06) ----

  /** FR-CAT-02: 이름·상위·쓰기 권한을 정해 만든다. 하위의 하위는 400, 같은 상위의 이름 중복은 409. */
  router.post('/categories', async (req, res) => {
    const input = createCategorySchema.parse(req.body);
    const parentId = input.parentId ?? null;
    await requireCreatableParent(pool, parentId);

    try {
      const created = await createCategory(pool, {
        name: input.name,
        parentId,
        writeRole: input.writeRole ?? 'user',
      });
      res.status(201).json(created);
    } catch (err) {
      if (isUniqueViolation(err)) throw nameConflict();
      throw err;
    }
  });

  // `/:id` 앞에 두지 않아도 되는 경로이지만, 나중에 `PUT /categories/:id` 같은 게 늘면 헷갈린다. 항상 앞에 둔다.
  /** FR-CAT-04: 같은 상위의 자식 id를 빠짐없이 한 번씩 받아 순서를 다시 정한다. 집합이 다르면 400. */
  router.put('/categories/order', async (req, res) => {
    const input = orderSchema.parse(req.body);
    if (input.parentId !== null && (await findCategory(pool, input.parentId)) === null) {
      throw notFoundCategory();
    }

    const siblings = await childIds(pool, input.parentId);
    if (!isSameIdSet(siblings, input.orderedIds)) {
      throw new AppError(400, 'VALIDATION_ERROR', '같은 상위 카테고리의 목록과 같지 않습니다.');
    }

    // 여러 형제를 한 트랜잭션으로(02-data-model §5).
    await withTx(pool, async (client) => {
      await reorderSiblings(client, input.parentId, input.orderedIds);
    });
    res.status(204).end();
  });

  /** FR-CAT-03: 이름·쓰기 권한을 바꾼다. 이름 중복 규칙은 FR-CAT-02와 같다. */
  router.patch('/categories/:id', async (req, res) => {
    const id = parseIdParam(req.params.id as string);
    const input = updateCategorySchema.parse(req.body);

    if ((await findCategory(pool, id)) === null) throw notFoundCategory();

    try {
      const updated = await updateCategory(pool, id, input);
      if (updated === null) throw notFoundCategory();
      res.status(200).json(updated);
    } catch (err) {
      if (isUniqueViolation(err)) throw nameConflict();
      throw err;
    }
  });

  /** FR-CAT-05: 하위 카테고리나 글(삭제한 글 포함)이 있으면 409와 이유. */
  router.delete('/categories/:id', async (req, res) => {
    const id = parseIdParam(req.params.id as string);
    if ((await findCategory(pool, id)) === null) throw notFoundCategory();

    if ((await countChildren(pool, id)) > 0 || (await countPosts(pool, id)) > 0) {
      throw new AppError(409, 'CONFLICT', '하위 카테고리나 글이 있어 삭제할 수 없습니다.');
    }

    await deleteCategory(pool, id);
    res.status(204).end();
  });

  /** FR-CAT-06: 한 카테고리의 글(삭제한 글 포함)을 다른 카테고리로 한꺼번에 옮기고 그 수를 알려준다. */
  router.post('/categories/:id/move-posts', async (req, res) => {
    const fromId = parseIdParam(req.params.id as string);
    const { targetCategoryId } = movePostsSchema.parse(req.body);

    if (targetCategoryId === fromId) {
      throw new AppError(400, 'VALIDATION_ERROR', '자신의 카테고리로는 옮길 수 없습니다.');
    }
    if ((await findCategory(pool, fromId)) === null) throw notFoundCategory();
    if ((await findCategory(pool, targetCategoryId)) === null) throw notFoundCategory();

    const moved = await withTx(pool, (client) => movePosts(client, fromId, targetCategoryId));
    res.status(200).json({ moved });
  });

  // ---- 게시글(03-api §5, FR-PERM-04) ----

  /**
   * FR-PERM-04: 관리자는 모든 글의 카테고리를 바꾼다(자기 글·남의 글 모두).
   * `category_id`만 바꾸므로 제목·본문·소유자·수정일은 그대로다(02-data-model §4).
   */
  router.patch('/posts/:id/category', async (req, res) => {
    const id = parseIdParam(req.params.id as string);
    const { categoryId } = recategorizeSchema.parse(req.body);

    // 글 변경 세 가지 중 재분류(03-api §5의 2026-10-25 정정): 글 행을 잠근 뒤 판정·저장한다.
    // 같은 글을 대상으로 한 삭제와 순서가 정해져, 이미 지워진 글이 바뀌는 일이 없다(FR-POST-06·FR-PERM-04).
    const updated = await withTx(pool, async (client) => {
      const post = await findPostForUpdate(client, id);
      if (post === null) throw new AppError(404, 'NOT_FOUND', '글을 찾을 수 없습니다.');
      if ((await findCategory(client, categoryId)) === null) throw notFoundCategory();

      const changed = await recategorizePost(client, id, categoryId);
      if (changed === null) throw new AppError(404, 'NOT_FOUND', '글을 찾을 수 없습니다.');
      return changed;
    });
    // 재분류는 첨부를 건드리지 않는다(02-data-model §4). 응답 모양(`PostDetail`)을 위해 현재 첨부는 같이 읽어 준다.
    const attachments = await listAttachments(pool, updated.id);
    res.status(200).json(toPostDetail(updated, req.actor, attachments));
  });

  // ---- 사용자(03-api §7, FR-ADM-01~04) ----

  /** FR-ADM-01: 이메일·표시 이름 부분 일치로 회원 목록을 본다. 역할·상태·가입일을 같이 준다. */
  router.get('/users', async (req, res) => {
    const query = userQuerySchema.parse(req.query);
    const { items, total } = await listUsers(pool, query);
    res.status(200).json({ items, page: query.page, size: query.size, total });
  });

  /**
   * FR-ADM-02·FR-ADM-03·FR-ADM-04: 역할과 계정 상태를 바꾼다.
   * 활성 관리자 수 판정은 `lockActiveAdmins`로 활성 관리자 행을 `FOR UPDATE`로 잠근 뒤 한다(03-api §7).
   * 잠그지 않으면 두 관리자가 동시에 서로를 강등해 활성 관리자가 0명이 된다. 잠그면 뒤 요청은 기다린 뒤 409.
   */
  router.patch('/users/:id', async (req, res) => {
    const id = parseIdParam(req.params.id as string);
    const input = updateUserSchema.parse(req.body);
    const actor = req.actor;
    if (actor === null) throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');

    const changed = await withTx(pool, async (client) => {
      const activeAdmins = await lockActiveAdmins(client);
      const target = await findUserById(client, id);
      if (target === null) throw notFoundUser();

      const nextRole = input.role ?? target.role;
      const nextStatus = input.status ?? target.status;

      // FR-ADM-04: 관리자는 자기 계정을 비활성화할 수 없다(활성 관리자가 남아도 안 된다).
      if (id === actor.id && nextStatus === 'disabled') {
        throw new AppError(409, 'CONFLICT', '자기 계정은 비활성화할 수 없습니다.');
      }
      // FR-ADM-04: 바꾼 결과 활성 관리자가 0명이 되는 변경(마지막 관리자의 강등·비활성화)은 409.
      const wasActiveAdmin = target.role === 'admin' && target.status === 'active';
      const becomesActiveAdmin = nextRole === 'admin' && nextStatus === 'active';
      if (activeAdmins - (wasActiveAdmin ? 1 : 0) + (becomesActiveAdmin ? 1 : 0) < 1) {
        throw new AppError(409, 'CONFLICT', '활성 관리자가 한 명도 남지 않습니다.');
      }

      const updated = await updateUser(client, id, input);
      if (updated === null) throw notFoundUser();
      // FR-ADM-03: 비활성화하면 같은 트랜잭션에서 그 회원의 로그인 상태를 모두 지운다.
      if (input.status === 'disabled') await deleteSessionsOfUser(client, id);
      return updated;
    });

    res.status(200).json(changed);
  });

  return router;
}

/** FR-CAT-02: 상위 카테고리가 없거나(400) 상위가 이미 하위이면(하위의 하위) 400. */
async function requireCreatableParent(pool: Pool, parentId: number | null): Promise<void> {
  if (parentId === null) return;
  const parent = await findCategory(pool, parentId);
  if (parent === null) {
    throw new AppError(400, 'VALIDATION_ERROR', '상위 카테고리를 찾을 수 없습니다.');
  }
  if (parent.parentId !== null) {
    throw new AppError(400, 'VALIDATION_ERROR', '카테고리는 두 단계까지 만들 수 없습니다.');
  }
}

/** FR-CAT-04의 집합 검사: 같은 개수, 겹치는 id 없음, 같은 id들. */
function isSameIdSet(expected: number[], given: number[]): boolean {
  if (expected.length !== given.length) return false;
  const unique = new Set(given);
  if (unique.size !== given.length) return false;
  return expected.every((id) => unique.has(id));
}
