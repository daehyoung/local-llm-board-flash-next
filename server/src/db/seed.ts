import type { Pool } from 'pg';
import { pathToFileURL } from 'node:url';

import { loadEnvFile } from '../config';
import { hashPassword } from '../lib/password';
import { signupSchema } from '../routes/auth';
import { createPool } from './pool';
import { withTx } from './tx';

/** 02-data-model §6: 여러 번 실행해도 결과가 같은 시드(첫 관리자 + 기본 카테고리). */

export const MISSING_ADMIN_ENV_MESSAGE = 'ADMIN_EMAIL과 ADMIN_PASSWORD를 server/.env에 설정하세요';

/** 활성 관리자가 아직 없는데 설정 값이 모자라는 경우(설치자가 고친다). */
export class MissingAdminEnvError extends Error {
  constructor(message = MISSING_ADMIN_ENV_MESSAGE) {
    super(message);
    this.name = 'MissingAdminEnvError';
  }
}

export type WriteRole = 'user' | 'admin';
export type SeedCategory = { name: string; parent: string | null; writeRole: WriteRole; sortOrder: number };

/** FR-CAT-07의 기본 카테고리(02-data-model §6 표). 부모가 자식보다 앞에 있어야 한다. */
export const SEED_CATEGORIES: readonly SeedCategory[] = [
  { name: '공지사항', parent: null, writeRole: 'admin', sortOrder: 1 },
  { name: '자유게시판', parent: null, writeRole: 'user', sortOrder: 2 },
  { name: '질문답변', parent: null, writeRole: 'user', sortOrder: 3 },
  { name: '프론트엔드', parent: '질문답변', writeRole: 'user', sortOrder: 1 },
  { name: '백엔드', parent: '질문답변', writeRole: 'user', sortOrder: 2 },
];

export type SeedResult = { admin: 'created' | 'skipped'; categories: 'created' | 'skipped' };

type AdminEnv = { email: string; password: string; name: string };

/** `signupSchema`의 항목(`email`·`password`·`displayName`)을 설정 값 이름으로 옮긴다. */
const ADMIN_ENV_NAME: Record<string, string> = { email: 'ADMIN_EMAIL', password: 'ADMIN_PASSWORD', displayName: 'ADMIN_NAME' };

/**
 * `ADMIN_*` 값이 가입 규칙에 맞지 않는 경우(02-data-model §6의 2026-10-25 정정).
 * 메시지에는 **항목 이름과 이유만** 넣는다. 비밀번호 값은 어디에도 출력하지 않는다(FR-ADM-05).
 */
export class InvalidAdminEnvError extends Error {
  readonly issues: { field: string; message: string }[];

  constructor(issues: { field: string; message: string }[]) {
    super(`설정 값이 가입 규칙에 맞지 않습니다: ${issues.map((issue) => `${issue.field} - ${issue.message}`).join(' / ')}`);
    this.name = 'InvalidAdminEnvError';
    this.issues = issues;
  }
}

/**
 * 관리자 만들기에 쓸 값을 **가입과 같은 규칙**(이메일 형식, 비밀번호 8~128자, 표시 이름 2~30자)으로 검사한다.
 * 검증 대상은 `readAdminEnv`가 이미 trim한 값이고, 규칙 자체는 `routes/auth.ts`의 `signupSchema` 하나만 쓴다.
 */
function validateAdminEnv(creds: AdminEnv): void {
  const parsed = signupSchema.safeParse({ email: creds.email, password: creds.password, displayName: creds.name });
  if (parsed.success) return;
  throw new InvalidAdminEnvError(
    parsed.error.issues.map((issue) => {
      const key = issue.path[0];
      const field = typeof key === 'string' ? (ADMIN_ENV_NAME[key] ?? String(key)) : 'ADMIN_*';
      return { field, message: issue.message };
    }),
  );
}

