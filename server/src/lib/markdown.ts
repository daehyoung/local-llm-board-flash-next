import removeMarkdown from 'remove-markdown';

/**
 * 검색용 평문 `body_text`를 만드는 유일한 지점(03-api §5, FR-SRCH-03).
 * Markdown 기호(`#`, `**`, `[ ]( )` …)를 지우고 연속 공백(줄바꿈 포함)을 한 칸으로 줄인다.
 * 검색과 발췌가 보는 값은 이것뿐이므로 저장소(`repositories/posts.ts`)가 본문과 함께 만든다.
 */
export function toPlainText(bodyMd: string): string {
  return removeMarkdown(bodyMd).replace(/\s+/g, ' ').trim();
}
