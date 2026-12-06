import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import {
  appBar,
  appBarLink,
  categoryDrawer,
  closeE2ePool,
  createTestPost,
  createTestUser,
  dialogOf,
  EDIT_FORM_TIMEOUT,
  E2E_USERS,
  expectDrawerClosed,
  expectDrawerOpen,
  expectEditFormShown,
  expectNoHorizontalOverflow,
  expectNotify,
  field,
  fieldError,
  form,
  listRows,
  login,
  logout,
  mainArea,
  snackbar,
  submitLoginForm,
  uniqueEmail,
} from './helpers';

/**
 * 인증·레이아웃 화면 e2e(`docs/manual-test.md`의 I-2.1 항목을 옮긴 것 — 05-plan I-2.5).
 * 앱바, 로그인·가입, 시도 제한, 라우터 가드, 로그아웃, 없는 화면까지 문구·DOM·URL로 판정한다.
 */

test.afterAll(closeE2ePool);

/** 로그인 화면의 서버 오류 문구(카드 위의 `v-alert`). */
function loginAlert(page: Page): ReturnType<typeof mainArea> {
  return mainArea(page).locator('.v-alert');
}

async function submitSignup(
  page: Page,
  input: { email: string; displayName: string; password: string; passwordConfirm?: string },
): Promise<void> {
  await field(page, 'email').fill(input.email);
  await field(page, 'displayName').fill(input.displayName);
  await field(page, 'password').fill(input.password);
  await field(page, 'passwordConfirm').fill(input.passwordConfirm ?? input.password);
  await form(page).getByRole('button', { name: '가입' }).click();
}

test.describe('앱바와 앱 뼈대', () => {
  test('앱 뼈대 — 앱바 제목, 카테고리 영역, 목록 화면', async ({ page }) => {
    await page.goto('/');

    await expect(appBar(page).getByRole('link', { name: '게시판' })).toBeVisible();
    await expect(categoryDrawer(page).getByText('카테고리')).toBeVisible();
    await expect(categoryDrawer(page).getByText('전체')).toBeVisible();
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();
    // 자리 표시가 아니라 실제 목록이 그려진다(I-2.2).
    await expect(listRows(page).first()).toBeVisible();
  });

  test('비회원 앱바 — [로그인][회원가입]만 있다', async ({ page }) => {
    await page.goto('/');

    await expect(appBarLink(page, '로그인')).toBeVisible();
    await expect(appBarLink(page, '회원가입')).toBeVisible();
    await expect(appBar(page).getByText('글쓰기')).toHaveCount(0);
    await expect(appBar(page).getByText('로그아웃')).toHaveCount(0);
    await expect(appBar(page).getByText('관리')).toHaveCount(0);
  });

  test('회원 앱바 — 표시 이름과 [글쓰기][로그아웃], [관리]는 없다', async ({ page }) => {
    await login(page, E2E_USERS.userA);

    await expect(appBar(page).getByText(E2E_USERS.userA.displayName, { exact: true })).toBeVisible();
    await expect(appBar(page).getByRole('link', { name: '글쓰기' })).toBeVisible();
    await expect(appBar(page).getByRole('button', { name: '로그아웃' })).toBeVisible();
    await expect(appBar(page).getByText('관리')).toHaveCount(0);
    await expect(appBarLink(page, '로그인')).toHaveCount(0);
  });

  test('FR-ADM-01 관리자 앱바 — [관리] 메뉴로 두 관리 화면에 간다', async ({ page }) => {
    await login(page, E2E_USERS.admin);

    await appBar(page).getByRole('button', { name: '관리' }).click();
    await page.getByRole('link', { name: '카테고리 관리' }).click();
    await expect(page).toHaveURL('/admin/categories');
    await expect(mainArea(page).getByRole('heading', { name: '카테고리 관리' })).toBeVisible();

    await page.goBack();
    await appBar(page).getByRole('button', { name: '관리' }).click();
    await page.getByRole('link', { name: '사용자 관리' }).click();
    await expect(page).toHaveURL('/admin/users');
    await expect(mainArea(page).getByRole('heading', { name: '사용자 관리' })).toBeVisible();
  });

});

