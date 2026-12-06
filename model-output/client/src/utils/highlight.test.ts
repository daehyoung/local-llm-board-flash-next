import { describe, expect, it } from 'vitest';

import { matchRanges, searchTerms, splitHighlight } from './highlight';

/** 조각을 이어 붙이면 원문과 같아야 한다(강조로 글자가 빠지거나 늘면 안 된다). */
function join(text: string, terms: readonly string[]): string {
  return splitHighlight(text, terms)
    .map((piece) => piece.text)
    .join('');
}

function hits(text: string, terms: readonly string[]): string[] {
  return splitHighlight(text, terms)
    .filter((piece) => piece.hit)
    .map((piece) => piece.text);
}

describe('splitHighlight (FR-SRCH-06 검색어 강조)', () => {
  it('FR-SRCH-06 대소문자가 달라도 같은 문자로 찾는다', () => {
    expect(hits('Board Server 로그인을 Board', ['board'])).toEqual(['Board', 'Board']);
    expect(hits('SERVER', ['server'])).toEqual(['SERVER']);
    expect(hits('서버', ['서버'])).toEqual(['서버']);
    expect(join('Board Server', ['board'])).toBe('Board Server');
  });

  it('FR-SRCH-02 공백으로 나눈 여러 단어를 모두 강조한다', () => {
    expect(hits('서버 도입 후 서버 안정화', ['서버', '안정화'])).toEqual(['서버', '서버', '안정화']);
    // 단어 하나만 들어 있어도 그 단어는 강조된다(검색 결과의 강조 기준).
    expect(hits('서버 도입', ['서버', '없음'])).toEqual(['서버']);
    expect(join('서버 도입 후 서버 안정화', ['서버', '안정화'])).toBe('서버 도입 후 서버 안정화');
  });

  it('FR-SRCH-08 정규식·LIKE 특수문자가 든 검색어도 그 문자 그대로 찾는다', () => {
    const text = 'a.*b (x) %_% "quote" a+b [ ]';
    expect(hits(text, ['a.*b'])).toEqual(['a.*b']);
    expect(hits(text, ['(x)'])).toEqual(['(x)']);
    expect(hits(text, ['%_%'])).toEqual(['%_%']);
    expect(hits(text, ['"quote"'])).toEqual(['"quote"']);
    expect(hits(text, ['+'])).toEqual(['+']);
    // 정규식으로 해석하면 안 된다: `a.*b`는 `ab`를 찾지 못하고, `*`는 단독으로 쓰이지 않는다.
    expect(hits('ab * cd', ['a.*b'])).toEqual([]);
    expect(hits('ab * cd', ['*'])).toEqual(['*']);
    expect(join(text, ['+'])).toBe(text);
  });

  it('FR-SRCH-06 일치하는 것이 없으면 글 전체가 강조되지 않은 조각 하나다', () => {
    expect(splitHighlight('검색 결과가 없습니다', ['없슴'])).toEqual([{ text: '검색 결과가 없습니다', hit: false }]);
    expect(splitHighlight('', ['없음'])).toEqual([]);
    expect(hits('아무 글', [''])).toEqual([]);
    expect(hits('아무 글', [])).toEqual([]);
    expect(matchRanges('아무 글', [])).toEqual([]);
  });

  it('FR-SRCH-06 겹치거나 이어지는 검색어는 같은 자리를 한 번만 강조한다', () => {
    // 겹침: 긴 단어가 짧은 단어를 삼킨다.
    expect(hits('데이터베이스', ['데이터', '데이터베'])).toEqual(['데이터베']);
    // 이어짐: 조각 두 개를 붙여 한 `<mark>`로 만든다.
    expect(hits('데이터베이스', ['데이터', '베이스'])).toEqual(['데이터베이스']);
    expect(join('데이터베이스', ['데이터', '베이스'])).toBe('데이터베이스');
    // 순서가 뒤집혀도(짧은 단어를 뒤에 적어도) 같은 조각이다.
    expect(hits('서버서버', ['서버'])).toEqual(['서버서버']);
  });

  it('FR-SRCH-02 강조할 단어는 검색어를 공백으로 나눈 값과 같다', () => {
    expect(searchTerms('  서버   데이터  ')).toEqual(['서버', '데이터']);
    expect(searchTerms('   ')).toEqual([]);
    expect(hits('서버 데이터', searchTerms('서버 데이터'))).toEqual(['서버', '데이터']);
  });
});
