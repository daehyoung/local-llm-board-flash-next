/**
 * 첨부 파일의 순수 함수(03-api §9 1번, 요구사항 FR-ATT-03·FR-ATT-04).
 * DB·HTTP를 보지 않는다. 라우트·저장소·테스트가 같은 기준을 쓴다.
 */

/** FR-ATT-04의 허용 목록(문서·이미지·압축). 확장자는 소문자로 저장하고 비교한다. */
export const ATTACHMENT_EXTENSIONS: readonly string[] = [
  'pdf',
  'txt',
  'md',
  'csv',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'hwp',
  'hwpx',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'zip',
  '7z',
];

const ALLOWED_EXTENSIONS = new Set<string>(ATTACHMENT_EXTENSIONS);

/** FR-ATT-04: 파일 이름은 1~255자. */
export const MAX_FILENAME_LENGTH = 255;

/** 거부 이유(03-api §9 1번의 세 문구). 화면과 서버가 같은 문구를 쓴다. */
export const FILENAME_LENGTH_MESSAGE = '파일 이름은 1~255자여야 합니다.';
export const FILENAME_CHARACTER_MESSAGE = '파일 이름에 쓸 수 없는 문자가 있습니다.';
export const FILENAME_EXTENSION_MESSAGE = `허용하지 않는 파일 형식입니다(허용: ${ATTACHMENT_EXTENSIONS.join(', ')}).`;

/** 경로 문자와 제어 문자는 이름에 넣지 않는다(경로 장난·헤더 잘림을 미리 막는다). */
const FORBIDDEN_CHARACTERS = /[\/\\\u0000-\u001F\u007F]/;

/**
 * 파일 이름을 검사해 거부 이유를 돌려주고, 통과하면 null.
 * 순서는 ① 길이(trim 뒤 1~255자) ② 쓸 수 없는 문자(`/`, `\`, U+0000~U+001F, U+007F) ③ 확장자.
 * 확장자는 마지막 `.` 뒤이고, `.`이 없거나(`noext`) `.` 앞이 비어 있으면(`.pdf`) 거부한다. 대소문자는 가리지 않는다.
 */
export function checkFilename(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_FILENAME_LENGTH) return FILENAME_LENGTH_MESSAGE;
  if (FORBIDDEN_CHARACTERS.test(trimmed)) return FILENAME_CHARACTER_MESSAGE;

  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return FILENAME_EXTENSION_MESSAGE;
  const extension = trimmed.slice(dot + 1).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) return FILENAME_EXTENSION_MESSAGE;
  return null;
}

/** 소수 첫째 자리까지 반올림하고 `.0`은 떼어 적는다(`1`, `1.5`). */
function roundToOneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * 사람이 보는 크기(03-api §9 1번): 1024 미만은 `B`, 1024×1024 미만은 KB, 그 밖은 MB.
 * 예: `formatSize(500)` = `500B`, `formatSize(1536)` = `1.5KB`, `formatSize(1048576)` = `1MB`, `formatSize(10485760)` = `10MB`.
 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)}B`;
  if (bytes < 1024 * 1024) return `${roundToOneDecimal(bytes / 1024)}KB`;
  return `${roundToOneDecimal(bytes / (1024 * 1024))}MB`;
}