test.describe('로그인·가입', () => {
  test('FR-AUTH-01 가입과 동시에 로그인된다', async ({ page }) => {
    const displayName = '방금가입';
    await page.goto('/signup');
    await submitSignup(page, { email: uniqueEmail('signup'), displayName, password: 'password123' });

    await expect(page).toHaveURL(/\/$/);
    await expect(appBar(page).getByText(displayName, { exact: true })).toBeVisible();
    await expect(appBar(page).getByRole('button', { name: '로그아웃' })).toBeVisible();
  });

  test('FR-AUTH-01 비밀번호 확인이 다르면 서버에 보내지 않는다', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/auth/signup')) requests.push(request.url());
    });

    await page.goto('/signup');
    await submitSignup(page, {
      email: uniqueEmail('mismatch'),
      displayName: '확인오타',
      password: 'password123',
      passwordConfirm: 'password999',
    });

    await expect(loginAlert(page)).toHaveText('비밀번호가 일치하지 않습니다.');
    expect(requests, '비밀번호 확인이 다르면 서버에 요청이 나가면 안 됩니다').toEqual([]);
    // 화면은 입력을 그대로 간다(다시 고칠 수 있게).
    await expect(field(page, 'email')).toHaveValue(/mismatch/);
  });

  test('FR-AUTH-01·NFR-SEC-06 가입 규칙 오류는 각 칸 아래에 보인다', async ({ page }) => {
    await page.goto('/signup');
    await submitSignup(page, { email: uniqueEmail('rules'), displayName: '가', password: '1234567' });

    await expect(fieldError(page, 'password')).toContainText('비밀번호는 8자 이상이어야 합니다.');
    await expect(fieldError(page, 'displayName')).toContainText('표시 이름은 2~30자여야 합니다.');
    await expect(fieldError(page, 'email')).toHaveText('');
  });

  test('FR-AUTH-01 이미 가입된 이메일(대소문자만 달라)은 거부한다', async ({ page }) => {
    await page.goto('/signup');
    await submitSignup(page, { email: 'A.E2E@example.com', displayName: '대소문자', password: 'password123' });

    await expect(loginAlert(page)).toHaveText('이미 가입된 이메일입니다.');
  });

  test('FR-AUTH-06 금지 이름이면 그 칸 아래에 이유가 보이고 가입되지 않는다', async ({ page }) => {
    await page.goto('/signup');

    // 표시 이름이 걸리는 경우: 표시 이름 칸에만 이유가 보인다.
    await submitSignup(page, { email: uniqueEmail('reserved'), displayName: 'admin', password: 'password123' });
    await expect(fieldError(page, 'displayName')).toContainText('사용할 수 없는 표시 이름입니다.');
    await expect(fieldError(page, 'email')).toHaveText('');

    // 이메일 아이디가 걸리는 경우: 이메일 칸에만 이유가 보인다.
    await submitSignup(page, { email: 'admin@reserved-e2e.example.com', displayName: '금시아님', password: 'password123' });
    await expect(fieldError(page, 'email')).toContainText('사용할 수 없는 이메일 아이디입니다.');
    // 표시 이름 칸에는 항상 `2~30자` 안내(`persistent-hint`)가 뜨므로, 그 칸에 **금 문구가 없는 것**만 확인한다.
    await expect(fieldError(page, 'displayName')).not.toContainText('사용할 수 없는 표시 이름입니다.');

    // 가입되지 않는다: 주소는 가입 화면에 남고 앱바는 비회원 그대로다.
    await expect(page).toHaveURL(/\/signup$/);
    await expect(appBarLink(page, '로그인')).toBeVisible();
    await expect(appBarLink(page, '로그아웃')).toHaveCount(0);
  });

  test('FR-AUTH-02 로그인 성공 — 앱바가 회원 상태가 된다', async ({ page }) => {
    await login(page, E2E_USERS.userB);

    await expect(appBar(page).getByText(E2E_USERS.userB.displayName, { exact: true })).toBeVisible();
    await expect(appBar(page).getByRole('button', { name: '로그아웃' })).toBeVisible();
  });

  test('FR-AUTH-02 로그인 실패 문구는 원인을 구분하지 않는다', async ({ page }) => {
    await page.goto('/login');

    await submitLoginForm(page, 'not-there.e2e@example.com', 'password123');
    await expect(loginAlert(page)).toBeVisible();
    const noSuchUser = await loginAlert(page).innerText();

    await submitLoginForm(page, E2E_USERS.userB.email, 'wrong-password');
    await expect(loginAlert(page)).toBeVisible();
    const wrongPassword = await loginAlert(page).innerText();

    expect(noSuchUser).toBe('이메일 또는 비밀번호가 올바르지 않습니다.');
    expect(wrongPassword).toBe(noSuchUser);
  });

  test('FR-AUTH-02 비활성 계정은 비활성화된 계정입니다', async ({ page }) => {
    await page.goto('/login');
    await submitLoginForm(page, E2E_USERS.disabled.email, E2E_USERS.disabled.password);

    await expect(loginAlert(page)).toHaveText('비활성화된 계정입니다.');
    await expect(appBarLink(page, '로그인')).toBeVisible();
  });

  test('FR-AUTH-05 시도 제한에 걸리면 잠시 후 다시 시도하세요', async ({ page }) => {
    // 시도 제한은 이메일+접속지 기준이므로 이 테스트만 쓰는 회원을 만든다(00-overview §8).
    const user = await createTestUser();
    await page.goto('/login');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await submitLoginForm(page, user.email, 'wrong-password');
      await expect(loginAlert(page)).toHaveText('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    await submitLoginForm(page, user.email, user.password);
    await expect(loginAlert(page)).toHaveText('잠시 후 다시 시도하세요.');
  });

  test('FR-AUTH-04 새로 고침에도 앱바에 표시 이름이 남는다', async ({ page }) => {
    await login(page, E2E_USERS.userA);

    await page.reload();
    await expect(appBar(page).getByText(E2E_USERS.userA.displayName, { exact: true })).toBeVisible();
    await expect(appBarLink(page, '로그인')).toHaveCount(0);
  });
});

