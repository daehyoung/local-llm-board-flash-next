import type { PoolClient } from 'pg';

import { likePattern } from '../lib/search';
import type { Queryable } from '../db/tx';

/** users 저장소(02-data-model §5). 반환값은 camelCase, id는 Number, 시간은 ISO 문자열(00-overview §4). */

export type UserRole = 'user' | 'admin';
export type UserStatus = 'active' | 'disabled';

/** API 응답의 사용자(03-api §2). */
export type User = {
  id: number;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
};

/** findUserByEmail의 반환값. password_hash는 로그인 판정에만 쓰고 응답에 넣지 않는다(NFR-SEC-01). */
export type UserWithPassword = User & { passwordHash: string };

export type UserRow = {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  created_at: Date | string;
};

const USER_COLUMNS = 'id, email, display_name, role, status, created_at';

/**
 * 이메일 기준(02-data-model §3 `lower(email)` unique 인덱스).
 * 저장과 조회가 같은 함수를 써야 대소문자만 다른 이메일이 갈리지 않는다(FR-AUTH-01).
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** 행 하나를 응답 값으로 바꾼다(sessions 저장소도 쓴다). */
export function mapUser(row: UserRow): User {
  return {
    id: Number(row.id),
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: toIso(row.created_at),
  };
}

/** password_hash 같은 저장 값 빼고 응답에 쓸 값만 고른다. */
export function toPublicUser(user: UserWithPassword): User {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
  };
}

export async function createUser(
  db: Queryable,
  input: { email: string; displayName: string; passwordHash: string; role?: UserRole },
): Promise<User> {
  const inserted = await db.query(
    `insert into users (email, display_name, password_hash, role)
     values ($1, $2, $3, $4)
     returning ${USER_COLUMNS}`,
    [normalizeEmail(input.email), input.displayName, input.passwordHash, input.role ?? 'user'],
  );
  return mapUser(inserted.rows[0] as UserRow);
}

/** 로그인 판정용. password_hash를 포함해 돌려준다. 없으면 null. */
export async function findUserByEmail(db: Queryable, email: string): Promise<UserWithPassword | null> {
  const found = await db.query(
    `select ${USER_COLUMNS}, password_hash
       from users
      where lower(email) = $1`,
    [normalizeEmail(email)],
  );
  const row = found.rows[0] as (UserRow & { password_hash: string }) | undefined;
  if (!row) return null;
  return { ...mapUser(row), passwordHash: row.password_hash };
}

export async function findUserById(db: Queryable, id: number): Promise<User | null> {
  const found = await db.query(`select ${USER_COLUMNS} from users where id = $1`, [id]);
  const row = found.rows[0] as UserRow | undefined;
  return row ? mapUser(row) : null;
}

/**
 * FR-ADM-01: 이메일·표시 이름 부분 일치로 회원을 페이지로 읽는다. 가입일 최신순이고,
 * 같은 시각에는 id 내림차순(어쨌든 나중에 만든 회원이 뒤)으로 순서를 확정한다.
 * 패턴은 `likePattern`(LIKE에서 뜻이 바뀌는 문자를 이스케이프)을 쓰므로 `%`·`_`가 든 검색어도 그 문자 그대로다.
 */
export async function listUsers(
  db: Queryable,
  params: { q?: string | null; page: number; size: number },
): Promise<{ items: User[]; total: number }> {
  const term = (params.q ?? '').trim();
  const values: unknown[] = [];
  let where = '';
  if (term !== '') {
    values.push(likePattern(term));
    const pattern = `$${values.length}`;
    where = `where (email ilike ${pattern} escape '\\' or display_name ilike ${pattern} escape '\\')`;
  }

  const counted = await db.query(`select count(*)::int as n from users ${where}`, values);
  const total = Number((counted.rows[0] as { n: number }).n);

  const limitParam = `$${values.length + 1}`;
  const offsetParam = `$${values.length + 2}`;
  const listed = await db.query(
    `select ${USER_COLUMNS} from users ${where}
      order by created_at desc, id desc
      limit ${limitParam} offset ${offsetParam}`,
    [...values, params.size, (params.page - 1) * params.size],
  );

  return { items: (listed.rows as UserRow[]).map(mapUser), total };
}

/** 역할·상태를 바꾼다(03-api §7). 바꿀 값만 set하고 `updated_at`을 갱신한다. 대상이 없으면 null. */
export async function updateUser(
  db: Queryable,
  id: number,
  input: { role?: UserRole; status?: UserStatus },
): Promise<User | null> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  if (input.role !== undefined) sets.push(`role = ${add(input.role)}`);
  if (input.status !== undefined) sets.push(`status = ${add(input.status)}`);
  sets.push('updated_at = now()');

  const idParam = add(id);
  const updated = await db.query(
    `update users set ${sets.join(', ')} where id = ${idParam} returning ${USER_COLUMNS}`,
    values,
  );
  const row = updated.rows[0] as UserRow | undefined;
  return row ? mapUser(row) : null;
}

/** 활성 관리자 수(FR-ADM-04). 잠그지 않고 세는 값이라 판정에는 쓰지 않는다(테스트의 상태 확인용). */
export async function countActiveAdmins(db: Queryable): Promise<number> {
  const counted = await db.query(
    `select count(*)::int as n from users where role = 'admin' and status = 'active'`,
  );
  return Number((counted.rows[0] as { n: number }).n);
}

/**
 * 활성 관리자 행을 `FOR UPDATE`로 잠그고 그 수를 돌려준다(FR-ADM-04, 03-api §7의 2026-10-25 정정).
 * 트랜잭션 안에서만 의미가 있으므로 인자는 `PoolClient`로 좁혀 둔다(`Queryable`이면 자동 커밋이라 잠금이 풀린다).
 * `order by id`는 여러 트랜잭션이 같은 순서로 잠그게 해 교착을 막는다.
 */
export async function lockActiveAdmins(client: PoolClient): Promise<number> {
  const locked = await client.query(
    `select id from users where role = 'admin' and status = 'active' order by id for update`,
  );
  return locked.rowCount ?? 0;
}
