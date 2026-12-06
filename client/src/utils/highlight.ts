/**
 * 검색어 강조(04-screens §5 HighlightText, FR-SRCH-06).
 * 화면에 `<mark>`로 씌울 조각을 고르는 순수 함수다. 정규식을 쓰지 않으므로
 * `"`, `*`, `%`, `_`, `(` 같은 검색어도 그 문자 그대로 찾는다(FR-SRCH-08).
 */

export type HighlightPiece = {
  text: string;
  /** 검색어가 들어 있는 조각. 화면에서는 `<mark>`로 렌더링한다. */
  hit: boolean;
};

type Range = { start: number; end: number };

/** 검색어를 공백으로 나눈 단어 목록(서버 `lib/search.ts`의 단어와 같은 기준, FR-SRCH-02). */
export function searchTerms(q: string): string[] {
  return q.trim().split(/\s+/).filter((term) => term !== '');
}

/**
 * `text`를 검색어 위치로 자른 조각들. 일치하지 않은 부분은 그대로 남으므로
 * 조각을 이어 붙이면 원문과 같다. 검색어가 없거나 하나도 못 찾으면 조각 하나.
 */
export function splitHighlight(text: string, terms: readonly string[]): HighlightPiece[] {
  const pieces: HighlightPiece[] = [];
  let cursor = 0;
  for (const range of matchRanges(text, terms)) {
    if (range.start > cursor) pieces.push({ text: text.slice(cursor, range.start), hit: false });
    pieces.push({ text: text.slice(range.start, range.end), hit: true });
    cursor = range.end;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), hit: false });
  return pieces;
}

/**
 * 검색어가 나오는 위치(대소문자 무시). 여러 단어를 각각 찾고, 겹치는 범위는 합쳐서
 * 순서대로 돌려준다(겹친 부분을 두 번 강조하지 않는다).
 */
export function matchRanges(text: string, terms: readonly string[]): Range[] {
  if (text === '' || terms.length === 0) return [];

  const haystack = lowerKeepIndexes(text);
  const found: Range[] = [];
  for (const term of new Set(terms.map((term) => lowerKeepIndexes(term)))) {
    if (term === '') continue;
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(term, from);
      if (at < 0) break;
      found.push({ start: at, end: at + term.length });
      from = at + term.length; // 겹쳐 나오는 위치는 세지 않는다(같은 조각을 두 번 강조하지 않는다).
    }
  }
  if (found.length === 0) return [];

  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Range[] = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
      continue;
    }
    merged.push(range);
  }
  return merged;
}

/**
 * 대소문자를 가리지 않는 비교용 문자열. `toLowerCase()`는 몇 문자(İ 등)에서 길이가 바뀌므로
 * 문자 단위로 내리고, 길이가 바뀌는 문자는 원문을 그대로 둔다. 그래야 아래 `indexOf`의 위치가
 * `text`의 인덱스와 어긋나지 않는다( surrogate pair도 한 단위로 그대로 남는다).
 */
function lowerKeepIndexes(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const char = value[i] as string;
    const lowered = char.toLowerCase();
    out += lowered.length === 1 ? lowered : char;
  }
  return out;
}
