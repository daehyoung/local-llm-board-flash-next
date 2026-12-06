/**
 * 검색(03-api §6)의 순수 함수 두 개: `buildSearch`(SQL 조각·값·정렬)와 `makeExcerpt`(발췌).
 * SQL 조각을 여기서 만들고 값은 모두 `$n` 파라미터로만 넘긴다(FR-SRCH-08: 검색어 문자가 SQL 문장에 그대로 들어가지 않는다).
 * `repositories/posts.ts`의 `searchPosts`가 이 조각을 실행한다.
 *
 * `buildSearch`가 만드는 조건은 별칭 `p`(posts), `c`(categories), `u`(작성자)를 전제로 한다.
 */

export type SearchField = 'all' | 'title' | 'author';
export type SearchSort = 'latest' | 'relevance';

/** 03-api §6의 파라미터 표. 라우트에서 zod로 검증된 값만 들어온다. */
export type SearchParams = {
  q?: string | null;
  field?: SearchField;
  /** 필터의 기준 카테고리. 최상이면 그 하위 id를 `childIds`로 같이 준다(FR-POST-01). */
  categoryId?: number | null;
  /** `YYYY-MM-DD`(KST 날짜, 양 끝 포함, FR-SRCH-04). */
  from?: string | null;
  to?: string | null;
  sort?: SearchSort;
  page?: number;
  size?: number;
};

export type SearchSQL = {
  /** `where` 뒤에 오는 조건식들(` and `로 묶음, 항상 삭제되지 않은 글 조건 포함). */
  where: string;
  /** WHERE에 쓴 값 순서 그대로의 파라미터 배열. `total`을 세는 query도 이 값만 쓴다(03-api §6 6번). */
  values: unknown[];
  /** ORDER BY에 쓴 값. 목록 query에서 `values` 다음에 붙인다(번호는 `values` 다음부터 계속 센다). */
  orderValues: unknown[];
  /** `order by` 포함 문자열. */
  orderBy: string;
  /** 발췌(`makeExcerpt`)이 쓰는 검색어 목록. */
  terms: string[];
  page: number;
  size: number;
};

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

/** FR-SRCH-06: 검색어가 나오는 위치의 앞 40자부터 160자. */
const EXCERPT_LEAD = 40;
const EXCERPT_LENGTH = 160;
/** FR-SRCH-04: 기간은 한국 시간(UTC+9) 날짜. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** LIKE에서 뜻이 바뀌어야 하는 문자(`\`, `%`, `_`)를 `\`로 묶는다(FR-SRCH-08). */
function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** 값 하나로 `%단어%` 패턴을 만든다. 조건은 항상 `ilike $n escape '\'`. */
export function likePattern(word: string): string {
  return `%${escapeLike(word)}%`;
}

/**
 * 검색어를 단어로 나눈다(FR-SRCH-02). **단어 수를 자르지 않는다**(03-api §6 1번의 2026-10-25 정정).
 * 앞의 몇 개만 쓰면 그 뒤 단어가 없는 글도 나오므로 FR-SRCH-02("모두 들어 있는 글만")와 어긋난다.
 * `q`는 라우트에서 100자 이하로 검증된 값이라 단어 수도 그 안에 있다.
 * `field=author`는 표시 이름 전체를 대상으로 하므로 공백으로 나누지 않은 한 덩어리를 쓴다(03-api §6 3번).
 */
export function searchTerms(q: string | null | undefined, field: SearchField = 'all'): string[] {
  const trimmed = (q ?? '').trim();
  if (trimmed === '') return [];
  if (field === 'author') return [trimmed];
  return trimmed.split(/\s+/);
}

function utcDaysSinceEpoch(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day);
}

/**
 * `YYYY-MM-DD`(KST 날짜)을 그 날 00:00 KST에 해당하는 순간으로 바꾼다(프록시: 전날 15:00 UTC).
 * 형식이 틀리거나 달·날짜가 실재하지 않으면 null. `offsetDays`는 다음 날 00:00 KST 같은 값에 쓴다.
 */
