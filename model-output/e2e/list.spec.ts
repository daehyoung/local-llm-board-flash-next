import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import {
  clickDrawerCategory,
  clickPageNumber,
  closeE2ePool,
  chooseOption,
  E2E_CATEGORIES,
  E2E_POSTS,
  E2E_USERS,
  excerptOf,
  expectNoHorizontalOverflow,
  field,
  listRows,
  mainArea,
  pageTitle,
  rowOf,
  rowTitle,
  searchBy,
  selectOf,
  urlQuery,
  waitPostsLoaded,
} from './helpers';

/**
 * 목록·검색 화면 e2e(`docs/manual-test.md`의 I-2.2 항목을 옮긴 것 — 05-plan I-2.5).
 * 목록 20개·쪽 나누기, 검색 조건과 URL(FR-SRCH-07), 발췌·강조(FR-SRCH-06), 카테고리·기간·정렬, 360px.
 */

test.afterAll(closeE2ePool);

/** 목록 화면의 알림(서버 오류가 떴는지 확인하는 데 쓴다). */
function alertBox(page: Page) {
  return mainArea(page).locator('.v-alert');
}

/** 첫 번째 행의 제목. 행이 바뀔 가능성을 기다려야 하므로 `toContainText`로 본다. */
function firstRow(page: Page) {
  return listRows(page).first();
}

/** 목록에서 검색어·대상·정렬을 정해 확정한 뒤 결과를 기다린다. */
async function applySearch(
  page: Page,
  input: { q?: string; field?: '전체' | '제목' | '작성자'; sort?: '최신순' | '관련도순'; from?: string; to?: string },
): Promise<void> {
  if (input.field !== undefined) await chooseOption(page, mainArea(page), '대상', input.field);
  if (input.sort !== undefined) await chooseOption(page, mainArea(page), '정렬', input.sort);
  if (input.from !== undefined) await field(page, 'from').fill(input.from);
  if (input.to !== undefined) await field(page, 'to').fill(input.to);
  if (input.q !== undefined) {
    await searchBy(page, input.q);
    return;
  }
  await waitPostsLoaded(page, async () => {
    await mainArea(page).getByRole('button', { name: '검색' }).click();
  });
}

test.describe('목록과 쪽 나누기', () => {
  test('FR-POST-01 목록은 최신순 20개, 두 번째 쪽으로 넘어간다', async ({ page }) => {
    await page.goto('/');

    // 글이 20개보다 많으므로 첫 쪽은 20개다(서버 기본 쪽 크기).
    await expect(listRows(page)).toHaveCount(20);
    // 행마다 작성자가 한국 시간으로 표시된다(utils/date.ts의 formatKst).
    await expect(listRows(page).first().getByText(/\d{4}\. \d{1,2}\. \d{1,2}\./)).toBeVisible();

    // 21개인 조건으로 찾으면 20개 + 1개가 된다.
    await searchBy(page, E2E_POSTS.pagePrefix);
    await expect(listRows(page)).toHaveCount(20);
    await expect(rowOf(page, pageTitle(21))).toBeVisible();
    await expect(rowTitle(page, pageTitle(21))).toHaveText(pageTitle(21)); // 행을 문구로 골라도 제목이 정확히 같다
    await expect(rowOf(page, pageTitle(1))).toHaveCount(0);

    await clickPageNumber(page, 2);
    await expect(page).toHaveURL(/page=2/);
    await expect(listRows(page)).toHaveCount(1);
    await expect(rowOf(page, pageTitle(1))).toBeVisible();
  });

  test('FR-POST-02 목록 행을 누르면 상세로 간다', async ({ page }) => {
    await page.goto('/');
    await searchBy(page, E2E_POSTS.server);

    await rowOf(page, E2E_POSTS.server).click();
    await expect(page).toHaveURL(/\/posts\/\d+$/);
    await expect(mainArea(page).locator('h1')).toHaveText(E2E_POSTS.server);
  });
});

