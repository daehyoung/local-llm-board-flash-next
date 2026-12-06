import type { Pool, PoolClient } from 'pg';

/**
 * 저장소 함수의 첫 인자(02-data-model §1).
 * 풀에서 직접 호출해도 되고, withTx 안에서 받은 client를 넘겨도 된다.
 */
export type Queryable = Pool | PoolClient;

/**
 * 연결을 하나 빌려 BEGIN → fn → COMMIT. 예외면 ROLLBACK 한 뒤 원래 오류를 다시 던진다.
 * 항상 release(00-overview §4). 중첩 트랜잭션은 쓰지 않는다.
 */
export async function withTx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // 되돌리기까지 실패하면 원래 오류가 원인이므로 로그만 남기고 그대로 던진다.
      console.error('ROLLBACK 실패:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}
