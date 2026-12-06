import express, { Router, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../config';
import { withTx } from '../db/tx';
import { ATTACHMENT_EXTENSIONS, checkFilename, formatSize } from '../lib/attachments';
import { AppError } from '../lib/errors';
import { postPermissions } from '../lib/permissions';
import { requireAuth, type Actor } from '../middleware/auth';
import {
  countAttachments,
  createAttachment,
  deleteAttachment,
  findAttachmentData,
  type AttachmentData,
} from '../repositories/attachments';
import { findPost, findPostForUpdate } from '../repositories/posts';

/**
 * 첨부 파일 API(03-api §9, 요구사항 FR-ATT-01~07). 두 개의 라우터로 app에 마운트한다:
 * `GET /api/attachments/policy`(설정 값)와 `/api/posts/:id/attachments…`(추가·삭제·내려받기).
 *
 * 파일은 DB에 둔다(02-data-model §3.1). 올리기는 `express.raw`로 받은 바이트(03-api §9 3번 ②)이고,
 * 내려받기는 어떤 형식이든 `attachment` + `application/octet-stream` + `nosniff`로 준다(FR-ATT-06).
 * 추가·삭제의 권한은 글 수정과 같은 규칙(`postPermissions().canEdit`)이고, 내려받기는 글 보기와 같다(01-permissions §3).
 */

/** URL의 `:postId`·`:attachmentId`. 숫자만 받고 그 밖은 400으로 묶는다(글 라우터와 같은 기준). */
const idParamSchema = z.coerce.number().int().positive('id가 올바르지 않습니다.');

function parseIdParam(value: string): number {
  return idParamSchema.parse(value);
}

/** `requireAuth`를 통과한 요청의 실체. 타입을 떼기 위한 검사이고, 실패하면 인증 문제로 답한다. */
function actorOf(req: { actor: Actor }): NonNullable<Actor> {
  if (req.actor === null) throw new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
  return req.actor;
}

function notFoundPost(): AppError {
  return new AppError(404, 'NOT_FOUND', '글을 찾을 수 없습니다.');
}

function notFoundAttachment(): AppError {
  return new AppError(404, 'NOT_FOUND', '첨부 파일을 찾을 수 없습니다.', [
    { path: 'attachmentId', message: '첨부 파일을 찾을 수 없습니다.' },
  ]);
}

function forbidden(): AppError {
  return new AppError(403, 'FORBIDDEN', '권한이 없습니다.');
}

/** 한도를 넘는 본문은 파서가 먼저 끊는다(03-api §9 3번 ②). 항목 이름은 `file`(본문)이다. */
function fileTooLarge(config: Config): AppError {
  const reason = `파일이 너무 큽니다(최대 ${formatSize(config.attachmentMaxBytes)}).`;
  return new AppError(400, 'VALIDATION_ERROR', '파일이 너무 큽니다.', [{ path: 'file', message: reason }]);
}

/** FR-ATT-03: 0바이트는 받지 않는다. `Content-Type`이 달라 본문을 읽지 못한 요청도 같은 400이다(§9 3번 ③). */
function emptyFile(): AppError {
  return new AppError(400, 'VALIDATION_ERROR', '입력이 올바르지 않습니다.', [
    { path: 'file', message: '빈 파일은 올릴 수 없습니다.' },
  ]);
}

/** FR-ATT-04: 이름·확장자 검사의 이유는 `filename` 항목으로 준다. */
function badFilename(reason: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', '입력이 올바르지 않습니다.', [{ path: 'filename', message: reason }]);
}

function tooManyAttachments(config: Config): AppError {
  return new AppError(409, 'CONFLICT', `첨부 파일은 글당 ${config.attachmentMaxCount}개까지입니다.`);
}

/**
 * 올리기 본문만 `express.raw`로 받는다(03-api §9 3번 ②). 다른 라우터는 전역 `express.json`이 읽으므로
 * 이 미들웨어를 라우트 하나에만 붙인다. 크기를 넘으면 파서가 `type === 'entity.too.large'`를 낸다 →
 * 전역 핸들러의 "1MB 제한" 문구 대신 첨부 한도 문구로 바꾼다.
 */
function rawAttachmentBody(config: Config): RequestHandler {
  const parse = express.raw({ type: 'application/octet-stream', limit: config.attachmentMaxBytes });
  return (req, res, next) => {
    parse(req, res, (err: unknown) => {
      if (err === undefined || err === null) {
        next();
        return;
      }
      if ((err as { type?: string }).type === 'entity.too.large') {
        next(fileTooLarge(config));
        return;
      }
      next(err);
    });
  };
}

/** 쿼리 `filename`. 값이 없거나 여럿이면 빈 이름으로 보고 검사한다(→ 400 `filename`). */
function filenameInput(query: Record<string, unknown>): string {
  const sent = query['filename'];
  return typeof sent === 'string' ? sent : '';
}

/**
 * `GET /api/attachments/policy`(03-api §9 7번, 누구나). 화면은 이 값으로 미리 검사하고 안내 문구를 만든다
 * (확장자 목록을 클라이언트에 다시 적지 않는다).
 */
export function attachmentsPolicyRouter(config: Config): Router {
  const router = Router();

  router.get('/policy', (_req, res) => {
    res.status(200).json({
      maxBytes: config.attachmentMaxBytes,
      maxCount: config.attachmentMaxCount,
      extensions: [...ATTACHMENT_EXTENSIONS],
    });
  });

  return router;
}

/**
 * `/api/posts/:postId/attachments` 라우터(03-api §9). `postsRouter`와 같은 `/api/posts` 앞에 얹되
 * 경로 모양(`/:postId/attachments…`)이 겹치지 않으므로 두 라우터가 서로의 요청을 뺏지 않는다.
 */
export function postAttachmentsRouter(pool: Pool, config: Config): Router {
  const router = Router();

  /**
   * FR-ATT-01·FR-PERM-01(`첨부 파일 추가·삭제` 행)·FR-ATT-03·FR-ATT-04.
   * 순서(03-api §9 3번): ① 로그인 ② 본문 읽기 ③ 형식(`id`·`filename`·본문) ④ 트랜잭션(글 행 잠금 → 권한 → 개수 → 저장).
   * 글 행을 잠근 뒤 세므로 같은 글에 동시에 올려도 한도를 넘지 않는다. 글의 `updated_at`은 바꾸지 않는다(FR-ATT-01).
   */
  router.post('/:postId/attachments', requireAuth, rawAttachmentBody(config), async (req, res) => {
    const actor = actorOf(req);
    const postId = parseIdParam(req.params.postId as string);

    const input = filenameInput(req.query);
    const reason = checkFilename(input);
    if (reason !== null) throw badFilename(reason);
    const filename = input.trim();

    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0) throw emptyFile();

    const created = await withTx(pool, async (client) => {
      const post = await findPostForUpdate(client, postId);
      if (post === null) throw notFoundPost();
      // 추가·삭제는 글 수정과 같은 규칙(01-permissions §3): 소유자이면서 그 글 카테고리의 쓰기 권한이 있어야 한다.
      if (!postPermissions(actor, { authorId: post.author.id, category: post.category }).canEdit) throw forbidden();
      if ((await countAttachments(client, postId)) >= config.attachmentMaxCount) throw tooManyAttachments(config);
      return createAttachment(client, { postId, filename, data });
    });

    res.status(201).json(created);
  });

  /**
   * FR-ATT-02·FR-PERM-01. 삭제도 글 행을 잠근 뒤 판정한다. 그 글의 첨부가 아니면 404(다른 글의 첨부 id도 404).
   * 글의 `updated_at`은 바꾸지 않는다(02-data-model §4).
   */
  router.delete('/:postId/attachments/:attachmentId', requireAuth, async (req, res) => {
    const actor = actorOf(req);
    const postId = parseIdParam(req.params.postId as string);
    const attachmentId = parseIdParam(req.params.attachmentId as string);

    const deleted = await withTx(pool, async (client) => {
      const post = await findPostForUpdate(client, postId);
      if (post === null) throw notFoundPost();
      if (!postPermissions(actor, { authorId: post.author.id, category: post.category }).canEdit) throw forbidden();
      return deleteAttachment(client, postId, attachmentId);
    });

    if (!deleted) throw notFoundAttachment();
    res.status(204).end();
  });

  /**
   * FR-ATT-05·FR-ATT-06·FR-PERM-01(`첨부 파일 내려받기` 행)·FR-ATT-07. 누구나(글 보기와 같다).
   * 글이 없거나 삭제됐으면 첨부도 "없음"으로 404(FR-ATT-07). 어떤 형식도 브라우저 안에서 열지 않도록
   * 세 헤더를 항상 같이 보낸다(`res.attachment`가 확장자로 정한 Content-Type를 덮어쓴다).
   */
  router.get('/:postId/attachments/:attachmentId', async (req, res) => {
    const postId = parseIdParam(req.params.postId as string);
    const attachmentId = parseIdParam(req.params.attachmentId as string);

    const post = await findPost(pool, postId);
    if (post === null) throw notFoundPost();
    const found: AttachmentData | null = await findAttachmentData(pool, postId, attachmentId);
    if (found === null) throw notFoundAttachment();

    // Content-Disposition의 `filename*=UTF-8''…`(한글 이름 그대로, FR-ATT-05).
    res.attachment(found.filename);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(found.data);
  });

  return router;
}