test.describe('로그아웃과 가드', () => {
  test('FR-AUTH-03 로그아웃 후 새로 고침해도 비회원이다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await logout(page);

    await page.reload();
    await expect(appBarLink(page, '로그인')).toBeVisible();
    await expect(appBar(page).getByText(E2E_USERS.userA.displayName, { exact: true })).toHaveCount(0);
  });

  test('FR-AUTH-03 로그아웃 뒤로 뒤로 가기도 회원 화면에 들어가지 않는다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    // 회원 화면에 **실제로 뜬 것을 확인한 뒤** 나선다. I-2.3부터 `/posts/new`는 편집기 청크를 처음 받아오므로,
    // 이 확인 없이 로그아웃하면 화면을 떠나는 것이 편집기 로드에 밀려 뒤로 밀린다(기계 몰릴 때 실패했다).
    await expectEditFormShown(page);
    await logout(page);
    await expect(page).toHaveURL(/\/$/);

    await page.goBack();
    // 가드가 회원 화면을 놓지 않고 로그인 화면으로 보낸다(돌아갈 경로를 남긴다).
    await expect(page).toHaveURL(/\/login\?redirect=\/posts\/new$/);
    await expect(appBar(page).getByText(E2E_USERS.userA.displayName, { exact: true })).toHaveCount(0);
  });

  test('FR-AUTH-03 한쪽에서 로그아웃하면 다른 쪽은 다음 요청에서 401로 끊긴다', async ({ page, context }) => {
    const title = '두 탭에서 보는 글';
    const postId = await createTestPost({ title });
    await login(page, E2E_USERS.userA);

    const second = await context.newPage();
    await second.goto(`/posts/${postId}`);
    await expect(second.locator('main h1')).toHaveText(title);

    // 두 탭은 같은 쿠키(같은 세션)를 쓴다. 한쪽에서 로그아웃하면 서버에서 그 세션이 사라진다.
    await logout(page);

    // 다른 쪽은 화면에는 여전히 회원으로 보인다. 다음 요청이 401이 되어야 비회원이 된다(04-screens §1).
    await second.getByRole('button', { name: '삭제', exact: true }).click();
    await dialogOf(second, '이 글을 삭제할까요?').getByRole('button', { name: '삭제', exact: true }).click();
    await expectNotify(second, '로그인이 필요합니다.');
    await expect(appBar(second).getByRole('link', { name: '로그인' })).toBeVisible();

    await second.close();
  });

  test('04-screens §2 회원 전용 화면 — 로그인 뒤 원래 경로로 돌아간다', async ({ page }) => {
    await page.goto('/posts/new');
    await expect(page).toHaveURL(/\/login\?redirect=\/posts\/new$/);

    await login(page, E2E_USERS.userA);
    // 주소를 확인하는 것도 화면이 떠야(게으른 청크를 받아와야) 끝나므로 같은 기준 시간을 쓴다.
    await expect(page).toHaveURL('/posts/new', { timeout: EDIT_FORM_TIMEOUT });
  });

  test('04-screens §2 관리자 전용 화면 — 비회원과 회원은 목록으로 돌아간다', async ({ page }) => {
    await page.goto('/admin/users');
    await expect(page).toHaveURL(/\/$/);
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();
    await expect(snackbar(page)).toContainText('권한이 없습니다.');

    await login(page, E2E_USERS.userA);
    await page.goto('/admin/users');
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();
    await expect(snackbar(page)).toContainText('권한이 없습니다.');
  });

  test('없는 화면 — 404와 [목록으로]', async ({ page }) => {
    await page.goto('/board-is-not-here');

    await expect(mainArea(page).getByRole('heading', { name: '페이지를 찾을 수 없습니다.' })).toBeVisible();
    await mainArea(page).getByRole('link', { name: '목록으로' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();
  });

  test('NFR-UX-01 전역 알림은 하나이고 [닫기]로 사라진다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/admin/users');

    await expect(snackbar(page)).toContainText('권한이 없습니다.');
    await snackbar(page).getByRole('button', { name: '닫기' }).click();
    await expect(snackbar(page)).toBeHidden();
  });
});

test.describe('작은 화면', () => {
  test('작은 화면 @narrow — 앱바 메뉴 버튼으로 카테고리 영역을 연다', async ({ page }) => {
    await page.goto('/');

    // 960px 미만에서는 서랍이 접혀 있다(04-screens §3).
    await expectDrawerClosed(page);
    await appBar(page).getByRole('button', { name: '메뉴 열기' }).click();
    await expectDrawerOpen(page);
  });

  test('작은 화면 @narrow — 로그인·회원가입 화면이 가로로 넘치지 않는다', async ({ page }) => {
    await page.goto('/login');
    await expect(field(page, 'email')).toBeVisible();
    await expect(field(page, 'password')).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto('/signup');
    await expect(field(page, 'passwordConfirm')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