test.describe('검색', () => {
  test('FR-SRCH-02 2글자와 부분 일치 검색', async ({ page }) => {
    await page.goto('/');

    await searchBy(page, '서버');
    await expect(rowOf(page, E2E_POSTS.server)).toBeVisible();

    await searchBy(page, '데이터');
    await expect(rowOf(page, E2E_POSTS.database)).toBeVisible();
  });

  test('FR-SRCH-02 여러 단어를 모두 포함한 글만 찾는다', async ({ page }) => {
    await page.goto('/');
    await searchBy(page, '사과 당근');

    await expect(rowOf(page, E2E_POSTS.fruits)).toBeVisible();
    await expect(listRows(page)).toHaveCount(1);
  });

  test('FR-SRCH-01 검색 대상은 제목과 작성자', async ({ page }) => {
    await page.goto('/');

    // 제목에 있는 문구이므로 제목 대상으로는 찾아진다.
    await applySearch(page, { q: '작성자 확인', field: '제목' });
    await expect(rowOf(page, E2E_POSTS.author)).toBeVisible();

    // 본문에 있는 작성자 이름은 제목 대상에서 찾지 못한다.
    await applySearch(page, { q: E2E_USERS.userB.displayName, field: '제목' });
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();

    // 작성자 대상은 표시 이름으로 찾는다.
    await applySearch(page, { q: E2E_USERS.userB.displayName, field: '작성자' });
    await expect(rowOf(page, E2E_POSTS.author)).toBeVisible();
  });

  test('FR-SRCH-03 마크다운 기호로는 찾지 않는다', async ({ page }) => {
    await page.goto('/');

    await searchBy(page, '**');
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();

    await searchBy(page, '굵게');
    await expect(rowOf(page, E2E_POSTS.markdown)).toBeVisible();
  });

  test('FR-SRCH-08 특수문자 검색어는 그 문자 그대로다', async ({ page }) => {
    await page.goto('/');

    for (const q of ['"', '*', '(', '_', 'a.*b']) {
      await searchBy(page, q);
      await expect(rowOf(page, E2E_POSTS.special), `검색어 ${q}로 그 글이 찾아져야 합니다`).toBeVisible();
    }

    // LIKE 와일드카드로 동작하지 않는다(`%` 하나로 모든 글이 검색되지 않는다).
    await searchBy(page, '%');
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();
  });

  test('FR-SRCH-06 발췌는 검색어 주변을 보여 주고 검색어는 강조한다', async ({ page }) => {
    await page.goto('/');

    // 제목에 없는 단어로 찾으면 발췌만 검색어를 포함한다. 발췌가 잘린 자리에는 `…`가 있다.
    await searchBy(page, '강조단어');
    await expect(excerptOf(page, E2E_POSTS.excerpt)).toContainText('강조단어');
    await expect(excerptOf(page, E2E_POSTS.excerpt)).toContainText('…');
    await expect(rowOf(page, E2E_POSTS.excerpt).locator('mark')).toHaveCount(1);

    // 제목과 발췌에 모두 나오는 단어는 두 곳에 강조가 들어간다.
    await searchBy(page, '서버');
    await expect(rowOf(page, E2E_POSTS.server).locator('mark')).toHaveCount(2);
  });

  test('FR-SRCH-05 정렬은 관련도순과 최신순이 다르다', async ({ page }) => {
    await page.goto('/');

    // 관련도순: 제목에 검색어가 있고 본문에 많이 나오는 글이 먼저다.
    await applySearch(page, { q: '관련도', sort: '관련도순' });
    await expect(page).toHaveURL(/sort=relevance/);
    await expect(firstRow(page)).toContainText(E2E_POSTS.relevanceHigh);

    // 최신순: 나중에 작성된 글이 먼저다(준비 순서는 높은 글 → 낮은 글 순서다).
    await applySearch(page, { sort: '최신순' });
    await expect(page).not.toHaveURL(/sort=/);
    await expect(firstRow(page)).toContainText(E2E_POSTS.relevanceLow);
  });
});

