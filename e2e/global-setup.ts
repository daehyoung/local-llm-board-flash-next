import { Client } from 'pg';
import type { Pool } from 'pg';

import { migrate } from '../server/src/db/migrate';
import { createPool } from '../server/src/db/pool';
import { hashPassword } from '../server/src/lib/password';
import { createCategory } from '../server/src/repositories/categories';
import { createPost } from '../server/src/repositories/posts';
import { createUser, updateUser } from '../server/src/repositories/users';

import {
  E2E_CATEGORY_SEED,
  E2E_DATABASE,
  E2E_PASSWORD,
  E2E_POSTS,
  E2E_POST_SEED,
  E2E_USERS,
  type E2eUser,
} from './helpers';

/**
 * e2e DB 준비(00-overview §8). `postgres` DB에 접속해 e2e DB가 없으면 만들고, 스키마를 초기화한 뒤
 * 마이그레이션을 적용하고, 테스트 사용자·카테고리·글을 **저장소 함수로** 넣는다.
 * 개발 DB(`board`)와 vitest 테스트 DB(`board_test`)는 건드리지 않는다.
 *
 * 테스트는 이 데이터에서 **제목·이름으로** 값을 찾는다(준비과 테스트는 서로 다른 프로세스다).
 * 이름은 `e2e/helpers.ts`에 있다. 삭제·분류 변경처럼 상태를 바꾸는 테스트는helpers의 `createTestPost()`로
 * 자기 글부터 쓰므로 이 준비 데이터에 기대지 않는다.
 */

/** `기간 테스트 예전 글`의 작성일(FR-SRCH-04의 기간 필터를 지난 날짜로 확인할 수 있게 고정한다). */
export const E2E_OLD_POST_CREATED_AT = '2020-01-01T00:30:00+09:00';

/** DB 이름은 `create database`에 문자열로 들어간다. 영문자·숫자·밑줄만 허용한다(`server/test/global-setup.ts`와 같은 기준). */
function quoteIdent(name: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`E2E_PGDATABASE 형식이 올바르지 않습니다: ${name}`);
  }
  return `"${name}"`;
}

async function createDatabaseIfNeeded(name: string): Promise<void> {
  const client = new Client({ database: 'postgres' });
  try {
    await client.connect();
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) {
      await client.query(`create database ${quoteIdent(name)}`);
      console.log(`[e2e] DB를 만들었습니다: ${name}`);
    }
  } finally {
    await client.end();
  }
}

async function prepareUsers(pool: Pool): Promise<void> {
  const passwordHash = await hashPassword(E2E_PASSWORD); // 사용자 네 명은 같은 비밀번호를 쓴다(화면 테스트는 로그인 성공만 본다).
  for (const user of Object.values(E2E_USERS) as E2eUser[]) {
    const created = await createUser(pool, {
      email: user.email,
      displayName: user.displayName,
      passwordHash,
      role: user.role,
    });
    if (user.status !== 'active') {
      const updated = await updateUser(pool, created.id, { status: user.status });
      if (updated === null) throw new Error(`사용자 상태를 바꾸지 못했습니다: ${user.email}`);
    }
  }
}

async function prepareCategories(pool: Pool): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  // 하위는 상위를 먼저 만들고 나서야 parent_id를 넣을 수 있다(E2E_CATEGORY_SEED는 그 순서로 정해 두었다).
  for (const seed of E2E_CATEGORY_SEED) {
    const parentId = seed.parent === null ? null : (ids.get(seed.parent) ?? null);
    if (seed.parent !== null && parentId === null) throw new Error(`상위 카테고리가 먼저 필요합니다: ${seed.parent}`);
    const created = await createCategory(pool, { name: seed.name, parentId, writeRole: seed.writeRole });
    ids.set(seed.name, created.id);
  }
  return ids;
}

async function preparePosts(pool: Pool, categoryIds: Map<string, number>): Promise<void> {
  // 화면은 행을 제목 문구로 고른다(`e2e/helpers.ts`의 `rowOf`). 제목이 겹치거나 서로 포함하면 행을 구분하지 못한다.
  const titles = E2E_POST_SEED.map((post) => post.title);
  const duplicated = titles.filter((title, index) => titles.indexOf(title) !== index);
  if (duplicated.length > 0) throw new Error(`글 제목이 겹칩니다: ${[...new Set(duplicated)].join(', ')}`);
  const contained = titles.filter((title) => titles.some((other) => other !== title && other.includes(title)));
  if (contained.length > 0) throw new Error(`글 제목이 다른 제목에 포함됩니다: ${[...new Set(contained)].join(', ')}`);

  const ids = new Map<string, number>();
  const authorIds = new Map<string, number>();
  for (const [key, user] of Object.entries(E2E_USERS)) {
    const found = await pool.query('select id from users where email = $1', [user.email]);
    authorIds.set(key, Number((found.rows[0] as { id: string }).id));
  }

  for (const seed of E2E_POST_SEED) {
    const categoryId = categoryIds.get(seed.category);
    const authorId = authorIds.get(seed.author);
    if (categoryId === undefined || authorId === undefined) {
      throw new Error(`글 준비 실패: 카테고리/작성자가 없습니다(${seed.title})`);
    }
    const created = await createPost(pool, {
      categoryId,
      authorId,
      title: seed.title,
      bodyMd: seed.bodyMd,
    });
    ids.set(seed.title, created.id);
  }

  // FR-POST-02: 수정일을 보여주는 글. `created_at`을 기준으로 벌리므로 `updatePost` 대신 시각을 직접 놓는다.
  const edited = ids.get(E2E_POSTS.edited);
  if (edited === undefined) throw new Error('수정된 글이 준비되지 않았습니다.');
  await pool.query(`update posts set updated_at = created_at + interval '1 hour' where id = $1::bigint`, [edited]);

  // FR-SRCH-04: 기간 필터가 지난 날짜에도 동작하는 것을 볼 글.
  const old = ids.get(E2E_POSTS.oldPost);
  if (old === undefined) throw new Error('기간 확인용 글이 준비되지 않았습니다.');
  await pool.query(`update posts set created_at = $2::timestamptz, updated_at = $2::timestamptz where id = $1::bigint`, [
    old,
    E2E_OLD_POST_CREATED_AT,
  ]);
}

export default async function globalSetup(): Promise<void> {
  await createDatabaseIfNeeded(E2E_DATABASE);

  const pool = createPool({ database: E2E_DATABASE });
  try {
    // 매번 처음부터 만든다(이전 실행에서 지운 글·만든 회원이 다음 실행에 남지 않게).
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    const applied = await migrate(pool);
    await prepareUsers(pool);
    const categoryIds = await prepareCategories(pool);
    await preparePosts(pool, categoryIds);

    const counts = await pool.query(
      `select
         (select count(*) from users) as users,
         (select count(*) from categories) as categories,
         (select count(*) from posts) as posts`,
    );
    const row = counts.rows[0] as { users: string; categories: string; posts: string };
    console.log(
      `[e2e] ${E2E_DATABASE} 준비 완료(마이그레이션 ${applied.length}개, 사용자 ${row.users}, 카테고리 ${row.categories}, 글 ${row.posts})`,
    );
  } finally {
    await pool.end();
  }
}
