import type { PoolClient } from 'pg';

import type { Queryable } from '../db/tx';

/**
 * attachments 저장소(02-data-model §5·§3.1). 반환값은 camelCase, id는 Number, 시간은 ISO 문자열.
 * `data`(bytea)는 내려받기(`findAttachmentData`)에서만 읽는다(02-data-model §4): 목록 쿼리가 파일 바이트를
 * 끌어오면 목록 한 번에 첨부 크기의 합만큼의 트래픽이 생긴다.
 */

/** 03-api §2의 `Attachment`. */
export type Attachment = {
  id: number;
  filename: string;
  sizeBytes: number;
  createdAt: string;
};

/** 내려받기가 쓰는 값. `data`는 원본 바이트 그대로(Buffer)다(FR-ATT-05: 내용·이름이 올린 것과 같다). */
export type AttachmentData = { filename: string; sizeBytes: number; data: Buffer };

type AttachmentRow = {
  id: string;
  filename: string;
  size_bytes: number;
  created_at: Date | string;
};

/** 목록·생성이 같이 골라 읽는 열. `data`는 없다(02-data-model §4). */
const ATTACHMENT_COLUMNS = 'id, filename, size_bytes, created_at';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: Number(row.id),
    filename: row.filename,
    sizeBytes: Number(row.size_bytes),
    createdAt: toIso(row.created_at),
  };
}

/** 글의 첨부 목록. `id` 순서, `data`는 읽지 않는다(03-api §9 6번). */
export async function listAttachments(db: Queryable, postId: number): Promise<Attachment[]> {
  const found = await db.query(
    `select ${ATTACHMENT_COLUMNS}
       from attachments
      where post_id = $1::bigint
      order by id`,
    [postId],
  );
  return (found.rows as AttachmentRow[]).map(mapAttachment);
}

/** 한도 판정이 쓰는 개수(03-api §9 3번 ④). `withTx` 안에서만 부른다(글 행을 잠근 뒤 센다). */
export async function countAttachments(client: PoolClient, postId: number): Promise<number> {
  const counted = await client.query('select count(*)::int as n from attachments where post_id = $1::bigint', [
    postId,
  ]);
  return Number((counted.rows[0] as { n: number }).n);
}

/**
 * 첨부를 넣는다. `size_bytes`는 받은 바이트 길이에서 그대로 정한다(03-api §9 3번: 이름과 달리 크기는 위조할 수 없다).
 * `data`는 `bytea` 열에 그대로 넣는다(DB에 둔다 — 02-data-model §3.1).
 */
export async function createAttachment(
  client: PoolClient,
  input: { postId: number; filename: string; data: Buffer },
): Promise<Attachment> {
  const inserted = await client.query(
    `insert into attachments (post_id, filename, size_bytes, data)
     values ($1::bigint, $2, $3, $4)
     returning ${ATTACHMENT_COLUMNS}`,
    [input.postId, input.filename, input.data.length, input.data],
  );
  const row = inserted.rows[0] as AttachmentRow | undefined;
  if (!row) throw new Error('첨부를 넣은 뒤 읽어오지 못했습니다.');
  return mapAttachment(row);
}

/**
 * 내려받기용 값. **그 글의 첨부만** 찾는다(`post_id` 조건): 다른 글의 첨부 id로 요청해도 0행이라
 * 라우트는 404가 된다(03-api §9 4번). 없거나 삭제된 글은 라우트가 `findPost`로 먼저 걸러낸다(FR-ATT-07).
 */
export async function findAttachmentData(
  db: Queryable,
  postId: number,
  attachmentId: number,
): Promise<AttachmentData | null> {
  const found = await db.query(
    `select filename, size_bytes, data
       from attachments
      where post_id = $1::bigint and id = $2::bigint`,
    [postId, attachmentId],
  );
  const row = found.rows[0] as { filename: string; size_bytes: number; data: Buffer } | undefined;
  if (!row) return null;
  return { filename: row.filename, sizeBytes: Number(row.size_bytes), data: row.data };
}

/**
 * 첨부를 지운다(FR-ATT-02). 하드 삭제다(`attachments`에는 `deleted_at`가 없다, 02-data-model §3.1). 삭제한 첨부는 목록에서 사라지고 내려받을 수 없다(FR-ATT-02).
 * 지운 첨부가 그 글의 것이 아니면 false(라우트는 404로 답한다).
 */
export async function deleteAttachment(client: PoolClient, postId: number, attachmentId: number): Promise<boolean> {
  const deleted = await client.query(
    `delete from attachments
      where post_id = $1::bigint and id = $2::bigint
      returning id`,
    [postId, attachmentId],
  );
  return (deleted.rowCount ?? 0) > 0;
}
