import { Pool } from 'pg';

/**
 * 저장소 풀. 연결 값은 PGHOST·PGPORT·PGUSER·PGPASSWORD·PGDATABASE를 pg가 그대로 읽는다(00-overview §6).
 * 테스트는 test/setup.ts가 PGDATABASE를 테스트 DB로 바꾼다(00-overview §7).
 */
export function createPool(options: { database?: string } = {}): Pool {
  return new Pool(options.database ? { database: options.database } : {});
}
