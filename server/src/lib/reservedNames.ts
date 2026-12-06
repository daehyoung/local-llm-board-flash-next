/**
 * FR-AUTH-06(요구사항 1.2): 회원가입에서 막는 표시 이름·이메일 아이디.
 *
 * **회원가입에만** 적용한다. 시드(첫 관리자, FR-ADM-05)는 이 검사를 하지 않으므로
 * 가입과 시드가 같이 쓰는 규칙인 `routes/auth.ts`의 `signupSchema`에 넣지 않는다(03-api §3).
 */

/** 00-overview §6의 기본 목록(환경 변수 `RESERVED_ACCOUNT_NAMES`가 없을 때). */
export const DEFAULT_RESERVED_ACCOUNT_NAMES: readonly string[] = [
  'root',
  'admin',
  'administrator',
  'system',
  'dba',
  '관리자',
  '운영자',
  '시스템',
];

/**
 * 비교에 쓰는 모양으로 만든다(03-api §3): 전각→반각(NFKC) → 소문자 → 글자·숫자가 아닌 것(공백·기호) 제거 → 끝의 숫자 제거.
 * `Admin`·`ad-min`·`admin01`·`ＡＤＭＩＮ`·`관리자 2`는 목록의 낱말과 같아지고, `badminton`·`administration`·`1admin`은 달라진다.
 */
export function normalizeName(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/\p{N}+$/u, '');
}

/**
 * 환경 변수 값을 비교용 목록으로 바꾼다.
 * **값이 없으면**(환경 변수에 이름 자체가 없으면) 기본 목록, **빈 문자열이면** 빈 목록(아무도 막지 않는다) — 00-overview §6.
 */
export function parseReservedAccountNames(value: string | undefined): string[] {
  if (value === undefined) return DEFAULT_RESERVED_ACCOUNT_NAMES.map((name) => normalizeName(name));
  const names = value.split(',').map((name) => normalizeName(name));
  return [...new Set(names.filter((name) => name !== ''))];
}

/** 목록에 들어 있는지(값과 목록 모두 `normalizeName`한 값으로 비교한다). */
export function isReservedName(value: string, list: readonly string[]): boolean {
  return list.includes(normalizeName(value));
}

/** 이메일의 마지막 `@` 앞부분(아이디). `@`이 없으면 전체를 본다(03-api §3). */
export function emailIdPart(email: string): string {
  const at = email.lastIndexOf('@');
  return at === -1 ? email : email.slice(0, at);
}
