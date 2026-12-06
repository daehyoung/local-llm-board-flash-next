import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import {
  chooseOption,
  closeE2ePool,
  createTestPost,
  dialogOf,
  detailTitle,
  E2E_CATEGORIES,
  E2E_POSTS,
  E2E_USERS,
  expectNoHorizontalOverflow,
  expectNotify,
  login,
  logout,
  mainArea,
  openPost,
  searchBy,
} from './helpers';

/**
 * 상세 화면 e2e(`docs/manual-test.md`의 I-2.2 항목을 옮긴 것 — 05-plan I-2.5).
 * 상세 항목과 수정일 표시 조건(FR-POST-02), 권한별 버튼(FR-PERM-06), 삭제 확인(FR-POST-06),
 * 관리자의 삭제·분류 변경(FR-PERM-03·04), 없는 글 주소, 360px.
 */

test.afterAll(closeE2ePool);

/** 상세 화면의 동작 버튼(본문 안에 있는 같은 문단을 잡지 않게 본문 범위에서 찾는다). */
function actionButton(page: Page, name: string) {
  return mainArea(page).getByRole('button', { name, exact: true });
}

/**
 * 상세가 **뜨는 것을 먼저 확인한 뒤** 동작 버튼이 없다고 본다.
 * 상세 로드가 실패하면(404 등) 버튼도 없으므로, 문구 확인 없이 개수만 세면 아무 글에서나 통과한다(I-2.5 변형 확인에서 실제로 이렇게 갈렸다).
 */
async function expectPostShownWithoutActions(page: Page, title: string): Promise<void> {
  await expect(detailTitle(page)).toHaveText(title);
  await expect(actionButton(page, '수정')).toHaveCount(0);
  await expect(actionButton(page, '삭제')).toHaveCount(0);
  await expect(actionButton(page, '분류 변경')).toHaveCount(0);
}

test.describe('상세 항목', () => {
  test('FR-POST-02 상세 항목과 수정일은 수정한 글에만 보인다', async ({ page }) => {
    await openPost(page, E2E_POSTS.untouched);

    await expect(detailTitle(page)).toHaveText(E2E_POSTS.untouched);
    // 카테고리 칩, 작성자 표시 이름, 작성일.
    await expect(mainArea(page).getByText(E2E_CATEGORIES.chat, { exact: true })).toBeVisible();
    await expect(mainArea(page).getByText(E2E_USERS.userB.displayName, { exact: true })).toBeVisible();
    await expect(mainArea(page).getByText('작성일', { exact: false })).toBeVisible();
    // 수정하지 않은 글에는 수정일이 없다.
    await expect(mainArea(page).getByText('수정일', { exact: false })).toHaveCount(0);

    // 한 번 수정한 글에는 수정일이 추가된다(준비할 때 작성일과 수정일을 1시간 떨어 놓았다).
    await openPost(page, E2E_POSTS.edited);
    await expect(mainArea(page).getByText('수정일', { exact: false })).toBeVisible();
  });
});