test.describe('필터와 주소', () => {
  test('FR-SRCH-04 카테고리는 하위까지 포함한다', async ({ page }) => {
    await page.goto('/');

    // 서랍에서 최상위를 고르면 하위 카테고리의 글도 함께 보인다.
    await clickDrawerCategory(page, E2E_CATEGORIES.qa);
    await expect(page).toHaveURL(/categoryId=\d+/);
    await expect(listRows(page)).toHaveCount(2);
    await expect(rowOf(page, E2E_POSTS.qaPost)).toBeVisible();
    await expect(rowOf(page, E2E_POSTS.database)).toBeVisible();

    // 하위를 고르면 그 하위 글만 보인다.
    await clickDrawerCategory(page, E2E_CATEGORIES.backend);
    await expect(listRows(page)).toHaveCount(1);
    await expect(rowOf(page, E2E_POSTS.database)).toBeVisible();

    // [전체]를 누르면 필터가 없어진다(다시 전체 목록 첫 쪽 20개).
    await clickDrawerCategory(page, '전체');
    await expect(page).not.toHaveURL(/categoryId=/);
    await expect(listRows(page)).toHaveCount(20);
  });

  test('FR-SRCH-04 기간은 양 끝 날짜를 포함한다', async ({ page }) => {
    await page.goto('/');

    // 시작일과 종료일이 같은 날이어도 그날의 글이 찾아진다.
    await applySearch(page, { q: '기간 테스트', from: '2020-01-01', to: '2020-01-01' });
    await expect(rowOf(page, E2E_POSTS.oldPost)).toBeVisible();
    await expect(listRows(page)).toHaveCount(1);

    // 시작일이 종료일보다 크면 아무 글도 안 온다.
    await applySearch(page, { from: '2020-01-02', to: '2020-01-01' });
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();
  });

  test('FR-SRCH-07 주소에 조건을 남기고 그대로 다시 연다', async ({ page, context }) => {
    await page.goto('/');
    await searchBy(page, E2E_POSTS.server);
    await clickDrawerCategory(page, E2E_CATEGORIES.chat);
    await applySearch(page, { field: '제목', sort: '관련도순' });

    const shared = page.url();
    const second = await context.newPage();
    await second.goto(shared);

    // 새 화면에 조건이 채워지고 같은 결과가 나온다.
    await expect(field(second, 'q')).toHaveValue(E2E_POSTS.server);
    await expect(selectOf(mainArea(second), '대상')).toContainText('제목');
    await expect(selectOf(mainArea(second), '정렬')).toContainText('관련도순');
    await expect(second).toHaveURL(/categoryId=\d+/);
    await expect(second).toHaveURL(/field=title/);
    await expect(rowOf(second, E2E_POSTS.server)).toBeVisible();

    await second.close();
  });

  test('FR-SRCH-07 상세에서 뒤로 가면 같은 조건·같은 결과', async ({ page }) => {
    await page.goto('/');
    await searchBy(page, E2E_POSTS.server);
    await rowOf(page, E2E_POSTS.server).click();
    await expect(mainArea(page).locator('h1')).toHaveText(E2E_POSTS.server);

    await page.goBack();
    await expect(page).toHaveURL(/q=/);
    await expect(field(page, 'q')).toHaveValue(E2E_POSTS.server);
    await expect(rowOf(page, E2E_POSTS.server)).toBeVisible();
  });

  test('FR-SRCH-07 초기화를 누르면 칸과 주소가 돌아간다', async ({ page }) => {
    await page.goto('/');
    await applySearch(page, { q: '서버', field: '제목', from: '2020-01-01' });
    await expect(page).toHaveURL(/q=/);

    await mainArea(page).getByRole('button', { name: '초기화' }).click();
    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(field(page, 'q')).toHaveValue('');
    await expect(field(page, 'from')).toHaveValue('');
    await expect(listRows(page)).toHaveCount(20);
  });

  test('FR-SRCH-04·FR-SRCH-07 카테고리를 고르면 남은 조건은 남는다', async ({ page }) => {
    await page.goto('/');
    await searchBy(page, '기간');
    await clickDrawerCategory(page, E2E_CATEGORIES.chat);

    // 검색어·카테고리가 같이 남고 페이지는 1로 돌아간다(URL에 쪽 번호를 남기지 않는다).
    await expect.poll(() => urlQuery(page).get('q')).toBe('기간');
    await expect.poll(() => urlQuery(page).get('categoryId')).toBeTruthy();
    await expect(page).not.toHaveURL(/page=/);
    // 검색어 입력 칸에도 조건이 남아 있다.
    await expect(field(page, 'q')).toHaveValue('기간');
  });

  test('FR-SRCH-01·FR-SRCH-04 이상한 값이 든 주소는 기본값 목록으로 본다', async ({ page }) => {
    const long = '가'.repeat(120);
    await page.goto(`/?page=abc&field=zzz&categoryId=-1&sort=xx&q=${long}`);

    // 손으로 고친 값이 서버 400을 만들지 않는다 → 빨간 알림이 없고 목록이 그려진다.
    await expect(alertBox(page)).toHaveCount(0);
    // 100자를 넘는 검색어는 잘려 입력 칸과 결과에 반영된다(잘린 검색어는 맞는 글이 없어 목록은 비어 있다).
    await expect(field(page, 'q')).toHaveValue(long.slice(0, 100));
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();
  });
});

test.describe('작은 화면', () => {
  test('작은 화면 @narrow — 목록 화면이 가로로 넘치지 않는다', async ({ page }) => {
    await page.goto('/');
    await searchBy(page, '서버');

    await expect(rowOf(page, E2E_POSTS.server)).toBeVisible();
    await expect(mainArea(page).getByRole('button', { name: '검색' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
