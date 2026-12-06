import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import {
  appBar,
  chooseOption,
  closeE2ePool,
  createTestCategory,
  createTestPost,
  createTestUser,
  createTestUsers,
  deleteTestCategories,
  deleteTestUsers,
  dialogOf,
  drawerCategory,
  E2E_CATEGORIES,
  E2E_USERS,
  e2ePool,
  expectNoHorizontalOverflow,
  expectNotify,
  field,
  login,
  mainArea,
  selectOf,
  snackbar,
  submitLoginForm,
  waitApi,
} from './helpers';

/**
 * 관리자 화면 e2e(`docs/manual-test.md`의 I-2.4 항목 — 05-plan I-2.4).
 * - 카테고리: 추가·이름/쓰기 권한 바꾸기·위로/아래로 순서·삭제 409 → 글 일괄 이동 대화상자(FR-CAT-02~06)
 * - 사용자: 검색과 목록 항목(FR-ADM-01), 역할·상태 즉시 저장(FR-ADM-02·FR-ADM-03), 409면 값이 되돌아간다(FR-ADM-04)
 * - 회원과 비회원은 관리 화면에 못 들어간다(FR-PERM-06·04-screens §2)
 * - `@narrow` 관리 화면 가로 넘침(NFR-UX-02)
 *
 * 화면이 DB를 바꾸는 테스트가 많으므로, **각 테스트가 자기 데이터(재는 이름)를 만들고 지운다**.
 * 시드 카테고리·글·회원은 그대로 둔다(다른 화면 테스트가 그 값에 기대진다).
 */

test.afterAll(closeE2ePool);

/* -------------------------------------------------------------------------- */
/* 화면 선택자                                                               */
/* -------------------------------------------------------------------------- */