export function parseKstDate(value: string, offsetDays = 0): Date | null {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  // 그 달의 마지막 날(다음 달 1일의 하루 앞)까지가 유효한 날짜다.
  const lastDay = new Date(utcDaysSinceEpoch(year, month + 1, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > lastDay) return null;

  const utcMidnight = utcDaysSinceEpoch(year, month, day + offsetDays);
  if (Number.isNaN(utcMidnight)) return null;
  return new Date(utcMidnight - KST_OFFSET_MS);
}

/**
 * 단어 점수(03-api §6 5번): 제목에 있으면 3점, 본문 등장 횟수는 최대 10점.
 * `replace`는 대소문자를 가리므로 본문과 단어를 모두 소문자로 만든다.
 */
function scoreExpression(term: string, add: (value: unknown) => string): string {
  const pattern = add(likePattern(term));
  const lower = add(term.toLowerCase());
  // 값에는 `::text`로 타입을 적어둔다(pg가 파라미터 타입을 스스로 정하지 못하면 쿼리가 실패한다).
  return (
    `(case when p.title ilike ${pattern} escape '\\' then 3 else 0 end` +
    ` + least(10, (length(lower(p.body_text)) - length(replace(lower(p.body_text), ${lower}::text, ''))) / length(${lower}::text)))`
  );
}

/**
 * 목록과 `total`이 같이 쓰는 WHERE 조각·값 배열·ORDER BY를 만든다(03-api §6).
 * `childIds`는 `params.categoryId`의 바로 아래 하위 id(FR-POST-01). 필터가 없으면 조건을 붙이지 않는다.
 */
export function buildSearch(params: SearchParams, childIds: number[] = []): SearchSQL {
  const values: unknown[] = [];
  const orderValues: unknown[] = [];
  // 번호는 WHERE → ORDER BY → `limit`/`offset` 순으로 계속 붙인다(실행하는 쪽이 그 순서로 값을 넘긴다).
  let index = 0;
  const add = (value: unknown): string => {
    values.push(value);
    index += 1;
    return `$${index}`;
  };
  const addOrder = (value: unknown): string => {
    orderValues.push(value);
    index += 1;
    return `$${index}`;
  };

  const field: SearchField = params.field ?? 'all';
  const sort: SearchSort = params.sort ?? 'latest';
  const page = params.page ?? 1;
  const size = params.size ?? DEFAULT_PAGE_SIZE;
  const terms = searchTerms(params.q, field);

  // 4번: 목록·검색·상세는 항상 삭제되지 않은 글만 본다(02-data-model §4).
  const conditions: string[] = ['p.deleted_at is null'];

  // 1~3번: 단어는 모두 AND, `field`가 볼 대상만 바꾼다.
  for (const term of terms) {
    const pattern = add(likePattern(term));
    if (field === 'title') {
      conditions.push(`p.title ilike ${pattern} escape '\\'`);
    } else if (field === 'author') {
      conditions.push(`u.display_name ilike ${pattern} escape '\\'`);
    } else {
      conditions.push(`(p.title ilike ${pattern} escape '\\' or p.body_text ilike ${pattern} escape '\\')`);
    }
  }

  if (params.categoryId !== undefined && params.categoryId !== null) {
    const ids = [params.categoryId, ...childIds.filter((id) => id !== params.categoryId)];
    conditions.push(`p.category_id = any(${add(ids)}::bigint[])`);
  }

  // 4번: 기간은 KST 날짜 양 끝 포함 → `[from 00:00 KST, to 다음 날 00:00 KST)`.
  if (params.from !== undefined && params.from !== null) {
    const start = parseKstDate(params.from);
    if (start === null) throw new Error(`시작 날짜 형식이 올바르지 않습니다: ${params.from}`);
    conditions.push(`p.created_at >= ${add(start)}`);
  }
  if (params.to !== undefined && params.to !== null) {
    const end = parseKstDate(params.to, 1);
    if (end === null) throw new Error(`종료 날짜 형식이 올바르지 않습니다: ${params.to}`);
    conditions.push(`p.created_at < ${add(end)}`);
  }

  // 5번: 관련도 순은 `q`가 있고 작성자 검색이 아닐 때만. 동점은 최신 순.
  if (sort === 'relevance' && terms.length > 0 && field !== 'author') {
    const scores = terms.map((term) => scoreExpression(term, addOrder)).join(' + ');
    return {
      where: conditions.join(' and '),
      values,
      orderValues,
      orderBy: `order by (${scores}) desc, p.created_at desc, p.id desc`,
      terms,
      page,
      size,
    };
  }

  return {
    where: conditions.join(' and '),
    values,
    orderValues,
    orderBy: 'order by p.created_at desc, p.id desc',
    terms,
    page,
    size,
  };
}

/**
 * 발췌(FR-SRCH-06). 첫 검색어가 처음 나오는 위치의 앞 40자부터 160자를 잘라 주고,
 * 잘린 쪽(앞뒤 각각)에 `…`를 붙인다. 검색어가 없거나 본문에서 못 찾으면 앞 160자.
 * 대상은 `body_text`(검색용 평문)이므로 발췌에도 Markdown 기호가 없다(FR-SRCH-03).
 */
export function makeExcerpt(bodyText: string, terms: string[]): string {
  const first = terms[0];
  let start = 0;
  if (first !== undefined) {
    const found = bodyText.toLowerCase().indexOf(first.toLowerCase());
    if (found > 0) start = Math.max(0, found - EXCERPT_LEAD);
  }

  const cut = bodyText.slice(start, start + EXCERPT_LENGTH);
  const prefix = start > 0 ? '…' : '';
  const suffix = start + EXCERPT_LENGTH < bodyText.length ? '…' : '';
  return `${prefix}${cut}${suffix}`;
}
