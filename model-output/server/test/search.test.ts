import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request, { type Agent } from 'supertest';

import { buildSearch, makeExcerpt, searchTerms } from '../src/lib/search';
import { createTestContext, type TestContext, type TestUser } from './helpers';

/**
 * 목록·검색(05-plan §I-1.6, 03-api §6). 모든 확인은 `GET /api/posts`를 비회원 요청으로 탄다(FR-PERM-01의 `글 목록·검색` 행).
 * 한 테스트의 검색어가 다른 테스트의 글에 닿을 수 있으므로 "내가 만든 id가 결과에 있다/없다"로 확인하고,
 * 개수(`total`)를 정확히 비교할 때는 그 테스트만의 검색어를 쓴다.
 * 기간(FR-SRCH-04)은 `created_at`을 SQL로 고정하고, 성능(NFR-PERF-01)은 SQL 한 문장으로 1만 건을 넣는다.
 */

let ctx: TestContext;
let admin: TestUser;
let adminAgent: Agent;
let member: TestUser;
let memberAgent: Agent;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await ctx.createUser({ displayName: '검색관리자', role: 'admin' });
  adminAgent = await ctx.loginAs(admin);
  member = await ctx.createUser({ displayName: '검색회원' });
  memberAgent = await ctx.loginAs(member);
});

afterAll(async () => {
  await ctx.close();
});

function origin(): string {
  return ctx.config.appOrigin;
}

