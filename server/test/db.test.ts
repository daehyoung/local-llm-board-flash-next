import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';

import { migrate, readMigrations } from '../src/db/migrate';
import { InvalidAdminEnvError, seed } from '../src/db/seed';
import { createTestContext, type TestContext } from './helpers';

/** 02-data-model §2~3(마이그레이션·DDL)과 §6(시드)을 DB에 대한 테스트로 확인한다(C-04). */

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.close();
});

const pool = () => ctx.pool;

async function insertCategory(name: string, parentId: number | null = null, sortOrder = 1): Promise<number> {
  const inserted = await pool().query(
    'insert into categories (parent_id, name, sort_order) values ($1, $2, $3) returning id',
    [parentId, name, sortOrder],
  );
  return Number(inserted.rows[0].id);
}

async function insertUserId(email: string): Promise<number> {
  const inserted = await pool().query(
    `insert into users (email, display_name, password_hash)
     values ($1, '저자', 'scrypt$16384$8$1$c2FsdA$c2FsdA')
     returning id`,
    [email],
  );
  return Number(inserted.rows[0].id);
}

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

type CliResult = { code: number; stdout: string; stderr: string };

/**
 * 루트의 `npm run seed`(= `npm run seed -w server` = `tsx src/db/seed.ts`)를 별도 프로세스로 실행한다.
 * `server/.env`는 읽히지만 이미 있는 환경 변수는 덮지 않으므로(config.ts `loadEnvFile`) 이 인자가 앞선다.
 */
async function runSeedCli(env: Record<string, string>): Promise<CliResult> {
  try {
    const { stdout, stderr } = await execFileAsync('npm', ['run', 'seed'], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      timeout: 60_000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const failed = err as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, stdout: failed.stdout ?? '', stderr: failed.stderr ?? '' };
  }
}

/** 스키마를 하나 만들어 그 안에만 시드가 보는 상태(활성 관리자 없음)를 만든다. 공용 스키마는 건드리지 않는다. */
async function withScratchSchema(name: string, fn: (scratch: Pool) => Promise<void>): Promise<void> {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`스크래치 스키마 이름이 올바르지 않습니다: ${name}`);
  await pool().query(`drop schema if exists "${name}" cascade`);
  await pool().query(`create schema "${name}"`);
  const scratch = new Pool({ options: `-c search_path=${name},public` });
  try {
    await migrate(scratch); // search_path 맨 앞(스크래치)에 테이블이 생긴다.
    await fn(scratch);
  } finally {
    await scratch.end();
    await pool().query(`drop schema if exists "${name}" cascade`);
  }
}

async function insertPost(authorId: number, categoryId: number, title: string, bodyText: string): Promise<void> {
  await pool().query(
    'insert into posts (category_id, author_id, title, body_md, body_text) values ($1, $2, $3, $4, $5)',
    [categoryId, authorId, title, bodyText, bodyText],
  );
}

