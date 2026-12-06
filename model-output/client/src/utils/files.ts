import type { AttachmentPolicy } from '@/api/types';

/**
 * 첨부 파일을 고를 때 쓰는 화면 규칙(04-screens §1 `utils/files.ts`, 요구사항 FR-ATT-03·FR-ATT-04).
 * 판단 기준은 서버와 **같은 문구·같은 순서**여야 한다(서버는 `server/src/lib/attachments.ts`).
 * 서버가 검사 순서를 먼저 적용하므로 같은 순서로 둔다 — ① 크기 ② 확장자 ③ 0바이트.
 * (서버는 ①을 본문 파서(`express.raw`의 limit)로, ②를 `checkFilename`으로, ③을 본문 길이로 본다.)
 *
 * 파일 이름의 길이·경로 문자·제어 문자(서버 `checkFilename`의 나머지 규칙)는 화면에서 다시 검사하지 않는다.
 * 브라우저가 골라 주는 이름에는 경로가 없고, 최종 판정은 서버가 한다(05-plan I-5.2의 검사 항목은 확장자·크기·0바이트).
 */

/** 화면이 검사하는 데 필요한 값만(DOM의 `File`도 이 모양을 만족한다 — 단위 테스트는 리터러시를 쓴다). */
export type FileLike = { name: string; size: number };

/** FR-ATT-03: 빈 파일(0바이트)은 거부한다. 서버의 `details.path = 'file'` 문구와 같다. */
export const EMPTY_FILE_MESSAGE = '빈 파일은 올릴 수 없습니다.';

/** FR-ATT-03: 한도를 넘는 크기. 서버가 `details.path = 'file'`으로 주는 문구와 같다. */
export function sizeLimitMessage(maxBytes: number): string {
  return `파일이 너무 큽니다(최대 ${formatSize(maxBytes)}).`;
}

/** FR-ATT-04: 허용 목록 밖의 확장자. 서버의 `details.path = 'filename'` 문구와 같다. */
export function extensionMessage(extensions: readonly string[]): string {
  return `허용하지 않는 파일 형식입니다(허용: ${extensions.join(', ')}).`;
}

/** FR-ATT-03: 글 하나의 첨부 수 한도. 서버의 409 문구와 같다. */
export function countLimitMessage(maxCount: number): string {
  return `첨부 파일은 글당 ${maxCount}개까지입니다.`;
}

/**
 * 마지막 `.` 뒤를 소문자로 돌려준다. `.`이 없거나(`noext`) `.` 앞이 비어 있으면(`.pdf`) 빈 문자열 — 둘 다 거부 대상이다.
 * 서버 `checkFilename`과 같은 기준이다.
 */
export function extensionOf(name: string): string {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return '';
  return trimmed.slice(dot + 1).toLowerCase();
}

/** 소수 첫째 자리까지 반올림하고 `.0`은 떼어 적는다(`1`, `1.5`). */
function roundToOneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * 사람이 보는 크기(03-api §9 1번, 서버 `formatSize`와 같은 규칙).
 * 예: `formatSize(500)` = `500B`, `formatSize(1536)` = `1.5KB`, `formatSize(1048576)` = `1MB`, `formatSize(10485760)` = `10MB`.
 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)}B`;
  if (bytes < 1024 * 1024) return `${roundToOneDecimal(bytes / 1024)}KB`;
  return `${roundToOneDecimal(bytes / (1024 * 1024))}MB`;
}

/**
 * 고른 파일을 검사해 거부 이유를 돌려주고, 통과하면 `null`(04-screens §4 PostEditView).
 * 순서는 서버와 같이 ① 크기 ② 확장자 ③ 0바이트. 개수 한도는 `checkCount`로 따로 본다(이미 있는 첨부 + 대기 파일을 합쳐 센다).
 */
export function checkFile(file: FileLike, policy: AttachmentPolicy): string | null {
  if (file.size > policy.maxBytes) return sizeLimitMessage(policy.maxBytes);

  const extension = extensionOf(file.name);
  const allowed = policy.extensions.map((value) => value.toLowerCase());
  if (extension === '' || !allowed.includes(extension)) return extensionMessage(policy.extensions);

  if (file.size <= 0) return EMPTY_FILE_MESSAGE;
  return null;
}

/** FR-ATT-03의 개수 한도. `total`은 **이미 있는 첨부 + 대기 중인 파일**을 합친 것이다(04-screens §4). 넘으면 거부 이유. */
export function checkCount(total: number, maxCount: number): string | null {
  return total > maxCount ? countLimitMessage(maxCount) : null;
}

/** 숨긴 `<input type="file">`의 `accept` 속성 값(04-screens §4: `'.pdf,.txt,…'`). 정책 목록에서 만든다. */
export function acceptAttribute(extensions: readonly string[]): string {
  return extensions.map((extension) => `.${extension}`).join(',');
}