/** 카테고리 관리 화면의 행 하나(이름은 행 안의 `.category-name` 텍스트와 정확히 같아야 한다). */
function categoryRow(page: Page, name: string): Locator {
  return mainArea(page).locator('.category-row').filter({
    has: page.locator('.category-name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }),
  });
}

/** 행의 동작 버튼. [하위 추가]처럼 일부 이름이 겹치지 않게 exact로 찾는다. */
function rowButton(row: Locator, label: string): Locator {
  return row.getByRole('button', { name: label, exact: true });
}

/** 화면에 나온 순서대로 `.category-name` 텍스트를 읽는다(_FR-CAT-01_의 트리 순서). */
async function categoryNames(page: Page): Promise<string[]> {
  const texts = await mainArea(page)
    .locator('.category-name')
    .allInnerTexts();
  return texts.map((text) => text.trim());
}

/** 주어진 이름들이 **화면에서** 어떤 순서로 있는지 돌려준다(없으면 실패한다). */
async function domOrder(page: Page, names: string[]): Promise<string[]> {
  const texts = await categoryNames(page);
  const indexed = names.map((name) => ({ name, at: texts.indexOf(name) }));
  expect(
    indexed.map((entry) => entry.at),
    `화면에 없는 카테고리: ${indexed
      .filter((entry) => entry.at < 0)
      .map((entry) => entry.name)
      .join(', ')} / 화면에 나온 행: ${texts.join(', ')}`,
  ).not.toContain(-1);
  return [...indexed].sort((a, b) => a.at - b.at).map((entry) => entry.name);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 사용자 관리 화면의 행 하나(이메일로 고른다 — 이메일은 겹치지 않는다). */
function userRow(page: Page, email: string): Locator {
  return mainArea(page).locator('.user-row').filter({ hasText: email });
}

function userRows(page: Page): Locator {
  return mainArea(page).locator('.user-row');
}

/** 상태 스위치(`v-switch`의 입력은 `type=checkbox`이고 라벨 문구는 '활성'이다). */
function statusInput(row: Locator): Locator {
  return row.locator('.user-status input');
}

/** 상태 스위치를 누르는 것(입력 자체는 눈에 보이지 않으므로 레이블을 누른다). */
async function clickStatusSwitch(row: Locator): Promise<void> {
  await row.locator('.user-status .v-label').click();
}

/** [검색]을 눌러 회원 목록을 다시 부른다. */
async function searchMembers(page: Page, q: string): Promise<void> {
  await waitApi(page, '/api/admin/users', async () => {
    await field(page, 'q').fill(q);
    await mainArea(page).getByRole('button', { name: '검색' }).click();
  });
}

/** 화면의 `회원 N명` 문구에서 전체 수를 읽는다(FR-ADM-01의 페이지 나누기 확인). */
async function totalMembers(page: Page): Promise<number> {
  await expect(mainArea(page).locator('.user-total')).toBeVisible();
  const text = await mainArea(page).locator('.user-total').innerText();
  const matched = /(\d+)/.exec(text);
  if (matched === null) throw new Error(`회원 수를 읽지 못했습니다: ${text}`);
  return Number(matched[1]);
}

/* -------------------------------------------------------------------------- */
/* DB로 보는 값                                                              */
/* -------------------------------------------------------------------------- */

/** 저장된 형제 순서(02-data-model §4의 `sort_order`). */
async function dbChildNames(parentName: string): Promise<string[]> {
  const { rows } = await e2ePool().query(
    `select c.name from categories c
      where c.parent_id = (select id from categories where name = $1)
      order by c.sort_order, c.id`,
    [parentName],
  );
  return rows.map((row: { name: string }) => String(row.name));
}

/** 그 카테고리에 있는 글 수(삭제한 글 포함 — FR-CAT-05의 판정 기준). */
async function postCountOf(categoryName: string): Promise<number> {
  const { rows } = await e2ePool().query(
    `select count(*)::int as n from posts p join categories c on c.id = p.category_id where c.name = $1`,
    [categoryName],
  );
  return Number(rows[0].n);
}

async function categoryCount(name: string): Promise<number> {
  const { rows } = await e2ePool().query('select count(*)::int as n from categories where name = $1', [name]);
  return Number(rows[0].n);
}

async function roleOf(email: string): Promise<string> {
  const { rows } = await e2ePool().query('select role from users where email = $1', [email]);
  if (rows.length !== 1) throw new Error(`회원 "${email}"이 ${rows.length}개입니다.`);
  return String(rows[0].role);
}

async function statusOf(email: string): Promise<string> {
  const { rows } = await e2ePool().query('select status from users where email = $1', [email]);
  if (rows.length !== 1) throw new Error(`회원 "${email}"이 ${rows.length}개입니다.`);
  return String(rows[0].status);
}

/** FR-ADM-03: 비활성화하면 그 회원의 로그인 상태(세션 행)가 서버에서 사라진다. */
async function sessionCount(email: string): Promise<number> {
  const { rows } = await e2ePool().query(
    `select count(*)::int as n from sessions s join users u on u.id = s.user_id where u.email = $1`,
    [email],
  );
  return Number(rows[0].n);
}

/** FR-ADM-04 확인을 위해 활성 관리자를 준비된 관리자 한 명으로 맞춰 둔다(이전 테스트 잔여 정리). */
async function ensureSingleActiveAdmin(): Promise<void> {
  await e2ePool().query("update users set role = 'user' where role = 'admin' and email <> $1", [E2E_USERS.admin.email]);
  await e2ePool().query("update users set status = 'active' where role = 'admin' and email = $1", [E2E_USERS.admin.email]);
}

/** 로그인 화면의 서버 오류 문구(`v-alert`). */
function loginAlert(page: Page): Locator {
  return mainArea(page).locator('.v-alert');
}

/* -------------------------------------------------------------------------- */
/* FR-CAT-02·FR-CAT-03: 만들기·고치기                                                        */
/* -------------------------------------------------------------------------- */

test.describe('카테고리 관리', () => {
  test('FR-CAT-02·FR-CAT-03 최상위 카테고리를 만들고 이름·쓰기 권한을 바꾼다(이름 중복은 거부)', async ({ page }) => {
    const name = '임시 분류';
    const renamed = '임시 분류 바꿈';
    await deleteTestCategories([name, renamed]);

    try {
      await login(page, E2E_USERS.admin);
      await page.goto('/admin/categories');
      await expect(mainArea(page).getByRole('heading', { name: '카테고리 관리' })).toBeVisible();
      // FR-CAT-01: 시드 트리가 행으로 보인다(하위는 들여 쓴다).
      await expect(categoryRow(page, E2E_CATEGORIES.qa)).toBeVisible();
      await expect(categoryRow(page, E2E_CATEGORIES.backend)).toBeVisible();

      // FR-CAT-02: 이름과 쓰기 권한을 정해 최상위를 만든다.
      await mainArea(page).getByRole('button', { name: '최상위 추가' }).click();
      const created = dialogOf(page, '최상위 카테고리 추가');
      await field(page, 'categoryName').fill(name);
      await created.getByRole('button', { name: '저장', exact: true }).click();
      await expectNotify(page, '만들었습니다.');
      await expect(categoryRow(page, name)).toBeVisible();
      // 쓰기 권한을 안 고르면 기본값은 회원(03-api §4).
      await expect(categoryRow(page, name)).toContainText('쓰기 권한: 회원');

      // FR-CAT-02: 같은 상위 안에서 이름이 겹치면 거부한다(409). 대화상자는 닫히지 않는다.
      await mainArea(page).getByRole('button', { name: '최상위 추가' }).click();
      const duplicated = dialogOf(page, '최상위 카테고리 추가');
      await field(page, 'categoryName').fill(name);
      await duplicated.getByRole('button', { name: '저장', exact: true }).click();
      await expect(duplicated.locator('.v-alert')).toHaveText('같은 상위 안에 같은 이름의 카테고리가 이미 있습니다.');
      await expect(categoryRow(page, name)).toHaveCount(1);
      await duplicated.getByRole('button', { name: '취소' }).click();
      await expect(categoryRow(page, name)).toHaveCount(1);

      // FR-CAT-03: 이름·쓰기 권한을 바꾼다(이름 중복 규칙은 FR-CAT-02와 같다).
      await rowButton(categoryRow(page, name), '수정').click();
      const edited = dialogOf(page, '카테고리 수정');
      await expect(field(page, 'categoryName')).toHaveValue(name);
      await field(page, 'categoryName').fill(renamed);
      await chooseOption(page, edited, '쓰기 권한', '관리자');
      await edited.getByRole('button', { name: '저장', exact: true }).click();
      await expectNotify(page, '바꿨습니다.');
      await expect(categoryRow(page, renamed)).toContainText('쓰기 권한: 관리자');
      await expect(categoryRow(page, name)).toHaveCount(0);
    } finally {
      await deleteTestCategories([name, renamed]);
    }
  });

  test('FR-CAT-02 하위 추가는 최상위 행에만 있다(하위의 하위는 만들지 않는다)', async ({ page }) => {
    await login(page, E2E_USERS.admin);
    await page.goto('/admin/categories');

    // 하위 행에는 [하위 추가]가 없다(서버가 거부하기 전에 화면이 만들지 않는다).
    const child = categoryRow(page, E2E_CATEGORIES.backend);
    await expect(child).toBeVisible();
    await expect(rowButton(child, '하위 추가')).toHaveCount(0);

    // 최상위 행에는 있다.
    const top = categoryRow(page, E2E_CATEGORIES.qa);
    await expect(rowButton(top, '하위 추가')).toHaveCount(1);
    await rowButton(top, '하위 추가').click();
    const dialog = dialogOf(page, '하위 카테고리 추가');
    await expect(dialog).toContainText(`상위: ${E2E_CATEGORIES.qa}`);
    await dialog.getByRole('button', { name: '취소' }).click();

    // 만든 것이 없으니 트리는 그대로다.
    expect(await categoryCount(E2E_CATEGORIES.backend)).toBe(1);
  });

  /* ---------------------------------------------------------------------- */
  /* FR-CAT-04: 순서                                                        */
  /* ---------------------------------------------------------------------- */

  test('FR-CAT-04 위로·아래로로 같은 상위 안의 순서가 바뀐다', async ({ page }) => {
    const parent = '정리 순서';
    const kids = ['순서 가', '순서 나', '순서 다'];
    await deleteTestCategories([parent, ...kids]);

    try {
      await createTestCategory(parent);
      for (const kid of kids) await createTestCategory(kid, { parent });

      await login(page, E2E_USERS.admin);
      await page.goto('/admin/categories');
      // 행이 그려진 것을 확인하고 나서 순서를 본다(처음에는 목록 요청이 끝나기 전일 수 있다).
      await expect(categoryRow(page, parent)).toBeVisible();

      // 만든 순서대로 보인다(FR-CAT-01).
      await expect.poll(() => domOrder(page, kids)).toEqual(kids);
      expect(await dbChildNames(parent)).toEqual(kids);

      // 첫 행의 [위로]와 마지막 행의 [아래로]는 잠긴다(범위를 넘지 않는다).
      await expect(rowButton(categoryRow(page, kids[0]), '위로')).toBeDisabled();
      await expect(rowButton(categoryRow(page, kids[2]), '아래로')).toBeDisabled();

      // [아래로] → 화면과 저장된 순서가 같이 바뀐다(FR-CAT-04).
      await rowButton(categoryRow(page, kids[0]), '아래로').click();
      const swapped = [kids[1], kids[0], kids[2]];
      await expect.poll(() => domOrder(page, kids)).toEqual(swapped);
      await expect.poll(() => dbChildNames(parent)).toEqual(swapped);

      // [위로] → 되돌린다.
      await rowButton(categoryRow(page, kids[0]), '위로').click();
      await expect.poll(() => domOrder(page, kids)).toEqual(kids);
      await expect.poll(() => dbChildNames(parent)).toEqual(kids);
    } finally {
      await deleteTestCategories([parent, ...kids]);
    }
  });

  /* ---------------------------------------------------------------------- */
  /* FR-CAT-05·FR-CAT-06: 삭제와 글 일괄 이동                                                */
  /* ---------------------------------------------------------------------- */

  test('FR-CAT-05·FR-CAT-06 글이 있어 삭제가 거부되면 이유를 보이고 글 일괄 이동 대화상자를 연다', async ({ page }) => {
    const source = '정리 대상';
    const target = '정리 보관';
    const title = '정리 대상에 있는 글';
    await deleteTestCategories([source, target]);

    try {
      await createTestCategory(source);
      await createTestCategory(target);
      await createTestPost({ title, category: source, author: 'userA' });
      expect(await postCountOf(source)).toBe(1);

      await login(page, E2E_USERS.admin);
      await page.goto('/admin/categories');

      // FR-CAT-05: 글이 있으면 삭제가 거부되고 이유가 그대로 보인다.
      await rowButton(categoryRow(page, source), '삭제').click();
      await expectNotify(page, '하위 카테고리나 글이 있어 삭제할 수 없습니다.');
      const dialog = dialogOf(page, '글 일괄 이동');
      await expect(dialog).toContainText(source);
      await expect(categoryRow(page, source)).toBeVisible();

      // FR-CAT-06: 다른 카테고리로 한꺼번에 옮기고 그 수를 알려준다.
      await chooseOption(page, dialog, '대상 카테고리', target);
      await dialog.getByRole('button', { name: '옮기기' }).click();
      await expectNotify(page, '1개를 옮겼습니다.');
      await expect(dialog).toBeHidden();
      expect(await postCountOf(source)).toBe(0);
      expect(await postCountOf(target)).toBe(1);

      // 비웠으니 다시 [삭제]하면 삭제된다.
      await rowButton(categoryRow(page, source), '삭제').click();
      await expectNotify(page, '삭제했습니다.');
      await expect(categoryRow(page, source)).toHaveCount(0);
      await expect(drawerCategory(page, source)).toHaveCount(0);
    } finally {
      await deleteTestCategories([source, target]);
    }
  });

  test('FR-CAT-05 하위 카테고리가 있으면 삭제할 수 없고 트리는 그대로다', async ({ page }) => {
    const before = await dbChildNames(E2E_CATEGORIES.qa);
    expect(before.length).toBeGreaterThan(0);

    await login(page, E2E_USERS.admin);
    await page.goto('/admin/categories');

    await rowButton(categoryRow(page, E2E_CATEGORIES.qa), '삭제').click();
    await expectNotify(page, '하위 카테고리나 글이 있어 삭제할 수 없습니다.');
    const dialog = dialogOf(page, '글 일괄 이동');
    await dialog.getByRole('button', { name: '취소' }).click();

    // 삭제되지 않고 그대로 남는다.
    await expect(categoryRow(page, E2E_CATEGORIES.qa)).toBeVisible();
    await expect(categoryRow(page, E2E_CATEGORIES.backend)).toBeVisible();
    expect(await dbChildNames(E2E_CATEGORIES.qa)).toEqual(before);
  });
});

/* -------------------------------------------------------------------------- */
/* FR-ADM-01~04: 사용자 관리                                                                  */
/* -------------------------------------------------------------------------- */

test.describe('사용자 관리', () => {
  test('FR-ADM-01 검색은 이메일·표시 이름으로 하고 역할·상태·가입일을 함께 보인다', async ({ page }) => {
    await login(page, E2E_USERS.admin);
    await page.goto('/admin/users');
    await expect(mainArea(page).getByRole('heading', { name: '사용자 관리' })).toBeVisible();

    // 조건 없음은 전체 목록(준비된 회원 네 명).
    for (const member of Object.values(E2E_USERS)) {
      await expect(userRow(page, member.email)).toBeVisible();
    }

    // 표시 이름 부분 일치(FR-ADM-01).
    await searchMembers(page, '회원');
    await expect(userRow(page, E2E_USERS.userA.email)).toBeVisible();
    await expect(userRow(page, E2E_USERS.userB.email)).toBeVisible();
    await expect(userRow(page, E2E_USERS.disabled.email)).toBeVisible();
    await expect(userRow(page, E2E_USERS.admin.email)).toHaveCount(0);

    // 이메일 부분 일치 + 열 값.
    await searchMembers(page, 'off.e2e');
    await expect(userRows(page)).toHaveCount(1);
    const row = userRow(page, E2E_USERS.disabled.email);
    await expect(row).toContainText('회원다');
    await expect(selectOf(row, '역할')).toContainText('회원');
    await expect(statusInput(row)).not.toBeChecked(); // 비활성 계정이므로 상태 스위치는 꺼져 있다
    await expect(row.locator('.user-created')).toContainText(/\d{4}/); // 가입일(한국 시간)
  });

  test('FR-ADM-01 페이지가 넘어가면 나머지 회원이 보인다', async ({ page }) => {
    // 쪽의 크기를 **전체 회원 수**로 정하지 않는다. 이 테스트가 만든 회원만 검색어로 걸러 쪽 두 개(20개 + 2개)를
    // 확정한다(`list.spec.ts > FR-POST-01 목록은 최신순 20개…`가 글 쪽을 같은 방법으로 확정한다). 전체를 세면
    // 다른 화면 테스트가 남긴 회원이나 같은 DB(`board_e2e`)를 쓰는 다른 실행이 겹칠 때 흔들린다(00-overview §8).
    const prefix = `admin-page-${Date.now().toString(36)}-${process.pid}`;
    const pageSize = 20; // 화면의 쪽 크기(`UserAdminView`의 size = 03-api §1의 기본값)
    const total = pageSize + 2; // 검색어에 걸리는 회원 22명 → 쪽 두 개
    try {
      await createTestUsers(total, prefix);

      await login(page, E2E_USERS.admin);
      await page.goto('/admin/users');
      // 첫 목록이 화면에 뜨기 전에 [검색]을 누르면 초기 요청과 경합해서 걸러지지 않은 목록을 읽는다.
      await expect(userRows(page).first()).toBeVisible();
      await searchMembers(page, prefix);

      // `회원 22명`이 화면에 잡힌 다음에 읽는다(응답이 왔다고 해서 다시 그려진 뒤라는 보장이 없다).
      await expect(mainArea(page).locator('.user-total')).toContainText(`회원 ${total}명`);
      expect(await totalMembers(page)).toBe(total);
      await expect(userRows(page)).toHaveCount(pageSize);

      const pagination = mainArea(page).locator('.v-pagination');
      await expect(pagination).toBeVisible();
      const secondPage = pagination.locator('.v-pagination__item').filter({ hasText: /^2$/ });
      await waitApi(page, '/api/admin/users', () => secondPage.click());

      await expect(userRows(page)).toHaveCount(total - pageSize); // 두 번째 쪽은 나머지 2개
      await expect(field(page, 'q')).toHaveValue(prefix); // 쪽을 넘어가도 검색 조건은 그대로다
    } finally {
      await deleteTestUsers(prefix);
    }
  });

  test('FR-ADM-02 역할 바꾸기는 그 자리에서 저장된다', async ({ page }) => {
    const member = await createTestUser({ displayName: '역할확인' });
    try {
      await login(page, E2E_USERS.admin);
      await page.goto('/admin/users');
      await searchMembers(page, member.email);

      const row = userRow(page, member.email);
      await expect(row).toContainText(member.displayName);
      await expect(selectOf(row, '역할')).toContainText('회원');

      // 회원 → 관리자. 그 회원의 다음 요청부터 적용된다(서버 판정은 I-1.7).
      await chooseOption(page, row, '역할', '관리자');
      await expectNotify(page, '역할을 바꿨습니다.');
      await expect.poll(() => roleOf(member.email)).toBe('admin');

      // 관리자 → 회원.
      await chooseOption(page, row, '역할', '회원');
      await expect.poll(() => roleOf(member.email)).toBe('user');
      await expect(selectOf(row, '역할')).toContainText('회원');
    } finally {
      await deleteTestUsers('made-for-test');
    }
  });

  test('FR-ADM-04 마지막 관리자 강등과 자기 계정 비활성화는 409이고 값이 되돌아간다', async ({ page }) => {
    await ensureSingleActiveAdmin();

    await login(page, E2E_USERS.admin);
    await page.goto('/admin/users');
    await searchMembers(page, E2E_USERS.admin.email);

    const row = userRow(page, E2E_USERS.admin.email);
    await expect(selectOf(row, '역할')).toContainText('관리자');
    await expect(statusInput(row)).toBeChecked();

    // 마지막 활성 관리자를 강등하려 하면 409 → 상자는 '관리자' 그대로다.
    await chooseOption(page, row, '역할', '회원');
    await expectNotify(page, '활성 관리자가 한 명도 남지 않습니다.');
    await expect(selectOf(row, '역할')).toContainText('관리자');
    expect(await roleOf(E2E_USERS.admin.email)).toBe('admin');

    // 자기 계정을 비활성화하려 하면 409 → 스위치는 다시 켜진다.
    await clickStatusSwitch(row);
    await expectNotify(page, '자기 계정은 비활성화할 수 없습니다.');
    await expect(statusInput(row)).toBeChecked();
    expect(await statusOf(E2E_USERS.admin.email)).toBe('active');
  });

  test('FR-ADM-03 비활성화한 회원은 세션이 사라지고 다시 로그인할 수 없다', async ({ page, browser }) => {
    const member = await createTestUser({ displayName: '비활성확인' });
    const context = await browser.newContext(); // 다른 브라우저(쿠키가 따로다)
    const memberPage = await context.newPage();

    try {
      await memberPage.goto('/login');
      await submitLoginForm(memberPage, member.email, member.password);
      await expect(appBar(memberPage).getByText(member.displayName, { exact: true })).toBeVisible();
      expect(await sessionCount(member.email)).toBe(1);

      await login(page, E2E_USERS.admin);
      await page.goto('/admin/users');
      await searchMembers(page, member.email);

      // 상태 스위치를 끄자마자 그 회원의 로그인 상태가 서버에서 사라진다(FR-ADM-03).
      await clickStatusSwitch(userRow(page, member.email));
      await expectNotify(page, '계정을 비활성화했습니다.');
      await expect(statusInput(userRow(page, member.email))).not.toBeChecked();
      await expect.poll(() => sessionCount(member.email)).toBe(0);
      expect(await statusOf(member.email)).toBe('disabled');

      // 그 회원은 다시 로그인할 수 없다.
      await memberPage.goto('/login');
      await submitLoginForm(memberPage, member.email, member.password);
      await expect(loginAlert(memberPage)).toHaveText('비활성화된 계정입니다.');

      // 화면을 다시 읽어도 스위치는 꺼져 있다.
      await searchMembers(page, member.email);
      await expect(statusInput(userRow(page, member.email))).not.toBeChecked();
    } finally {
      await context.close();
      await deleteTestUsers('made-for-test');
    }
  });

  test('FR-ADM-01·FR-PERM-06 회원과 비회원은 관리 화면에 들어가지 못한다', async ({ page }) => {
    const blocked = async (): Promise<void> => {
      for (const path of ['/admin/users', '/admin/categories']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/$/);
        await expect(mainArea(page).getByRole('heading', { name: '사용자 관리' })).toHaveCount(0);
        await expect(mainArea(page).getByRole('heading', { name: '카테고리 관리' })).toHaveCount(0);
        // 화면 자체가 그려지지 않으므로 동작 버튼도 없다.
        await expect(mainArea(page).getByRole('button', { name: '최상위 추가' })).toHaveCount(0);
        await expect(snackbar(page)).toContainText('권한이 없습니다.');
      }
    };

    await blocked(); // 비회원
    await login(page, E2E_USERS.userA);
    await blocked(); // 회원
  });
});

/* -------------------------------------------------------------------------- */
/* NFR-UX-02: 작은 화면                                                                       */
/* -------------------------------------------------------------------------- */

test.describe('작은 화면', () => {
  test('작은 화면 @narrow — 관리 화면 두 개가 가로로 넘치지 않는다', async ({ page }) => {
    await login(page, E2E_USERS.admin);

    await page.goto('/admin/categories');
    await expect(categoryRow(page, E2E_CATEGORIES.notice)).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // 대화상자도 360px에서 넘치지 않는다.
    await mainArea(page).getByRole('button', { name: '최상위 추가' }).click();
    await expect(field(page, 'categoryName')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await dialogOf(page, '최상위 카테고리 추가').getByRole('button', { name: '취소' }).click();

    // 표가 넓어도 화면이 넘치지 않는다(표 안에서만 스크롤된다).
    await page.goto('/admin/users');
    await expect(userRow(page, E2E_USERS.userA.email)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const fits = await mainArea(page).locator('.user-table-wrap').evaluate((node) => node.scrollWidth <= node.clientWidth);
    expect(fits, '표 안의 스크롤이 화면까지 밀지 않아야 합니다').toBe(true);
  });
});
