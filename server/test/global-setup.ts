import { Client } from 'pg';
import { DEFAULT_TEST_PGDATABASE } from '../src/config';

/** 테스트가 쓰는 DB 이름(00-overview §7). 없으면 만든다. */
export const testDatabase = process.env.TEST_PGDATABASE ?? DEFAULT_TEST_PGDATABASE;

function quoteIdent(name: string): string {
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`TEST_PGDATABASE 형식이 올바르지 않습니다: ${name}`);
  }
  return `"${name}"`;
}

/**
 * postgres DB에 접속해 테스트 DB가 없으면 만든다. vitest가 전 파일에 대해 한 번 실행한다.
 * 개발용 DB(board)는 건드리지 않는다.
 */
export default async function globalSetup(): Promise<void> {
  const client = new Client({ database: 'postgres' });
  try {
    await client.connect();
    const found = await client.query('select 1 from pg_database where datname = $1', [testDatabase]);
    if (found.rowCount === 0) {
      await client.query(`create database ${quoteIdent(testDatabase)}`);
      console.log(`[global-setup] 테스트 DB를 만들었습니다: ${testDatabase}`);
    }
  } finally {
    await client.end();
  }
}
