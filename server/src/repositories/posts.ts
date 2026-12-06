import type { PoolClient } from 'pg';

import type { Queryable } from '../db/tx';
import { toPlainText } from '../lib/markdown';
import { buildSearch, makeExcerpt, type SearchParams } from '../lib/search';
import { childIds, type WriteRole } from './categories';

/**
 * posts 저장소(02-data-model §5). 반환값은 camelCase, id는 Number, 시간은 ISO 문자열.
 * 목록·검색(`searchPosts`)은 03-api §6의 `lib/search.ts` 조각을 실행만 한다.
 * 글 한꺼번에 옮기기(`movePosts`)는 카테고리가 시작하는 작업이라 `repositories/categories.ts`에 있다(docs/decisions.md I-1.4).
 */

export type PostCategoryRef = { id: number; name: string; writeRole: WriteRole };
export type PostAuthorRef = { id: number; displayName: string };

/**
 * 저장소가 돌려주는 글. `category.writeRole`은 권한 판정(FR-PERM-05)이 쓰고,
 * 응답에는 넣지 않는다(03-api §2의 `category`는 `{ id, name }`). 그 모양 만들기는 라우트가 한다.
 */
export type Post = {
  id: number;
  title: string;
  bodyMd: string;
  category: PostCategoryRef;
  author: PostAuthorRef;
  createdAt: string;
  updatedAt: string;
};

type PostRow = {
  id: string;
  title: string;
  body_md: string;
  category_id: string;
  category_name: string;
  category_write_role: WriteRole;
  author_id: string;
  author_name: string;
  created_at: Date | string;
  updated_at: Date | string;
};

const POST_COLUMNS = `p.id, p.title, p.body_md,
       p.category_id, c.name as category_name, c.write_role as category_write_role,
       p.author_id, u.display_name as author_name,
       p.created_at, p.updated_at`;

/**
 * posts 행(`alias`)에 카테고리와 작성자를 붙여 읽는다.
 * 방금 넣거나 바꾼 행도 같은 모양으로 읽을 수 있게 CTE의 `returning *`도 여기에 넘긴다.
 */
