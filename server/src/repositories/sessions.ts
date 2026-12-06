import type { Queryable } from '../db/tx';
import { mapUser } from './users';
import type { User, UserRow } from './users';

/** sessions 저장소(02-data-model §5). 세션 id는 쿠키 토큰의 SHA-256 hex(NFR-SEC-02). */

export type SessionWithUser = {
  /** sessions.id = 쿠키 토큰 원문의 SHA-256 hex. 응답에 내보내지 않는다. */
  tokenHash: string;
  userId: number;
  expiresAt: string;
  user: User;
};

/** 사용자 행은 `m_` 접미로 조인한다(s.user_id와 이름이 부딪히지 않게). */
type SessionUserRow = {
  id: string;
  user_id: string;
  expires_at: Date | string;
  m_id: string;
  m_email: string;
  m_display_name: string;
  m_role: UserRow['role'];
  m_status: UserRow['status'];
  m_created_at: Date | string;
};

const SESSION_USER_COLUMNS = `s.id, s.user_id, s.expires_at,
       u.id as m_id, u.email as m_email, u.display_name as m_display_name,
       u.role as m_role, u.status as m_status, u.created_at as m_created_at`;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * 만료되지 않은 세션을 사용자와 조인해 찾는다(01-permissions §4 loadActor).
 * 만료 경계는 반닫힌다: `expires_at`과 같은 시각은 만료로 본다.
 */
export async function findSession(db: Queryable, tokenHash: string): Promise<SessionWithUser | null> {
  const found = await db.query(
    `select ${SESSION_USER_COLUMNS}
       from sessions s
       join users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now()`,
    [tokenHash],
  );
  const row = found.rows[0] as SessionUserRow | undefined;
  if (!row) return null;

  return {
    tokenHash: row.id,
    userId: Number(row.user_id),
    expiresAt: toIso(row.expires_at),
    user: mapUser({
      id: row.m_id,
      email: row.m_email,
      display_name: row.m_display_name,
      role: row.m_role,
      status: row.m_status,
      created_at: row.m_created_at,
    }),
  };
}

export async function createSession(
  db: Queryable,
  userId: number,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await db.query('insert into sessions (id, user_id, expires_at) values ($1, $2, $3)', [
    tokenHash,
    userId,
    expiresAt,
  ]);
}

export async function deleteSession(db: Queryable, tokenHash: string): Promise<void> {
  await db.query('delete from sessions where id = $1', [tokenHash]);
}

/** 계정을 비활성화하면 그 사용자의 세션을 모두 지운다(FR-ADM-03, 03-api §7 — 테스트는 I-1.7). */
export async function deleteSessionsOfUser(db: Queryable, userId: number): Promise<void> {
  await db.query('delete from sessions where user_id = $1', [userId]);
}

/** 로그인 성공 후 지난 세션을 치운다(03-api §3). 지운 행 수를 돌려준다. */
export async function deleteExpiredSessions(db: Queryable): Promise<number> {
  const deleted = await db.query('delete from sessions where expires_at <= now() returning id');
  return deleted.rowCount ?? 0;
}
