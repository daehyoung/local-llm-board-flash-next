import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool } from 'pg';

import { loadEnvFile } from '../config';
import { createPool } from './pool';
import { withTx } from './tx';

/** 마이그레이션 파일이 있는 폴더(02-data-model §2). */
export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

export type Migration = { version: string; sql: string };

/** `*.sql`을 파일 이름 순서로 읽는다. version은 파일 이름(02-data-model §2). */
export async function readMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  const names = (await readdir(dir))
    .filter((name) => name.toLowerCase().endsWith('.sql'))
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      version: name,
      sql: await readFile(path.join(dir, name), 'utf8'),
    })),
  );
}

/** 이미 적용된 version. 테이블이 없으면 아직 한 번도 적용되지 않은 것이다. */
async function appliedVersions(pool: Pool): Promise<Set<string>> {
  const res = await pool.query('select version from schema_migrations');
  return new Set(res.rows.map((row: { version: string }) => row.version));
}

/**
 * 적용하지 않은 `src/db/migrations/*.sql`만 각 트랜잭션 안에서 한 번의 query로 적용하고 기록한다.
 * 같은 파일을 두 번 실행해도 새로 적용되는 것이 없다(02-data-model §2).
 */
export async function migrate(pool: Pool, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await pool.query(
    `create table if not exists schema_migrations (
       version text primary key,
       applied_at timestamptz not null default now()
     )`,
  );

  const all = await readMigrations(dir);
  const applied = await appliedVersions(pool);
  const appliedNow: string[] = [];

  for (const migration of all) {
    if (applied.has(migration.version)) continue;
    await withTx(pool, async (client) => {
      // 파라미터가 없는 query는 여러 문장을 한 번에 실행한다. 한 파일은 한 트랜잭션.
      await client.query(migration.sql);
      await client.query('insert into schema_migrations (version) values ($1)', [migration.version]);
    });
    appliedNow.push(migration.version);
  }

  return appliedNow;
}

/** `npm run migrate` — `server/.env`를 읽고 환경 변수(PG*)의 DB에 적용한다. */
async function main(): Promise<void> {
  loadEnvFile();
  const pool = createPool();
  try {
    const appliedNow = await migrate(pool);
    if (appliedNow.length === 0) {
      console.log('마이그레이션: 이미 적용된 것과 같은 상태입니다(새로 적용한 파일 0개).');
      return;
    }
    console.log(`마이그레이션: ${appliedNow.length}개 적용 → ${appliedNow.join(', ')}`);
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err: unknown) => {
    console.error('마이그레이션 실패:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