/** ADMIN_NAME 기본값은 `관리자`. 이메일·비밀번호가 비어 있으면 값이 없다고 본다(FR-ADM-05). */
function readAdminEnv(env: NodeJS.ProcessEnv): AdminEnv | null {
  const email = (env.ADMIN_EMAIL ?? '').trim();
  const password = env.ADMIN_PASSWORD ?? '';
  if (email === '' || password === '') return null;
  const name = (env.ADMIN_NAME ?? '').trim();
  return { email, password, name: name === '' ? '관리자' : name };
}

async function seedAdmin(pool: Pool, env: NodeJS.ProcessEnv): Promise<SeedResult['admin']> {
  const existing = await pool.query("select 1 from users where role = 'admin' and status = 'active' limit 1");
  if ((existing.rowCount ?? 0) > 0) return 'skipped';

  const creds = readAdminEnv(env);
  if (!creds) throw new MissingAdminEnvError();
  // 값이 아예 없는 경우(설치가 먼저 실패)와 값이 있는데 규칙에 맞지 않는 경우를 구분한다.
  validateAdminEnv(creds);

  const passwordHash = await hashPassword(creds.password);
  await withTx(pool, async (client) => {
    // 이메일은 저장 전에 trim().toLowerCase()(02-data-model §3).
    await client.query(
      `insert into users (email, display_name, password_hash, role) values ($1, $2, $3, 'admin')`,
      [creds.email.trim().toLowerCase(), creds.name, passwordHash],
    );
  });
  return 'created';
}

async function seedCategories(pool: Pool): Promise<SeedResult['categories']> {
  const existing = await pool.query('select 1 from categories limit 1');
  if ((existing.rowCount ?? 0) > 0) return 'skipped';

  await withTx(pool, async (client) => {
    const ids = new Map<string, number>();
    for (const category of SEED_CATEGORIES) {
      let parentId: number | null = null;
      if (category.parent !== null) {
        const found = ids.get(category.parent);
        if (found === undefined) {
          throw new Error(`시드 카테고리 순서가 올바르지 않습니다: 상위(${category.parent})가 자기 전에 와야 합니다 (${category.name})`);
        }
        parentId = found;
      }
      const inserted = await client.query(
        `insert into categories (parent_id, name, sort_order, write_role) values ($1, $2, $3, $4) returning id`,
        [parentId, category.name, category.sortOrder, category.writeRole],
      );
      ids.set(category.name, Number(inserted.rows[0].id));
    }
  });
  return 'created';
}

/**
 * 첫 관리자(FR-ADM-05)와 기본 카테고리(FR-CAT-07)를 만든다.
 * 이미 활성 관리자가 있거나 카테고리가 있으면 그 단계는 건너뛴다.
 */
export async function seed(pool: Pool, env: NodeJS.ProcessEnv = process.env): Promise<SeedResult> {
  const admin = await seedAdmin(pool, env);
  const categories = await seedCategories(pool);
  return { admin, categories };
}

/** `npm run seed` — `server/.env`를 읽어 관리자 설정 값을 쓴다. */
async function main(): Promise<void> {
  loadEnvFile();
  const pool = createPool();
  try {
    const result = await seed(pool);
    const adminText = result.admin === 'created' ? '첫 관리자 1명 생성' : '활성 관리자가 이미 있어 건너뜀';
    const categoryText =
      result.categories === 'created' ? `기본 카테고리 ${SEED_CATEGORIES.length}개 생성` : '카테고리가 이미 있어 건너뜀';
    console.log(`시드: ${adminText}, ${categoryText}`);
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err: unknown) => {
    if (err instanceof MissingAdminEnvError || err instanceof InvalidAdminEnvError) {
      // 설치자가 먼저 고치는 문제: 문장 하나와 종료 코드 1로 알린다. 비밀번호 값은 출력하지 않는다.
      console.log(err.message);
      process.exitCode = 1;
      return;
    }
    if ((err as { code?: string }).code === '42P01') {
      console.error('시드 실패: 테이블이 없습니다. npm run migrate를 먼저 실행하세요.');
      process.exitCode = 1;
      return;
    }
    console.error('시드 실패:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