describe('DB 마이그레이션과 시드(02-data-model §2·§6)', () => {
  // 카테고리가 없는 상태에서 시작해야 시드가 카테고리를 만들므로 이 테스트를 먼저 둔다.
  it('FR-CAT-07 FR-ADM-05 시드를 두 번 실행하면 카테고리 5개·활성 관리자 1명으로 같다', async () => {
    const env = { ADMIN_EMAIL: 'Admin@Example.com', ADMIN_PASSWORD: 'seed-password-123', ADMIN_NAME: '설치관리자' };

    // 활성 관리자가 없는데 설정 값이 없으면 시드는 그 문구로 실패한다(02-data-model §6).
    await expect(seed(pool(), {})).rejects.toThrow('ADMIN_EMAIL과 ADMIN_PASSWORD를 server/.env에 설정하세요');

    await expect(seed(pool(), env)).resolves.toEqual({ admin: 'created', categories: 'created' });
    await expect(seed(pool(), env)).resolves.toEqual({ admin: 'skipped', categories: 'skipped' });

    const categories = await pool().query(
      `select c.name as name, p.name as parent
         from categories c
         left join categories p on p.id = c.parent_id`,
    );
    expect(categories.rows.map((row: { name: string; parent: string | null }) => (row.parent === null ? row.name : `${row.parent}/${row.name}`)).sort()).toEqual(
      ['공지사항', '질문답변/백엔드', '질문답변/프론트엔드', '자유게시판', '질문답변'].sort(),
    );

    const admins = await pool().query(
      "select id, email, display_name, password_hash from users where role = 'admin' and status = 'active'",
    );
    expect(admins.rowCount).toBe(1);
    expect(admins.rows[0]).toMatchObject({ email: 'admin@example.com', display_name: '설치관리자' });
    expect(admins.rows[0].password_hash as string).not.toContain('seed-password-123');

    // 다시 실행해도 행 수가 같다.
    const counts = await pool().query(
      `select (select count(*)::int from categories) as categories,
              (select count(*)::int from users where role = 'admin') as admins`,
    );
    expect(counts.rows[0]).toEqual({ categories: 5, admins: 1 });
  });

  it('FR-ADM-05 FR-AUTH-01 시드는 `ADMIN_*`를 가입 규칙으로 검사하고 비밀번호 값은 출력하지 않는다', async () => {
    const shortPassword = '7자비밀'; // 8자 미만
    const goodEnv = { ADMIN_EMAIL: 'Seed-Owner@Test.local', ADMIN_PASSWORD: 'seed-password-123', ADMIN_NAME: '설치관리자' };

    await withScratchSchema('seed_rules', async (scratch) => {
      const tooShort = await seed(scratch, { ...goodEnv, ADMIN_PASSWORD: shortPassword })
        .then(() => undefined)
        .catch((err: unknown) => err);
      expect(tooShort).toBeInstanceOf(InvalidAdminEnvError);
      const message = (tooShort as Error).message;
      // 항목 이름과 이유를 출력한다(02-data-model §6의 2026-10-25 정정).
      expect(message).toContain('ADMIN_PASSWORD');
      expect(message).toContain('비밀번호는 8자 이상');
      expect(message).not.toContain(shortPassword);

      // 이메일 형식·표시 이름 길이도 같은 규칙으로 걸러진다.
      const badEmail = await seed(scratch, { ...goodEnv, ADMIN_EMAIL: '형식이-없는-값' })
        .then(() => undefined)
        .catch((err: unknown) => err);
      expect(badEmail).toBeInstanceOf(InvalidAdminEnvError);
      expect((badEmail as Error).message).toContain('ADMIN_EMAIL');
      expect((badEmail as Error).message).toContain('이메일 형식');

      const shortName = await seed(scratch, { ...goodEnv, ADMIN_NAME: '길' })
        .then(() => undefined)
        .catch((err: unknown) => err);
      expect(shortName).toBeInstanceOf(InvalidAdminEnvError);
      expect((shortName as Error).message).toContain('ADMIN_NAME');

      // 규칙에 맞지 않는 값으로는 회원이 만들리지 않는다.
      const created = await scratch.query('select count(*)::int as n from users');
      expect(Number((created.rows[0] as { n: number }).n)).toBe(0);

      // 값이 맞으면 생성된다. 이메일은 저장 전에 소문자로, 해시에는 원문이 없다.
      await expect(seed(scratch, goodEnv)).resolves.toEqual({ admin: 'created', categories: 'created' });
      const admins = await scratch.query(
        "select email, display_name, password_hash from users where role = 'admin' and status = 'active'",
      );
      expect(admins.rowCount).toBe(1);
      expect(admins.rows[0]).toMatchObject({ email: 'seed-owner@test.local', display_name: '설치관리자' });
      expect(admins.rows[0].password_hash as string).not.toContain(goodEnv.ADMIN_PASSWORD);
    });
  });

  it('FR-AUTH-06 FR-ADM-05 시드는 금지 이름(`admin@…`, `관리자`)으로도 첫 관리자를 만든다', async () => {
    // 같은 값으로는 회원가입할 수 없다(`routes/auth.ts`의 금지 이름 검사). 시드는 이 검사를 하지 않는다(03-api §3).
    const env = { ADMIN_EMAIL: 'admin@seed.invalid', ADMIN_PASSWORD: 'seed-password-123', ADMIN_NAME: '관리자' };

    await withScratchSchema('seed_reserved', async (scratch) => {
      await expect(seed(scratch, env)).resolves.toEqual({ admin: 'created', categories: 'created' });

      const admins = await scratch.query(
        "select email, display_name, password_hash from users where role = 'admin' and status = 'active'",
      );
      expect(admins.rowCount).toBe(1);
      expect(admins.rows[0]).toMatchObject({ email: 'admin@seed.invalid', display_name: '관리자' });
      // 가입 규칙 검사 자체는 시드에도 그대로 적용된다(02-data-model §6의 2026-10-25 정정).
      expect(admins.rows[0].password_hash as string).toMatch(/^scrypt\$/);
    });
  });

  it('FR-ADM-05 `npm run seed`는 비밀번호 7자이면 종료 코드 1로 끝나고 출력에 비밀번호 값이 없다', async () => {
    // 개발 DB·테스트 DB를 건드리지 않으려 스크래치 DB를 만들어 그 안에서만 실행한다.
    const dbName = `seed_cli_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const shortPassword = '7자비밀';
    const goodPassword = 'seed-password-123';
    const env = { PGDATABASE: dbName, ADMIN_EMAIL: 'seed-owner@test.local', ADMIN_NAME: '설치관리자' };

    await pool().query(`create database ${dbName}`);
    try {
      const migrated = new Pool({ database: dbName });
      try {
        await migrate(migrated);
      } finally {
        await migrated.end();
      }

      const failed = await runSeedCli({ ...env, ADMIN_PASSWORD: shortPassword });
      const output = `${failed.stdout}\n${failed.stderr}`;
      expect(failed.code, output).toBe(1);
      expect(output).toContain('ADMIN_PASSWORD');
      expect(output).toContain('비밀번호는 8자 이상');
      expect(output).not.toContain(shortPassword);

      // 같은 명령이 올바른 값으로는 성공한다(거부가 우연이라는 해석을 남기지 않는다).
      const succeeded = await runSeedCli({ ...env, ADMIN_PASSWORD: goodPassword });
      expect(succeeded.code, `${succeeded.stdout}\n${succeeded.stderr}`).toBe(0);
      expect(succeeded.stdout).toContain('첫 관리자 1명 생성');

      const checked = new Pool({ database: dbName });
      try {
        const admins = await checked.query(
          "select email, password_hash from users where role = 'admin' and status = 'active'",
        );
        expect(admins.rowCount).toBe(1);
        expect(admins.rows[0]).toMatchObject({ email: 'seed-owner@test.local' });
        expect(admins.rows[0].password_hash as string).not.toContain(goodPassword);
      } finally {
        await checked.end();
      }
    } finally {
      await pool().query(`drop database ${dbName} with (force)`);
    }
  }, 180_000);

  it('C-04 마이그레이션을 같은 스키마에 두 번 적용해도 오류가 없고 기록은 파일마다 한 행이다', async () => {
    // 공용 스키마(board_test의 public)를 건드리지 않으려 search_path가 다른 풀을 쓴다.
    // 기대하는 목록은 하드코딩하지 않는다: 마이그레이션 파일을 더하면 그 개수를 따라간다(002_attachments.sql 추가).
    const expected = (await readMigrations()).map((migration) => migration.version);
    const scratch = new Pool({ options: '-c search_path=twice_apply,public' });
    try {
      await pool().query('drop schema if exists twice_apply cascade');
      await pool().query('create schema twice_apply');

      await expect(migrate(scratch)).resolves.toEqual(expected);
      await expect(migrate(scratch)).resolves.toEqual([]);

      const recorded = await scratch.query('select version, applied_at from schema_migrations order by version');
      expect(recorded.rowCount).toBe(expected.length);
      expect(recorded.rows.map((row: { version: string }) => row.version)).toEqual(expected);

      // 두 번째 실행 이후에도 마이그레이션이 만든 테이블을 쓸 수 있다.
      await expect(scratch.query('select id from users union all select id from posts')).resolves.toHaveProperty('rowCount', 0);
    } finally {
      await scratch.end();
      await pool().query('drop schema if exists twice_apply cascade');
    }
  });

  it('C-04 마이그레이션이 pg_trgm 확장과 trigram 인덱스를 만든다', async () => {
    const extension = await pool().query("select extname from pg_extension where extname = 'pg_trgm'");
    expect(extension.rows.map((row: { extname: string }) => row.extname)).toEqual(['pg_trgm']);

    const indexes = await pool().query(
      `select indexname from pg_indexes
        where tablename = 'posts' and indexname in ('ix_posts_title_trgm', 'ix_posts_body_trgm')`,
    );
    expect(indexes.rowCount).toBe(2);
  });

  it('C-04 같은 상위 안에서 카테고리 이름이 겹치면 unique 위반이고, 다른 상위는 허용된다', async () => {
    const top = await insertCategory('중복검사');
    // 최상위(NULL 상위) 이름 중복 → ux_categories_parent_name 위반(02-data-model §3)
    const duplicated = await pool()
      .query('insert into categories (parent_id, name) values ($1, $2)', [null, '중복검사'])
      .then(() => undefined)
      .catch((err: { code?: string; constraint?: string }) => err);
    expect(duplicated).toMatchObject({ code: '23505', constraint: 'ux_categories_parent_name' });

    const other = await insertCategory('다른상위');
    const childNames = await pool().query(
      `insert into categories (parent_id, name) values ($1, $3), ($2, $3) returning id`,
      [top, other, '중복검사'],
    );
    expect(childNames.rowCount).toBe(2);
  });

  it('FR-SRCH-02를 DB에서 확인한다: ILIKE 2글자·3글자 부분 일치로 글을 찾는다', async () => {
    const categoryId = await insertCategory('검색준비');
    const authorId = await insertUserId('writer@test.local');
    await insertPost(authorId, categoryId, '서버 로그 남기기', '로그를 확인합니다.');
    await insertPost(authorId, categoryId, '저장소 배우기', '데이터베이스를 배우는 기록');
    await insertPost(authorId, categoryId, '안녕하세요', '오늘 인사합니다');

    const two = await pool().query('select title from posts where title ilike $1', ['%서버%']);
    expect(two.rows).toEqual([{ title: '서버 로그 남기기' }]);

    const three = await pool().query('select title from posts where body_text ilike $1', ['%데이터%']);
    expect(three.rows).toEqual([{ title: '저장소 배우기' }]);

    const none = await pool().query('select title from posts where body_text ilike $1', ['%서버%']);
    expect(none.rowCount).toBe(0);
  });

  it('FR-AUTH-01 기준을 DB에서 확인한다: 대소문자만 다른 이메일은 unique 위반', async () => {
    await insertUserId('MixedCase@Test.local');
    const err = await pool()
      .query('insert into users (email, display_name, password_hash) values ($1, $2, $3)', [
        'mixedcase@test.local',
        '다른사람',
        'scrypt$16384$8$1$c2FsdA$c2FsdA',
      ])
      .then(() => undefined)
      .catch((e: { code?: string; constraint?: string }) => e);
    expect(err).toMatchObject({ code: '23505', constraint: 'ux_users_email' });
  });
});