/** 같은 상위 안의 카테고리 이름은 unique(02-data-model §3)이므로 접미를 넣는다. */
function uniqueName(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

type WriteRole = 'user' | 'admin';
type Category = { id: number; name: string; writeRole: WriteRole };
/** 만든 글의 id만 있으면 확인에 충분하다. 목록에서 보는 항목은 `PostSummary`로 응답에 있다. */
type CreatedPost = { id: number };
type PostSummary = {
  id: number;
  title: string;
  excerpt: string;
  category: { id: number; name: string };
  author: { id: number; displayName: string };
  createdAt: string;
  updatedAt: string;
};
/** 03-api §1의 페이지 응답. */
type Page = { items: PostSummary[]; page: number; size: number; total: number };
type ErrorBody = { error: { code: string; message: string; details?: { path: string; message: string }[] } };

async function newCategory(input: { name: string; parentId?: number; writeRole?: WriteRole }): Promise<Category> {
  const res = await adminAgent
    .post('/api/admin/categories')
    .set('Origin', origin())
    .send({ ...input, name: uniqueName(input.name) });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Category;
}

async function createPost(agent: Agent, categoryId: number, input: { title: string; bodyMd: string }): Promise<CreatedPost> {
  const res = await agent.post('/api/posts').set('Origin', origin()).send({ categoryId, ...input });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as CreatedPost;
}

/** 쿼리는 `URLSearchParams`로 만들어 특수문자(FR-SRCH-08)도 있는 그대로 보낸다. */
async function search(params: Record<string, string> = {}): Promise<{ status: number; body: Page }> {
  const query = new URLSearchParams(params).toString();
  const res = await request(ctx.app).get(`/api/posts?${query}`);
  return { status: res.status, body: res.body as Page };
}

/** 검증 실패(400)를 볼 때만 쿼리를 있는 그대로 쓴다. */
async function searchRaw(query: string): Promise<{ status: number; body: ErrorBody; text: string }> {
  const res = await request(ctx.app).get(`/api/posts?${query}`);
  return { status: res.status, body: res.body as ErrorBody, text: res.text };
}

function idsOf(page: Page): number[] {
  return page.items.map((item) => item.id);
}

function containsIds(page: Page, ids: number[]): boolean {
  return ids.every((id) => idsOf(page).includes(id));
}

function excludesIds(page: Page, ids: number[]): boolean {
  return ids.every((id) => !idsOf(page).includes(id));
}

/** 결과 중에서 관심 있는 id만 순서대로 남긴다(정렬 확인). */
function onlyIds(page: Page, interesting: number[]): number[] {
  return idsOf(page).filter((id) => interesting.includes(id));
}

function excerptOf(page: Page, id: number): string {
  return page.items.find((item) => item.id === id)?.excerpt ?? '';
}

/** 기간 테스트(FR-SRCH-04)가 쓰는 `created_at` 고정. */
async function setCreatedAt(id: number, iso: string): Promise<void> {
  await ctx.pool.query('update posts set created_at = $2::timestamptz where id = $1::bigint', [id, iso]);
}

describe('FR-SRCH-02 한국어 부분 일치 검색', () => {
  let both: CreatedPost; // 제목에 서버 / 본문에 서버·데이터베이스
  let databaseOnly: CreatedPost; // 본문에 데이터베이스만
  let unrelated: CreatedPost;

  beforeAll(async () => {
    const category = await newCategory({ name: '검색02' });
    both = await createPost(memberAgent, category.id, {
      title: '서버 도입기',
      bodyMd: '서버 랙을 교체하고 데이터베이스를 붙였다.',
    });
    databaseOnly = await createPost(memberAgent, category.id, {
      title: '개발 일지',
      bodyMd: '데이터베이스를 새로 넣은 날',
    });
    unrelated = await createPost(memberAgent, category.id, { title: '오늘의 잡담', bodyMd: '다른 이야기만 있다' });
  });

  it('FR-SRCH-02 3글자 이상 단어를 본문에서 찾는다', async () => {
    const res = await search({ q: '데이터베이스' });
    expect(res.status).toBe(200);
    expect(containsIds(res.body, [both.id, databaseOnly.id])).toBe(true);
    expect(excludesIds(res.body, [unrelated.id])).toBe(true);
    expect(res.body.total).toBe(2);
  });

  it('FR-SRCH-02 2글자 검색어 "서버"도 찾는다', async () => {
    const res = await search({ q: '서버' });
    expect(containsIds(res.body, [both.id])).toBe(true);
    expect(excludesIds(res.body, [databaseOnly.id, unrelated.id])).toBe(true);
  });

  it('FR-SRCH-02 단어 일부("데이터")로 긴 단어("데이터베이스")를 찾는다', async () => {
    const res = await search({ q: '데이터' });
    expect(containsIds(res.body, [both.id, databaseOnly.id])).toBe(true);
    expect(excludesIds(res.body, [unrelated.id])).toBe(true);
  });

  it('FR-SRCH-02 공백으로 나눈 두 단어를 모두 포함하는 글만 찾는다(AND)', async () => {
    const bothWords = await search({ q: '서버 데이터' });
    expect(containsIds(bothWords.body, [both.id])).toBe(true);
    expect(excludesIds(bothWords.body, [databaseOnly.id, unrelated.id])).toBe(true);

    const oneMissing = await search({ q: '서버 잡담' });
    expect(oneMissing.status).toBe(200);
    expect(oneMissing.body.total).toBe(0);
    expect(oneMissing.body.items).toEqual([]);
  });

  it('FR-SRCH-02 여섯 단어로 검색하면 여섯 번째 단어가 없는 글은 나오지 않는다', async () => {
    // 03-api §6 1번의 2026-10-25 정정: 단어를 앞의 다섯 개만 자르면 여섯 번째 단어가 없는 글도 나온다.
    const words = ['여섯단어일', '여섯단어이', '여섯단어삼', '여섯단어사', '여섯단어오', '여섯단어육'];
    const category = await newCategory({ name: '검색02여섯' });
    const allSix = await createPost(memberAgent, category.id, {
      title: '여섯 단어를 모두 담은 글',
      bodyMd: `첫 줄\n\n${words.join(' ')} 마지막 줄`,
    });
    const missingLast = await createPost(memberAgent, category.id, {
      title: '다섯 단어만 담은 글',
      bodyMd: words.slice(0, 5).join(' '),
    });

    const six = await search({ q: words.join(' ') });
    expect(six.status).toBe(200);
    expect(six.body.total).toBe(1);
    expect(idsOf(six.body)).toEqual([allSix.id]);
    expect(excludesIds(six.body, [missingLast.id])).toBe(true);

    // 마지막 단어를 검색어에서 빼면 두 글 다 온다(다섯 단어는 다 들어 있다).
    const five = await search({ q: words.slice(0, 5).join(' ') });
    expect(five.body.total).toBe(2);
    expect(containsIds(five.body, [allSix.id, missingLast.id])).toBe(true);
  });

  it('FR-SRCH-02 검색어 없이 목록만 요청하면 기본 페이지(1쪽 20개)로 답한다', async () => {
    const res = await search();
    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
    expect(res.body.size).toBe(20);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
    // FR-POST-01의 최신 순(목록 기본값)
    expect(res.body.items[0]).toBeDefined();
    expect(res.body.items[0]?.title).toBeDefined();
  });
});

describe('FR-SRCH-01 검색 대상(제목+본문 / 제목 / 작성자)', () => {
  let titleHit: CreatedPost; // 제목에만 `파랑단어`
  let bodyHit: CreatedPost; // 본문에만 `초록단어`
  let writer: TestUser;
  let writerPost: CreatedPost; // `작성자노란이`의 글

  beforeAll(async () => {
    const category = await newCategory({ name: '검색01' });
    titleHit = await createPost(memberAgent, category.id, { title: '파랑단어 이야기', bodyMd: '아무 내용 없는 본문' });
    bodyHit = await createPost(memberAgent, category.id, {
      title: '제목에는 없는 단어',
      bodyMd: '초록단어가 본문에만 있다',
    });
    writer = await ctx.createUser({ displayName: '작성자노란이' });
    const writerAgent = await ctx.loginAs(writer);
    // 표시 이름으로만 찾게 글에는 그 이름을 넣지 않는다(FR-SRCH-01의 기본 대상은 제목+본문).
    writerPost = await createPost(writerAgent, category.id, { title: '작성자가 남긴 글', bodyMd: '작성자가 남긴 본문' });
  });

  it('FR-SRCH-01 기본은 제목+본문, `field=title`은 제목만 본다', async () => {
    const inTitle = await search({ q: '파랑단어' });
    expect(containsIds(inTitle.body, [titleHit.id])).toBe(true);
    const titleOnlyField = await search({ q: '파랑단어', field: 'title' });
    expect(containsIds(titleOnlyField.body, [titleHit.id])).toBe(true);

    const inBody = await search({ q: '초록단어' });
    expect(containsIds(inBody.body, [bodyHit.id])).toBe(true);
    const bodyNotInTitle = await search({ q: '초록단어', field: 'title' });
    expect(bodyNotInTitle.body.total).toBe(0);
    expect(excludesIds(bodyNotInTitle.body, [bodyHit.id])).toBe(true);
  });

  it('FR-SRCH-01 `field=author`는 작성자 표시 이름으로 찾고, 기본 검색 대상에 작성자는 없다', async () => {
    const byAuthor = await search({ q: '노란이', field: 'author' });
    expect(byAuthor.status).toBe(200);
    expect(containsIds(byAuthor.body, [writerPost.id])).toBe(true);
    expect(byAuthor.body.total).toBe(1); // 그 작성자의 글만 온다.
    expect(byAuthor.body.items[0]?.author.displayName).toBe(writer.displayName);

    // `field=all`이 보는 대상은 제목+본문뿐이므로 표시 이름은 검색되지 않는다.
    const byAll = await search({ q: '노란이' });
    expect(byAll.body.total).toBe(0);
  });
});

describe('FR-POST-01 최상위 카테고리로 고르면 하위 카테고리의 글도 보인다', () => {
  let top: Category;
  let child: Category;
  let otherTop: Category;
  let inChild: CreatedPost;
  let inTop: CreatedPost;
  let inOther: CreatedPost;

  beforeAll(async () => {
    top = await newCategory({ name: '개발최상위' });
    child = await newCategory({ name: '백엔드하위', parentId: top.id });
    otherTop = await newCategory({ name: '잡담최상위' });
    inChild = await createPost(memberAgent, child.id, { title: '하위포함단어 하위 글', bodyMd: '하위 본문' });
    inTop = await createPost(memberAgent, top.id, { title: '하위포함단어 최상위 글', bodyMd: '최상위 본문' });
    inOther = await createPost(memberAgent, otherTop.id, { title: '하위포함단어 다른 최상위 글', bodyMd: '다른 본문' });
  });

  it('FR-POST-01 최상위로 필터하면 그 하위 카테고리의 글이 함께 온다', async () => {
    const res = await search({ q: '하위포함단어', categoryId: String(top.id) });
    expect(res.status).toBe(200);
    expect(containsIds(res.body, [inChild.id, inTop.id])).toBe(true);
    expect(excludesIds(res.body, [inOther.id])).toBe(true);
    expect(res.body.total).toBe(2);
  });

  it('FR-POST-01 하위로 필터하면 그 카테고리의 글만 온다', async () => {
    const res = await search({ q: '하위포함단어', categoryId: String(child.id) });
    expect(containsIds(res.body, [inChild.id])).toBe(true);
    expect(excludesIds(res.body, [inTop.id, inOther.id])).toBe(true);
    expect(res.body.total).toBe(1);
  });

  it('FR-POST-01 필터가 없으면 다른 카테고리도 모두 온다/없는 카테고리는 빈 결과', async () => {
    const all = await search({ q: '하위포함단어' });
    expect(containsIds(all.body, [inChild.id, inTop.id, inOther.id])).toBe(true);
    expect(all.body.total).toBe(3);

    const missing = await search({ q: '하위포함단어', categoryId: '999999' });
    expect(missing.status).toBe(200);
    expect(missing.body.total).toBe(0);
  });
});

describe('FR-SRCH-04 기간 필터는 KST 날짜로 양 끝을 포함한다', () => {
  /** 2024-03-04 23:59:59 KST → 03-05가 아니다. */
  let beforeMidnight: CreatedPost;
  /** 2024-03-05 00:00:00 KST → 03-05의 첫 순간이라 포함된다. */
  let startOfDay: CreatedPost;
  /** 2024-03-05 23:59:59 KST → 03-05의 마지막이라 포함된다. */
  let endOfDay: CreatedPost;
  /** 2024-03-06 00:00:00 KST → 03-05가 아니다. */
  let nextDay: CreatedPost;

  beforeAll(async () => {
    const category = await newCategory({ name: '검색04' });
    beforeMidnight = await createPost(memberAgent, category.id, { title: '경계기간 하나', bodyMd: '경계기간 본문' });
    startOfDay = await createPost(memberAgent, category.id, { title: '경계기간 둘', bodyMd: '경계기간 본문' });
    endOfDay = await createPost(memberAgent, category.id, { title: '경계기간 셋', bodyMd: '경계기간 본문' });
    nextDay = await createPost(memberAgent, category.id, { title: '경계기간 넷', bodyMd: '경계기간 본문' });

    await setCreatedAt(beforeMidnight.id, '2024-03-04T14:59:59Z'); // 03-04 23:59:59 KST
    await setCreatedAt(startOfDay.id, '2024-03-04T15:00:00Z'); // 03-05 00:00:00 KST
    await setCreatedAt(endOfDay.id, '2024-03-05T14:59:59Z'); // 03-05 23:59:59 KST
    await setCreatedAt(nextDay.id, '2024-03-05T15:00:00Z'); // 03-06 00:00:00 KST
  });

  it('FR-SRCH-04 같은 날로 기간을 정하면 그 날(KST)의 글만 온다', async () => {
    const res = await search({ q: '경계기간', from: '2024-03-05', to: '2024-03-05' });
    expect(res.status).toBe(200);
    expect(containsIds(res.body, [startOfDay.id, endOfDay.id])).toBe(true);
    expect(excludesIds(res.body, [beforeMidnight.id, nextDay.id])).toBe(true);
    expect(res.body.total).toBe(2);
  });

  it('FR-SRCH-04 `from`만/`to`만 있으면 그 끝을 포함해 한쪽으로 열린다', async () => {
    const fromOnly = await search({ q: '경계기간', from: '2024-03-05' });
    expect(containsIds(fromOnly.body, [startOfDay.id, endOfDay.id, nextDay.id])).toBe(true);
    expect(excludesIds(fromOnly.body, [beforeMidnight.id])).toBe(true);

    const toOnly = await search({ q: '경계기간', to: '2024-03-05' });
    expect(containsIds(toOnly.body, [beforeMidnight.id, startOfDay.id, endOfDay.id])).toBe(true);
    expect(excludesIds(toOnly.body, [nextDay.id])).toBe(true);
  });

  it('FR-SRCH-04 시작일이 종료일보다 크면 아무 글도 안 온다', async () => {
    const res = await search({ q: '경계기간', from: '2024-03-06', to: '2024-03-05' });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });
});

describe('FR-POST-06 목록·검색에서 삭제된 글은 빠진다', () => {
  let categoryId: number;
  let kept: CreatedPost;
  let removed: CreatedPost;

  beforeAll(async () => {
    const category = await newCategory({ name: '검색06' });
    categoryId = category.id;
    kept = await createPost(memberAgent, category.id, { title: '삭제검색 남은 글', bodyMd: '삭제검색 본문' });
    removed = await createPost(memberAgent, category.id, { title: '삭제검색 지운 글', bodyMd: '삭제검색 본문' });
  });

  it('FR-POST-06 삭제한 글은 목록과 개수에서 빠진다', async () => {
    const before = await search({ q: '삭제검색' });
    expect(containsIds(before.body, [kept.id, removed.id])).toBe(true);
    expect(before.body.total).toBe(2);

    const deleted = await memberAgent.delete(`/api/posts/${removed.id}`).set('Origin', origin());
    expect(deleted.status).toBe(204);

    const after = await search({ q: '삭제검색' });
    expect(containsIds(after.body, [kept.id])).toBe(true);
    expect(excludesIds(after.body, [removed.id])).toBe(true);
    expect(after.body.total).toBe(1);

    // 카테고리 필터를 함께 써도 삭제된 글이 돌아오지 않는다.
    const filtered = await search({ q: '삭제검색', categoryId: String(categoryId) });
    expect(filtered.body.total).toBe(1);
  });
});

describe('FR-SRCH-08 특수문자가 든 검색어', () => {
  let quote: CreatedPost;
  let parens: CreatedPost;
  let percent: CreatedPost;
  let underscore: CreatedPost;
  let backslash: CreatedPost;

  beforeAll(async () => {
    const category = await newCategory({ name: '검색08' });
    quote = await createPost(memberAgent, category.id, { title: '특수문자 인용 "구문" 실험', bodyMd: '특수문자 본문' });
    parens = await createPost(memberAgent, category.id, { title: '특수문자 괄호 (안) 별 *별*', bodyMd: '특수문자 본문' });
    percent = await createPost(memberAgent, category.id, { title: '비율 100% 완성', bodyMd: '특수문자 본문' });
    underscore = await createPost(memberAgent, category.id, { title: '일부_문자 붙은 제목', bodyMd: '특수문자 본문' });
    backslash = await createPost(memberAgent, category.id, { title: '경로 \\home\\board 경로', bodyMd: '특수문자 본문' });
  });

  it('FR-SRCH-08 `"`, `*`, `(`, `\\`가 든 검색어도 오류 없이 그 문자대로 찾는다', async () => {
    const byQuote = await search({ q: '"구문"' });
    expect(byQuote.status).toBe(200);
    expect(containsIds(byQuote.body, [quote.id])).toBe(true);

    const byParens = await search({ q: '(안)' });
    expect(byParens.status).toBe(200);
    expect(containsIds(byParens.body, [parens.id])).toBe(true);

    const byStar = await search({ q: '*별*' });
    expect(byStar.status).toBe(200);
    expect(containsIds(byStar.body, [parens.id])).toBe(true);

    const byBackslash = await search({ q: '\\home' });
    expect(byBackslash.status).toBe(200);
    expect(containsIds(byBackslash.body, [backslash.id])).toBe(true);
    expect(excludesIds(byBackslash.body, [quote.id, parens.id])).toBe(true);
  });

  it('FR-SRCH-08 `%`, `_`는 LIKE 뜻으로 쓰이지 않아 전체를 찾지 않는다', async () => {
    const byPercent = await search({ q: '100%' });
    expect(containsIds(byPercent.body, [percent.id])).toBe(true);
    expect(excludesIds(byPercent.body, [underscore.id])).toBe(true);

    const percentOnly = await search({ q: '%' });
    expect(percentOnly.status).toBe(200);
    expect(containsIds(percentOnly.body, [percent.id])).toBe(true);
    expect(excludesIds(percentOnly.body, [quote.id, parens.id, underscore.id])).toBe(true);
    // `%`를 그대로 쓴 검색어가 전체 글 수와 같아지지 않는다.
    const all = await search();
    expect(percentOnly.body.total).toBeLessThan(all.body.total);

    const underscoreOnly = await search({ q: '_' });
    expect(underscoreOnly.status).toBe(200);
    expect(containsIds(underscoreOnly.body, [underscore.id])).toBe(true);
    expect(excludesIds(underscoreOnly.body, [percent.id, parens.id])).toBe(true);

    // `_`가 임의의 한 글자로 바뀌었다면 `일부X문자`로도 찾아야 한다.
    const literalUnderscore = await search({ q: '일부X문자' });
    expect(literalUnderscore.body.total).toBe(0);
    expect(excludesIds(literalUnderscore.body, [underscore.id])).toBe(true);
  });
});

describe('FR-SRCH-03 Markdown 기호가 아니라 내용으로 찾는다', () => {
  let markdown: CreatedPost;

  beforeAll(async () => {
    const category = await newCategory({ name: '검색03' });
    markdown = await createPost(memberAgent, category.id, {
      title: '마크다운 시험 글',
      bodyMd: '# 마크다운기호\n\n**강조** 본문 [링크](https://example.com) `코드`\n- 항목',
    });
  });

  it('FR-SRCH-03 기호로 감싼 내용 자체는 찾는다', async () => {
    const byHeading = await search({ q: '마크다운기호' });
    expect(containsIds(byHeading.body, [markdown.id])).toBe(true);
    const byEmphasis = await search({ q: '강조' });
    expect(containsIds(byEmphasis.body, [markdown.id])).toBe(true);
  });

  it('FR-SRCH-03 `#`, `**`, `` ` ``, `[ ]` 같은 기호로는 찾지 않는다', async () => {
    for (const q of ['#', '**', '`코드`', '[링크]']) {
      const res = await search({ q });
      expect(res.status, q).toBe(200);
      expect(res.body.total, q).toBe(0);
      expect(excludesIds(res.body, [markdown.id]), q).toBe(true);
    }
  });

  it('FR-SRCH-03 발췌에도 Markdown 기호가 남지 않는다', async () => {
    const res = await search({ q: '마크다운기호' });
    const excerpt = excerptOf(res.body, markdown.id);
    expect(excerpt).toContain('마크다운기호');
    expect(excerpt).not.toContain('#');
    expect(excerpt).not.toContain('**');
    expect(excerpt).not.toContain('`');
  });
});

describe('FR-SRCH-05 최신순·관련도 순 정렬', () => {
  let titleMatch: CreatedPost; // 제목에 검색어. 먼저 만든다(최신 순에서는 뒤로 밀린다).
  let bodyMatch: CreatedPost; // 본문에만 검색어. 나중에 만든다.

  beforeAll(async () => {
    const category = await newCategory({ name: '검색05' });
    const fiveTimes = '관련도정렬 관련도정렬 관련도정렬 관련도정렬 관련도정렬';
    titleMatch = await createPost(memberAgent, category.id, { title: '관련도정렬 제목 글', bodyMd: fiveTimes });
    bodyMatch = await createPost(memberAgent, category.id, { title: '제목에는 검색어가 없다', bodyMd: fiveTimes });
  });

  it('FR-SRCH-05 기본은 최신 순(나중에 만든 글이 먼저)', async () => {
    const res = await search({ q: '관련도정렬' });
    expect(res.status).toBe(200);
    expect(onlyIds(res.body, [titleMatch.id, bodyMatch.id])).toEqual([bodyMatch.id, titleMatch.id]);
  });

  it('FR-SRCH-05 `sort=relevance`는 제목에 검색어가 있는 글이 본문에만 있는 글보다 먼저', async () => {
    const res = await search({ q: '관련도정렬', sort: 'relevance' });
    expect(res.status).toBe(200);
    expect(onlyIds(res.body, [titleMatch.id, bodyMatch.id])).toEqual([titleMatch.id, bodyMatch.id]);
  });

  it('FR-SRCH-05 검색어가 없거나 `field=author`이면 관련도를 쓰지 않고 최신 순으로 답한다', async () => {
    const withoutQuery = await search({ sort: 'relevance' });
    expect(withoutQuery.status).toBe(200);
    expect(onlyIds(withoutQuery.body, [titleMatch.id, bodyMatch.id])).toEqual([bodyMatch.id, titleMatch.id]);

    const byAuthor = await search({ q: '검색회원', field: 'author', sort: 'relevance' });
    expect(onlyIds(byAuthor.body, [titleMatch.id, bodyMatch.id])).toEqual([bodyMatch.id, titleMatch.id]);
  });
});

describe('03-api §1 페이지 응답과 total', () => {
  const created: CreatedPost[] = [];

  beforeAll(async () => {
    const category = await newCategory({ name: '검색페이지' });
    for (let i = 0; i < 3; i += 1) {
      created.push(await createPost(memberAgent, category.id, { title: `페이지단수 ${i}`, bodyMd: '페이지 본문' }));
    }
  });

  it('`total`은 조건에 맞는 전체 개수이고 `page`·`size`를 같이 주며 쪽을 나눠 준다', async () => {
    const first = await search({ q: '페이지단수', size: '2', page: '1' });
    expect(first.status).toBe(200);
    expect(first.body.page).toBe(1);
    expect(first.body.size).toBe(2);
    expect(first.body.total).toBe(3);
    expect(first.body.items).toHaveLength(2);
    // 03-api §2의 `PostSummary` 항목.
    const item = first.body.items[0];
    expect(item?.id).toEqual(expect.any(Number));
    expect(item?.excerpt).toEqual(expect.any(String));
    expect(item?.category.name).toEqual(expect.any(String));
    expect(item?.author.displayName).toEqual(expect.any(String));
    expect(item && Date.parse(item.createdAt)).not.toBeNaN();

    const second = await search({ q: '페이지단수', size: '2', page: '2' });
    expect(second.body.page).toBe(2);
    expect(second.body.total).toBe(3);
    expect(second.body.items).toHaveLength(1);

    const overlap = idsOf(first.body).filter((id) => idsOf(second.body).includes(id));
    expect(overlap).toEqual([]);
    expect(new Set([...idsOf(first.body), ...idsOf(second.body)]).size).toBe(3);

    const beyond = await search({ q: '페이지단수', size: '2', page: '3' });
    expect(beyond.status).toBe(200);
    expect(beyond.body.items).toEqual([]);
    expect(beyond.body.total).toBe(3);
  });
});

describe('FR-SRCH-06 결과에 본문 발췌를 보인다', () => {
  /** 앞머리가 길어서 검색어 위치까지 잘라야 하는 글. */
  let long: CreatedPost;
  let longBody: string;
  let short: CreatedPost;
  const shortBody = '짧은 본문은 그대로';

  beforeAll(async () => {
    const category = await newCategory({ name: '검색발췌' });
    longBody = `처음부분 ${'가'.repeat(200)} 발췌지점 뒤부분 ${'나'.repeat(200)}`;
    long = await createPost(memberAgent, category.id, { title: '발췌제목단어 시험 글', bodyMd: longBody });
    short = await createPost(memberAgent, category.id, { title: '짧은 발췌 글', bodyMd: shortBody });
  });

  it('FR-SRCH-06 발췌에 검색어가 들어 있다', async () => {
    const res = await search({ q: '발췌지점' });
    const excerpt = excerptOf(res.body, long.id);
    expect(excerpt).toContain('발췌지점');
    // 160자를 앞뒤 `…`로만 늘린다.
    expect(excerpt.length).toBeLessThanOrEqual(162);
    expect(excerpt.startsWith('…')).toBe(true);
  });

  it('FR-SRCH-06 본문에 검색어가 없으면 본문의 앞부분을 주고, 짧은 본문은 그대로 준다', async () => {
    // 검색어가 제목에만 있으면 본문의 앞 160자를 `…`로 잘라 돌려준다.
    const byTitle = await search({ q: '발췌제목단어' });
    expect(byTitle.body.total).toBe(1);
    expect(excerptOf(byTitle.body, long.id)).toBe(`${longBody.slice(0, 160)}…`);

    const byShort = await search({ q: '그대로' });
    expect(containsIds(byShort.body, [short.id])).toBe(true);
    expect(excerptOf(byShort.body, short.id)).toBe(shortBody);
  });
});

describe('lib/search.ts searchTerms 단어 나누기(순수 함수)', () => {
  it('FR-SRCH-02 공백으로 나눈 단어를 모두 쓴다. 개수로 자르지 않는다', () => {
    const six = ['하', '나', '두', '다', '라', '마', '바', '사', '아', '자'];
    expect(searchTerms(six.join(' '))).toEqual(six);
    expect(searchTerms('  여섯   단어      나열  ')).toEqual(['여섯', '단어', '나열']);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms(null)).toEqual([]);
    // `field=author`는 표시 이름 한 덩어리(03-api §6 3번)
    expect(searchTerms('홍 길동', 'author')).toEqual(['홍 길동']);

    // 잘리는 곳이 없어야 WHERE의 단어 조건 수도 검색어 단어 수와 같다.
    const many = Array.from({ length: 12 }, (_unused, i) => `단어${i}`).join(' ');
    // `field=title`은 단어마다 조건 하나이므로 조건 수와 값 수가 단어 수와 같아야 한다(`field=all`은 제목·본문 두 개씩).
    const sql = buildSearch({ q: many, field: 'title' });
    expect(sql.terms).toHaveLength(12);
    expect((sql.where.match(/ilike/g) ?? []).length).toBe(12);
    expect(sql.values).toHaveLength(12);
  });
});