test.describe('권한별 버튼', () => {
  test('FR-PERM-06 상세 동작 버튼은 서버가 준 권한대로 보인다', async ({ page }) => {
    const ownTitle = '권한 버튼 확인 글';
    const ownPostId = await createTestPost({ title: ownTitle, category: E2E_CATEGORIES.chat, author: 'userA' });
    const adminTitle = '관리자 글 버튼 확인';
    const adminPostId = await createTestPost({ title: adminTitle, category: E2E_CATEGORIES.chat, author: 'admin' });

    // 비회원: 아무 버튼도 없다.
    await page.goto(`/posts/${ownPostId}`);
    await expectPostShownWithoutActions(page, ownTitle);

    // 회원이지만 남의 글: 역시 없다.
    await login(page, E2E_USERS.userB);
    await page.goto(`/posts/${ownPostId}`);
    await expectPostShownWithoutActions(page, ownTitle);

    // 소유자의 글: [수정][삭제]까지. 쓰기는 회원 권한 카테고리이므로 [분류 변경]은 없다.
    await logout(page);
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${ownPostId}`);
    await expect(actionButton(page, '수정')).toBeVisible();
    await expect(actionButton(page, '삭제')).toBeVisible();
    await expect(actionButton(page, '분류 변경')).toHaveCount(0);

    // 관리자가 남의 글을 보는 경우: [삭제][분류 변경]만([수정]은 없다 — FR-PERM-02).
    await logout(page);
    await login(page, E2E_USERS.admin);
    await page.goto(`/posts/${ownPostId}`);
    await expect(actionButton(page, '수정')).toHaveCount(0);
    await expect(actionButton(page, '삭제')).toBeVisible();
    await expect(actionButton(page, '분류 변경')).toBeVisible();

    // 관리자 자기 글: 세 개 다 보인다.
    await page.goto(`/posts/${adminPostId}`);
    await expect(actionButton(page, '수정')).toBeVisible();
    await expect(actionButton(page, '삭제')).toBeVisible();
    await expect(actionButton(page, '분류 변경')).toBeVisible();
  });
});

test.describe('삭제와 분류 변경', () => {
  test('FR-POST-06 글 삭제는 확인을 거치고 목록·상세에서 사라진다', async ({ page }) => {
    const title = '삭제 확인하는 글';
    const postId = await createTestPost({ title, author: 'userA' });
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}`);

    await actionButton(page, '삭제').click();
    const dialog = dialogOf(page, '이 글을 삭제할까요?');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '취소' }).click();
    await expect(dialog).toBeHidden();
    await expect(detailTitle(page)).toHaveText(title);

    await actionButton(page, '삭제').click();
    await dialogOf(page, '이 글을 삭제할까요?').getByRole('button', { name: '삭제', exact: true }).click();

    // "삭제했습니다." 알림과 함께 목록으로 돌아간다(알림은 본문 밖에 뜨는 전역 알림 하나다).
    await expectNotify(page, '삭제했습니다.');
    await expect(page).toHaveURL(/\/$/);
    await searchBy(page, title);
    await expect(mainArea(page).getByText('검색 결과가 없습니다.')).toBeVisible();

    // 같은 주소를 다시 열면 없는 글과 같은 답이 나온다(FR-POST-06).
    await page.goto(`/posts/${postId}`);
    await expect(mainArea(page).getByText('글을 찾을 수 없습니다.')).toBeVisible();
    await mainArea(page).getByRole('link', { name: '목록으로' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('FR-PERM-03 관리자는 남의 글도 삭제한다', async ({ page }) => {
    const title = '관리자가 지운 남의 글';
    const postId = await createTestPost({ title, author: 'userA' });
    await login(page, E2E_USERS.admin);
    await page.goto(`/posts/${postId}`);

    await actionButton(page, '삭제').click();
    await dialogOf(page, '이 글을 삭제할까요?').getByRole('button', { name: '삭제', exact: true }).click();
    await expectNotify(page, '삭제했습니다.');
    await expect(page).toHaveURL(/\/$/);
  });

  test('FR-PERM-04 관리자의 분류 변경은 칩만 바꾸고 수정일을 만들지 않는다', async ({ page }) => {
    // 테스트로 만든 글이 다른 테스트(카테고리 필터로 행을 세는 것)에 흔들리지 않게, 필터에 쓰지 않는 카테고리에 넣는다.
    const title = '분류를 옮기는 글';
    const postId = await createTestPost({ title, category: E2E_CATEGORIES.notice, author: 'userA' });
    await login(page, E2E_USERS.admin);
    await page.goto(`/posts/${postId}`);
    await expect(detailTitle(page)).toHaveText(title);

    // 수정하지 않은 글이므로 수정일이 없다.
    await expect(mainArea(page).getByText('수정일', { exact: false })).toHaveCount(0);

    await actionButton(page, '분류 변경').click();
    const dialog = dialogOf(page, '분류 변경');
    await chooseOption(page, dialog, '카테고리', E2E_CATEGORIES.chat);
    await dialog.getByRole('button', { name: '옮기기' }).click();

    await expectNotify(page, '분류를 변경했습니다.');
    // 카테고리 칩만 바뀐다. 수정일은 생기지 않는다(FR-PERM-04).
    await expect(mainArea(page).getByText(E2E_CATEGORIES.chat, { exact: true })).toBeVisible();
    await expect(mainArea(page).getByText('수정일', { exact: false })).toHaveCount(0);
  });
});

test.describe('없는 글', () => {
  test('FR-POST-06 손으로 고친 주소는 서버에 보내지 않고 없는 글로 답한다', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/posts/')) requests.push(request.url());
    });

    await page.goto('/posts/abc');
    await expect(mainArea(page).getByText('글을 찾을 수 없습니다.')).toBeVisible();
    expect(requests, '숫자가 아닌 id는 서버에 보내지 않는다').toEqual([]);

    await page.goto('/posts/999999');
    await expect(mainArea(page).getByText('글을 찾을 수 없습니다.')).toBeVisible();
    await mainArea(page).getByRole('link', { name: '목록으로' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('작은 화면', () => {
  test('작은 화면 @narrow — 상세 화면이 가로로 넘치지 않는다', async ({ page }) => {
    // 길게 끊을 수 없는 문자열(코드·주소)이 본문을 밀지 않는지 본다.
    const longUrl = 'https://example.com/' + 'a'.repeat(60);
    const title = '긴 주소가 들어간 글';
    const postId = await createTestPost({
      title,
      bodyMd: `긴 주소 확인: ${longUrl}\n\n\`코드가 긴 줄 ${longUrl}\`\n\n${'짧은 문장. '.repeat(10)}`,
    });

    await page.goto(`/posts/${postId}`);
    await expect(detailTitle(page)).toHaveText(title);
    await expectNoHorizontalOverflow(page);
  });
});