function selectPost(alias: string): string {
  return `select ${POST_COLUMNS}
            from ${alias} p
            join categories c on c.id = p.category_id
            join users u on u.id = p.author_id`;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapPost(row: PostRow): Post {
  return {
    id: Number(row.id),
    title: row.title,
    bodyMd: row.body_md,
    category: { id: Number(row.category_id), name: row.category_name, writeRole: row.category_write_role },
    author: { id: Number(row.author_id), displayName: row.author_name },
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** 없거나 삭제된 글은 null(02-data-model §4: 목록·검색·상세는 항상 `deleted_at IS NULL`). */
export async function findPost(db: Queryable, id: number): Promise<Post | null> {
  const found = await db.query(
    `${selectPost('posts')}
      where p.id = $1::bigint and p.deleted_at is null`,
    [id],
  );
  const row = found.rows[0] as PostRow | undefined;
  return row ? mapPost(row) : null;
}

/**
 * 글 변경(수정·삭제·재분류) 전에 글 행을 **잠그고** 읽는다(02-data-model §5의 posts 행,
 * 03-api §5의 2026-10-25 정정). 결과는 `findPost`와 같다. 글 행만 `for update of p`로 잠그므로
 * 카테고리와 작성자 행은 잠그지 않는다.
 *
 * 조인까지 한 문장으로 잠그지 **않는다**(문장 두 개). 잠금을 기다린 읽기는 바뀐 행을 다시 검사하는데
 * (EvalPlanQual) 그 검사에는 조인이 다시 섞인다. 다른 트랜잭션이 `category_id`를 바꿔 놓고 커밋하면
 * (관리자 재분류) 조인 열쇠가 달라진 행은 검사에서 떨어져 나가 **0행**이 된다. 실측으로 확인했다:
 * 조인 한 문장은 0행, 같은 상황에서 글 행만 먼저 잠그는 두 문장은 바뀐 값을 읽는다(0행이면 라우트는 404).
 * 그래서 1) 글 행만 잠그고, 2) 같은 트랜잭션에서 `findPost`를 다시 부른다(잠금은 트랜잭션이 끝날 때까지 계속된다).
 *
 * 잠을 기다린 쪽은 READ COMMITTED로 다시 보므로, 앞에서 잠을 놓은 쪽이 글을 지웠으면 null이다(그 요청은 404).
 * `client`만 받는다(잠금 → 판정 → 저장이 한 트랜잭션이어야 한다).
 */
export async function findPostForUpdate(client: PoolClient, id: number): Promise<Post | null> {
  const locked = await client.query(
    `select p.id
       from posts p
      where p.id = $1::bigint and p.deleted_at is null
      for update of p`,
    [id],
  );
  if ((locked.rowCount ?? 0) === 0) return null;
  return findPost(client, id);
}

/**
 * 글을 넣는다. `body_text`는 저장소가 같은 본문에서 만든다(FR-SRCH-03: 라우트가 대신 만들면
 * 라우트를 타지 않는 경로와 기준이 갈라진다 → docs/decisions.md I-1.5).
 */
export async function createPost(
  db: Queryable,
  input: { categoryId: number; authorId: number; title: string; bodyMd: string },
): Promise<Post> {
  const inserted = await db.query(
    `with created as (
       insert into posts (category_id, author_id, title, body_md, body_text)
       values ($1::bigint, $2::bigint, $3, $4, $5)
       returning *
     )
     ${selectPost('created')}`,
    [input.categoryId, input.authorId, input.title, input.bodyMd, toPlainText(input.bodyMd)],
  );
  const row = inserted.rows[0] as PostRow | undefined;
  if (!row) throw new Error('글을 넣은 뒤 읽어오지 못했습니다.');
  return mapPost(row);
}

/**
 * 소유자의 수정(FR-POST-05). 바꿀 값만 반영하고 `updated_at`을 갱신한다(02-data-model §5의 posts 행).
 * 본문이 바뀌면 `body_text`도 함께 바꾼다(03-api §5). 조건에 `deleted_at is null`을 넣는다(02-data-model §5의 2026-10-25 정정):
 * 삭제된 글은 고치지 않고 null을 돌려준다. 라우트는 이 문장 앞에 `findPostForUpdate`로 잠그므로 판정과 저장이 한 트랜잭션이다.
 */
export async function updatePost(
  db: Queryable,
  id: number,
  input: { categoryId?: number; title?: string; bodyMd?: string },
): Promise<Post | null> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.categoryId !== undefined) {
    values.push(input.categoryId);
    sets.push(`category_id = $${values.length}::bigint`);
  }
  if (input.title !== undefined) {
    values.push(input.title);
    sets.push(`title = $${values.length}`);
  }
  if (input.bodyMd !== undefined) {
    values.push(input.bodyMd);
    sets.push(`body_md = $${values.length}`);
    values.push(toPlainText(input.bodyMd));
    sets.push(`body_text = $${values.length}`);
  }
  if (sets.length === 0) return null;

  sets.push('updated_at = now()');
  values.push(id);

  const updated = await db.query(
    `with changed as (
       update posts set ${sets.join(', ')}
        where id = $${values.length}::bigint and deleted_at is null
        returning *
     )
     ${selectPost('changed')}`,
    values,
  );
  const row = updated.rows[0] as PostRow | undefined;
  return row ? mapPost(row) : null;
}

/**
 * 관리자 재분류(FR-PERM-04). `category_id`만 바꾸고 `updated_at`은 그대로 둔다(02-data-model §4).
 * 삭제된 글은 대상에서 제외한다(조건에 `deleted_at is null` — 02-data-model §5의 2026-10-25 정정,
 * 삭제된 글은 어디에서도 보이지 않는다: FR-POST-06).
 */
export async function recategorizePost(db: Queryable, id: number, categoryId: number): Promise<Post | null> {
  const updated = await db.query(
    `with changed as (
       update posts set category_id = $1::bigint
        where id = $2::bigint and deleted_at is null
        returning *
     )
     ${selectPost('changed')}`,
    [categoryId, id],
  );
  const row = updated.rows[0] as PostRow | undefined;
  return row ? mapPost(row) : null;
}

/**
 * 삭제는 소프트 삭제(FR-POST-06). 이미 삭제됐거나 없으면 false.
 * `deleted_at is null`이 조건에 있어야 동시에 두 번 지울 때 한 번만 true가 된다
 * (02-data-model §5의 2026-10-25 정정. 없으면 두 요청이 둘 다 행을 찾아 204가 된다).
 */
export async function softDeletePost(db: Queryable, id: number): Promise<boolean> {
  const deleted = await db.query(
    `update posts set deleted_at = now()
      where id = $1::bigint and deleted_at is null
      returning id`,
    [id],
  );
  return (deleted.rowCount ?? 0) > 0;
}

/** 03-api §2의 `PostSummary`. 목록 응답은 `bodyMd`를 주지 않고 `excerpt`를 준다. */
export type PostSummary = {
  id: number;
  title: string;
  excerpt: string;
  category: { id: number; name: string };
  author: { id: number; displayName: string };
  createdAt: string;
  updatedAt: string;
};

type SummaryRow = {
  id: string;
  title: string;
  body_text: string;
  category_id: string;
  category_name: string;
  author_id: string;
  author_name: string;
  created_at: Date | string;
  updated_at: Date | string;
};

/** 검색·목록이 보는 FROM. `u`는 작성자 표시 이름(`field=author`), `c`는 응답의 카테고리 이름. */
const SEARCH_FROM = `from posts p
       join categories c on c.id = p.category_id
       join users u on u.id = p.author_id`;

const SUMMARY_COLUMNS = `p.id, p.title, p.body_text,
       p.category_id, c.name as category_name,
       p.author_id, u.display_name as author_name,
       p.created_at, p.updated_at`;

/**
 * 목록·검색(03-api §6). SQL 조각은 `lib/search.ts`의 `buildSearch`가 만들고 여기서 실행만 한다.
 * `categoryId`가 있으면 그 카테고리와 바로 아래 하위를 같이 묶는다(FR-POST-01).
 * `total`은 목록과 같은 WHERE로 세고(6번), 발췌는 `body_text`로 만든다(7번).
 */
export async function searchPosts(
  db: Queryable,
  params: SearchParams,
): Promise<{ items: PostSummary[]; total: number }> {
  const children =
    params.categoryId === undefined || params.categoryId === null ? [] : await childIds(db, params.categoryId);
  const sql = buildSearch(params, children);

  const counted = await db.query(`select count(*)::int as n ${SEARCH_FROM} where ${sql.where}`, sql.values);
  const total = Number((counted.rows[0] as { n: number }).n);

  // 목록은 같은 WHERE에 ORDER BY 값과 `limit`/`offset`을 같은 번호 순서로 붙인다(03-api §6 5~6번).
  const listValues = [...sql.values, ...sql.orderValues];
  const limitParam = `$${listValues.length + 1}`;
  const offsetParam = `$${listValues.length + 2}`;
  const listed = await db.query(
    `select ${SUMMARY_COLUMNS} ${SEARCH_FROM}
      where ${sql.where}
      ${sql.orderBy}
      limit ${limitParam} offset ${offsetParam}`,
    [...listValues, sql.size, (sql.page - 1) * sql.size],
  );

  return {
    total,
    items: (listed.rows as SummaryRow[]).map((row) => ({
      id: Number(row.id),
      title: row.title,
      excerpt: makeExcerpt(row.body_text, sql.terms),
      category: { id: Number(row.category_id), name: row.category_name },
      author: { id: Number(row.author_id), displayName: row.author_name },
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    })),
  };
}