describe('lib/search.ts makeExcerpt 발췌 규칙(순수 함수)', () => {
  const body = `머리 ${'다'.repeat(200)} 검색어 ${'라'.repeat(200)}`;

  it('FR-SRCH-06 검색어 앞 40자부터 160자를 잘라 잘린 쪽에 `…`를 붙인다', () => {
    const excerpt = makeExcerpt(body, ['검색어']);
    expect(excerpt.startsWith('…')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    const cut = excerpt.slice(1, excerpt.length - 1);
    expect(cut).toHaveLength(160);
    expect(cut).toContain('검색어');
    // 검색어 위치의 앞 40자부터 잘라낸다.
    expect(cut.slice(40, 43)).toBe('검색어');
  });

  it('FR-SRCH-06 검색어가 없거나 본문에 없으면 앞 160자만 준다', () => {
    expect(makeExcerpt(body, [])).toBe(`${body.slice(0, 160)}…`);
    expect(makeExcerpt(body, ['없음'])).toBe(`${body.slice(0, 160)}…`);
    expect(makeExcerpt('짧은 본문', [])).toBe('짧은 본문');
    expect(makeExcerpt('짧은 본문', ['본문'])).toBe('짧은 본문');
  });
});

describe('GET /api/posts 쿼리 검증(03-api §5·§6)', () => {
  async function expectBadRequest(query: string, path: string): Promise<void> {
    const res = await searchRaw(query);
    expect(res.status, `${query} → ${res.text}`).toBe(400);
    expect(res.body.error.code, query).toBe('VALIDATION_ERROR');
    const paths = (res.body.error.details ?? []).map((detail) => detail.path);
    expect(paths, `${query} details=${JSON.stringify(res.body.error.details)}`).toContain(path);
  }

  it('범위를 벗어난 파라미터는 400 VALIDATION_ERROR와 `details.path`로 답한다', async () => {
    const cases: [string, string][] = [
      ['field=bogus', 'field'],
      ['sort=hot', 'sort'],
      ['size=51', 'size'],
      ['size=0', 'size'],
      ['page=0', 'page'],
      ['page=1.5', 'page'],
      ['categoryId=0', 'categoryId'],
      ['categoryId=abc', 'categoryId'],
      ['from=2024-02-30', 'from'],
      ['from=2024-13-01', 'from'],
      ['to=03-05-2024', 'to'],
    ];
    for (const [query, path] of cases) await expectBadRequest(query, path);
  });

  it('경계 값(검색어 100자, 페이지 크기 50, 실재하는 날짜)은 받아들인다', async () => {
    const bigSize = await search({ size: '50' });
    expect(bigSize.status).toBe(200);
    expect(bigSize.body.size).toBe(50);

    const longQuery = await search({ q: '가'.repeat(100) });
    expect(longQuery.status).toBe(200);

    const dates = await search({ from: '2024-02-29', to: '2024-12-31' });
    expect(dates.status).toBe(200);

    const tooLong = await searchRaw(`q=${encodeURIComponent('가'.repeat(101))}`);
    expect(tooLong.status).toBe(400);
    expect((tooLong.body.error.details ?? []).map((detail) => detail.path)).toContain('q');
  });
});

describe('NFR-PERF-01 글 1만 건에서 목록·검색이 300ms 이내', () => {
  const MAX_MS = 300;

  /** 같은 질문을 한 번 데운 뒤의 시간을 재한다(첫 요청의 초기화 비용을 빼기 위함이다). */
  async function timed(query: string): Promise<number> {
    await request(ctx.app).get(`/api/posts?${query}`);
    const started = performance.now();
    const res = await request(ctx.app).get(`/api/posts?${query}`);
    const elapsed = performance.now() - started;
    expect(res.status, `${query} → ${res.text}`).toBe(200);
    return elapsed;
  }

  beforeAll(async () => {
    const category = await newCategory({ name: '성능' });
    // 기술서(05-plan §I-1.6)에 적힌 대로 한 문장으로 1만 건을 넣는다.
    await ctx.pool.query(
      `insert into posts (category_id, author_id, title, body_md, body_text, created_at)
       select $1::bigint, $2::bigint,
              '성능글 ' || lpad(g::text, 5, '0'),
              '성능시험 본문 ' || lpad(g::text, 5, '0'),
              '성능시험 본문 ' || lpad(g::text, 5, '0'),
              timestamptz '2020-01-01T00:00:00Z' + (g || ' minute')::interval
         from generate_series(1, 10000) g`,
      [category.id, member.id],
    );
    // 한 글에만 들어 있는 검색어(trigram 인덱스를 타는 3글자 이상)를 만든다.
    await ctx.pool.query(
      `update posts set body_md = body_md || ' 희귀단어', body_text = body_text || ' 희귀단어'
        where category_id = $1::bigint and title = '성능글 05000'`,
      [category.id],
    );
    // 운영 중인 DB와 같이 두어 실행 계획이 통계 값을 보게 한다.
    await ctx.pool.query('analyze posts');
  });

  it('NFR-PERF-01 글 1만 건에서 목록과 검색 응답이 300ms 안에 온다', async () => {
    const counted = await ctx.pool.query('select count(*)::int as n from posts');
    const rows = (counted.rows[0] as { n: number }).n;
    expect(rows).toBeGreaterThanOrEqual(10_000);

    // 글이 많아도 기준은 같다: 한 글에만 들어 있는 검색어는 그 글 하나만 찾는다.
    const rare = await search({ q: '희귀단어' });
    expect(rare.body.total).toBe(1);
    expect(rare.body.items[0]?.title).toBe('성능글 05000');

    const cases: [string, string][] = [
      ['목록(검색어 없음)', ''],
      ['모두에 들어 있는 단어', 'q=성능시험'],
      ['한 글에만 들어 있는 단어', 'q=희귀단어'],
      ['관련도 순', 'q=성능시험&sort=relevance'],
      ['제목만 검색', 'q=성능글&field=title'],
    ];
    const timings: string[] = [];
    for (const [label, query] of cases) {
      const elapsed = await timed(query);
      timings.push(`${label} ${elapsed.toFixed(1)}ms`);
      expect(elapsed, `${label}: ${query}`).toBeLessThan(MAX_MS);
    }
    console.log(`NFR-PERF-01 (글 ${rows}건) ${timings.join(' / ')}`);
  });
});
