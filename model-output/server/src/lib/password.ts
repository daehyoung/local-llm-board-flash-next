import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * 비밀번호 해시(03-api §3, NFR-SEC-01). `crypto.scrypt` + 사용자별 16바이트 salt,
 * N=16384 r=8 p=1, 64바이트. 저장 형식 `scrypt$16384$8$1$<salt base64>$<hash base64>`.
 * 저장된 값에 비밀번호 원문은 들어가지 않는다.
 */
type ScryptCost = { N: number; r: number; p: number };

function scryptAsync(password: string, salt: Buffer, keyBytes: number, cost: ScryptCost): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyBytes, cost, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

const CRYPTO = { N: 16384, r: 8, p: 1 } as const;
const SALT_BYTES = 16;
const KEY_BYTES = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await scryptAsync(password, salt, KEY_BYTES, CRYPTO);
  return [
    'scrypt',
    String(CRYPTO.N),
    String(CRYPTO.r),
    String(CRYPTO.p),
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

/** 형식이 올바르지 않거나 원문이 다르면 false. 비교는 timingSafeEqual(길이 같을 때만). */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6) return false;
  const [scheme, n, r, p, saltText, keyText] = parts as [string, string, string, string, string, string];
  if (scheme !== 'scrypt') return false;
  if (Number(n) !== CRYPTO.N || Number(r) !== CRYPTO.r || Number(p) !== CRYPTO.p) return false;

  const salt = Buffer.from(saltText, 'base64');
  const expected = Buffer.from(keyText, 'base64');
  if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) return false;

  const derived = await scryptAsync(password, salt, expected.length, { N: CRYPTO.N, r: CRYPTO.r, p: CRYPTO.p });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}
