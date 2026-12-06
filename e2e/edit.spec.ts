import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import {
  appBar,
  categoryIdOf,
  chooseOption,
  closeE2ePool,
  createTestPost,
  detailTitle,
  E2E_CATEGORIES,
  EDIT_FORM_TIMEOUT,
  E2E_USERS,
  e2ePool,
  expectEditFormShown,
  expectNoHorizontalOverflow,
  expectNotify,
  field,
  fieldError,
  login,
  logout,
  mainArea,
  openPost,
  selectOf,
} from './helpers';

/**
 * 작성·수정 화면 e2e(`docs/manual-test.md`의 I-2.3 항목 — 05-plan I-2.3).
 * 쓰기 권한이 있는 카테고리만 고르기(FR-POST-03), WYSIWYG·Markdown(FR-POST-04), 수정(FR-POST-05),
 * 저장하지 않고 떠날 때 확인(FR-POST-08), 이미지 업로드 거부·외부 이미지 링크(FR-POST-09),
 * 제목 길이(FR-POST-07), 본문의 `<script>`가 실행되지 않음(NFR-SEC-04), 360px(NFR-UX-02).
 *
 * 편집기는 실제 키보드·드래그 동작을 쓴다(값을 JS로 넣지 않는다) — 화면이 편집기에서 **받아 쓰는 값**을 확인한다.
 */

test.afterAll(closeE2ePool);

/* -------------------------------------------------------------------------- */
/* 편집기에 닿는 헬퍼                                                         */
/* -------------------------------------------------------------------------- */

/** WYSIWYG 모드 본문(편집 가능한 요소). 모드와 상관없이 두 칸이 DOM에 다 있으므로 범위를 좁힌다. */
function wysiwygBody(page: Page): Locator {
  return mainArea(page).locator('.toastui-editor-ww-container .ProseMirror');
}

/** Markdown 모드 본문. */
function markdownBody(page: Page): Locator {
  return mainArea(page).locator('.toastui-editor-md-container .toastui-editor');
}

/** 모드 바꾸기(04-screens §5: `hideModeSwitch: false` — FR-POST-04는 Markdown 모드로 바꿀 수 있어야 한다). */
function modeTab(page: Page, label: string): Locator {
  return mainArea(page).locator('.toastui-editor-mode-switch .tab-item', { hasText: label });
}

/** WYSIWYG 모드에서 글자 입력. */
async function typeWysiwyg(page: Page, text: string): Promise<void> {
  await expectEditFormShown(page);
  await wysiwygBody(page).click();
  await page.keyboard.type(text, { delay: 15 });
}

/** 마크다운 모드로 바꿔 입력(마크다운 기호를 그대로 본문에 넣는다). */
async function typeMarkdown(page: Page, text: string): Promise<void> {
  await expectEditFormShown(page);
  await modeTab(page, '마크다운').click();
  await expect(markdownBody(page)).toBeVisible();
  await markdownBody(page).click();
  await page.keyboard.type(text, { delay: 15 });
}

function saveButton(page: Page): Locator {
  return mainArea(page).getByRole('button', { name: '저장', exact: true });
}

/** 카테고리·제목·본문을 채우고 [저장]. 저장 뒤에는 상세가 뜬다. */
async function fillForm(page: Page, input: { category: string; title: string }): Promise<void> {
  // 화면이 실제로 뜬 것을 확인하고 만진다(편집기 청크 때문에 첫 방문이 가장 느리다).
  await expectEditFormShown(page);
  await chooseOption(page, mainArea(page), '카테고리', input.category);
  await field(page, 'title').fill(input.title);
}

/** 저장까지 마치는 순서(저장하면 화면이 상세로 간다). */
async function save(page: Page, title: string): Promise<void> {
  await saveButton(page).click();
  await expect(detailTitle(page)).toHaveText(title);
}

/** DB에 저장된 본문(Markdown 원문)을 제목으로 찾는다. */
async function bodyMdOf(title: string): Promise<string> {
  const { rows } = await e2ePool().query('select body_md from posts where title = $1', [title]);
  if (rows.length !== 1) throw new Error(`제목 "${title}"인 글이 ${rows.length}개입니다.`);
  return String(rows[0].body_md);
}

/**
 * 편집기에 이미지 파일을 붙여 넣기·끌어 놓기(`DataTransfer`에 파일 항목을 담아 사건을 보낸다).
 * 크롬은 `new ClipboardEvent('paste', { clipboardData })`의 그 값을 넣지 않으므로 속성을 직접 얹는다.
 * 두 사건 모두 편집기의 `addImageBlobHook`를 지나므로(FR-POST-09) 화면의 알림만 뜨고 본문은 그대로여야 한다.
 */
async function sendImageFile(page: Page, kind: 'paste' | 'drop'): Promise<void> {
  await expectEditFormShown(page);
  await wysiwygBody(page).click();
  await page.evaluate(({ kind }: { kind: 'paste' | 'drop' }) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(
      new File(kind === 'paste' ? [new Uint8Array([0x89, 0x50, 0x4e, 0x47])] : [new Uint8Array([0xff, 0xd8, 0xff])], kind === 'paste' ? 'paste.png' : 'drop.jpg', {
        type: kind === 'paste' ? 'image/png' : 'image/jpeg',
      }),
    );

    const target = document.querySelector('.toastui-editor-ww-container .ProseMirror') as HTMLElement;
    if (kind === 'paste') {
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: dataTransfer });
      target.dispatchEvent(event);
      return;
    }
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, { kind });
}

/** 화면 브라우저 `window`의 실행 표지 값(NFR-SEC-04). 본문 코드가 실행되지 않으면 `undefined`다. */
function marker(page: Page, name: string): Promise<unknown> {
  return page.evaluate((key: string) => (window as never as Record<string, unknown>)[key], name);
}

/* -------------------------------------------------------------------------- */
/* FR-POST-03: 쓸 수 있는 카테고리만                                                          */
/* -------------------------------------------------------------------------- */

test.describe('카테고리 선택', () => {
  test('FR-POST-03 쓰기 권한이 있는 카테고리만 선택지에 보인다', async ({ page }) => {
    // 회원: 관리자가 쓰는 카테고리(공지사항)는 선택지에 없다.
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await selectOf(mainArea(page), '카테고리').click();
    await expect(page.getByRole('option', { name: E2E_CATEGORIES.chat, exact: true })).toBeVisible();
    await expect(page.getByRole('option', { name: E2E_CATEGORIES.qa, exact: true })).toBeVisible();
    // 하위는 "상위 › 하위"로 표시(04-screens §4).
    await expect(page.getByRole('option', { name: `${E2E_CATEGORIES.qa} › ${E2E_CATEGORIES.backend}`, exact: true })).toBeVisible();
    await expect(page.getByRole('option', { name: E2E_CATEGORIES.notice, exact: true })).toHaveCount(0);

    // 관리자: 관리자 권한 카테고리도 고를 수 있다.
    await logout(page);
    await login(page, E2E_USERS.admin);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await selectOf(mainArea(page), '카테고리').click();
    await expect(page.getByRole('option', { name: E2E_CATEGORIES.notice, exact: true })).toBeVisible();
  });

  test('04-screens §2 ?categoryId는 미리 선택되고, 쓸 수 없는 카테고리는 고르지 않는다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    const categoryId = await categoryIdOf(E2E_CATEGORIES.chat);
    await page.goto(`/posts/new?categoryId=${categoryId}`);
    await expectEditFormShown(page);
    await expect(selectOf(mainArea(page), '카테고리')).toContainText(E2E_CATEGORIES.chat);

    const noticeId = await categoryIdOf(E2E_CATEGORIES.notice);
    await page.goto(`/posts/new?categoryId=${noticeId}`);
    await expectEditFormShown(page);
    await expect(selectOf(mainArea(page), '카테고리')).not.toContainText(E2E_CATEGORIES.notice);
  });
});

/* -------------------------------------------------------------------------- */
/* FR-POST-04·05: Markdown 원문 저장, 수정                                                  */
/* -------------------------------------------------------------------------- */

test.describe('작성과 수정', () => {
  test('FR-POST-04 WYSIWYG로 열리고 마크다운 모드로 바꿀 수 있다(저장된 본문은 Markdown 원문)', async ({ page }) => {
    const title = '마크다운 원문으로 저장되는 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');

    // FR-POST-04: 편집기는 WYSIWYG 모드로 열린다.
    await expectEditFormShown(page);
    await expect(wysiwygBody(page)).toBeVisible();

    await fillForm(page, { category: E2E_CATEGORIES.chat, title });
    await typeMarkdown(page, '**굵게** 와 `기호`를 넣습니다.');
    await save(page, title);

    // 저장된 본문은 Markdown 원문이고, 상세에서는 서식으로 보인다.
    const bodyMd = await bodyMdOf(title);
    expect(bodyMd).toContain('**굵게**');
    expect(bodyMd).toContain('`기호`');
    await expect(mainArea(page).locator('strong')).toHaveText('굵게');
    await expect(mainArea(page).locator('code')).toHaveText('기호');
  });

  test('FR-POST-05 수정 화면은 기존 값을 채우고, 고치면 수정일이 생긴다', async ({ page }) => {
    const title = '세 가지를 다 고친 글';
    const postId = await createTestPost({ title, bodyMd: '바뀌기 전 본문입니다.', category: E2E_CATEGORIES.chat, author: 'userA' });
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);

    // 기존 값이 채워진다.
    await expectEditFormShown(page);
    await expect(field(page, 'title')).toHaveValue(title);
    await expect(selectOf(mainArea(page), '카테고리')).toContainText(E2E_CATEGORIES.chat);
    await expect(wysiwygBody(page)).toContainText('바뀌기 전 본문입니다.');

    await field(page, 'title').fill('제목까지 고친 글');
    await typeWysiwyg(page, ' 본문도 이어서 고칩니다.');
    await chooseOption(page, mainArea(page), '카테고리', E2E_CATEGORIES.qa);
    await save(page, '제목까지 고친 글');

    const bodyMd = await bodyMdOf('제목까지 고친 글');
    expect(bodyMd).toContain('본문도 이어서 고칩니다.');
    // 상세에 수정일이 뜬다(FR-POST-05).
    await expect(mainArea(page).getByText('수정일', { exact: false })).toBeVisible();

    const { rows: categoryRows } = await e2ePool().query(
      'select c.name from posts p join categories c on c.id = p.category_id where p.title = $1',
      ['제목까지 고친 글'],
    );
    expect(String(categoryRows[0].name)).toBe(E2E_CATEGORIES.qa);

    // 다른 테스트(서랍 필터로 행을 세는 것)가 이 글에 흔들리지 않게 카테고리를 되돌린다.
    await e2ePool().query('update posts set category_id = $1 where id = $2', [
      await categoryIdOf(E2E_CATEGORIES.chat),
      postId,
    ]);
  });

  test('FR-PERM-02 수정 권한이 없는 글의 수정 화면은 상세로 돌려보낸다', async ({ page }) => {
    const title = '남의 글 수정 시도';
    const postId = await createTestPost({ title, author: 'userB' });
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);

    // 수정 화면이 떠야(편집기 청크까지 받아와야) 상세로 돌려보낸다.
    await expect(detailTitle(page)).toHaveText(title, { timeout: EDIT_FORM_TIMEOUT });
    await expect(mainArea(page).getByRole('button', { name: '저장', exact: true })).toHaveCount(0);
  });
});

/* -------------------------------------------------------------------------- */
/* FR-POST-08: 저장하지 않고 떠날 때 확인                                                     */
/* -------------------------------------------------------------------------- */

test.describe('이탈 경고', () => {
  test('FR-POST-08 저장하지 않고 다른 화면으로 가면 확인 대화상자', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await field(page, 'title').fill('아직 저장하지 않은 제목');

    // 대화상자는 라우터 가드가 열므로, 누르는 것과 동시에 처리해야 한다(누른 뒤에 기다리면 화면이 막힌다).
    const dialogs: { type: string; message: string }[] = [];
    let leave = false;
    page.on('dialog', async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      if (leave) await dialog.accept();
      else await dialog.dismiss();
    });

    // 취소(확인하지 않음) → 같은 화면에 입력한 값이 그대로 있다.
    await appBar(page).getByRole('link', { name: '게시판' }).click();
    await expect(page).toHaveURL('/posts/new');
    await expect(field(page, 'title')).toHaveValue('아직 저장하지 않은 제목');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].type).toBe('confirm');
    expect(dialogs[0].message).toContain('저장하지 않은 내용이 있습니다.');

    // 확인 → 화면을 떠난다.
    leave = true;
    await appBar(page).getByRole('link', { name: '게시판' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();
    expect(dialogs.map((dialog) => dialog.type)).toEqual(['confirm', 'confirm']);
  });

  test('FR-POST-08 저장하지 않은 채 탭을 닫으면 브라우저가 확인한다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await field(page, 'title').fill('닫기 전에 확인하는 제목');

    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.type());
      await dialog.accept(); // 확인하면 탭이 닫힌다.
    });

    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    expect(dialogs).toEqual(['beforeunload']);
  });

  test('FR-POST-08 저장한 뒤에는 확인하지 않는다', async ({ page }) => {
    const title = '저장 후에는 경고 없는 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await fillForm(page, { category: E2E_CATEGORIES.chat, title });
    await typeWysiwyg(page, '저장까지 마친 본문입니다.');
    await save(page, title);

    const dialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });

    // 저장 뒤에는 상세 → 목록으로 그냥 나선다.
    await appBar(page).getByRole('link', { name: '게시판' }).click();
    await expect(mainArea(page).getByRole('heading', { name: '글 목록' })).toBeVisible();

    // 새로 고침·탭 닫기도 확인하지 않는다.
    await page.goto('/posts/new');
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    expect(dialogs).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* FR-POST-07·09, NFR-SEC-04                                                              */
/* -------------------------------------------------------------------------- */

test.describe('입력 검증과 본문 보안', () => {
  test('FR-POST-07 제목 201자는 서버에 보내지 않고 칸 아래에 보인다', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/posts') requests.push(request.url());
    });

    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await fillForm(page, { category: E2E_CATEGORIES.chat, title: '가'.repeat(201) });
    await typeWysiwyg(page, '본문은 짧지만 제목이 깁니다.');

    await saveButton(page).click();
    await expect(fieldError(page, 'title')).toContainText('제목은 1~200자여야 합니다.');
    await expect(page).toHaveURL('/posts/new');
    expect(requests, '제목 201자는 서버에 보내지 않는다').toEqual([]);

    // 200자는 통과한다(경계 값).
    await field(page, 'title').fill('나'.repeat(200));
    await save(page, '나'.repeat(200));
    expect(requests).toHaveLength(1);
  });

  test('FR-POST-09 이미지를 붙여 넣기·끌어 놓으면 알림만 보이고 본문은 그대로다', async ({ page }) => {
    const title = '이미지를 넣으려 한 글';
    const sentence = '이미지 대신 남아 있는 문장입니다.';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await fillForm(page, { category: E2E_CATEGORIES.chat, title });
    await typeWysiwyg(page, sentence);

    await sendImageFile(page, 'paste');
    await expectNotify(page, '이미지 업로드는 지원하지 않습니다');
    await sendImageFile(page, 'drop');
    await expectNotify(page, '이미지 업로드는 지원하지 않습니다');

    // 본문에 이미지가 들어가지 않는다.
    await expect(wysiwygBody(page).locator('img')).toHaveCount(0);
    await save(page, title);

    const bodyMd = await bodyMdOf(title);
    expect(bodyMd).toContain(sentence);
    expect(bodyMd).not.toContain('![');
    expect(bodyMd).not.toContain('data:image');
  });

  test('FR-POST-09 외부 주소 이미지 링크는 저장된다', async ({ page }) => {
    const title = '외부 주소 이미지를 넣은 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await fillForm(page, { category: E2E_CATEGORIES.chat, title });
    await typeMarkdown(page, '![그림](https://example.com/board.png)');
    await save(page, title);

    expect(await bodyMdOf(title)).toContain('https://example.com/board.png');
    await expect(mainArea(page).locator('img')).toHaveAttribute('src', 'https://example.com/board.png');
  });

  test('NFR-SEC-04 편집기에서 본문에 넣은 <script>는 실행되지 않는다', async ({ page }) => {
    const title = '스크립트를 넣은 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await fillForm(page, { category: E2E_CATEGORIES.chat, title });
    await typeMarkdown(page, '스크립트 앞에 있는 문장입니다.\n\n<script>window.__board_xss = 1<' + '/script>');

    // 편집기 스스로도 실행하지 않는다.
    expect(await marker(page, '__board_xss')).toBeUndefined();
    await save(page, title);

    // 상세(다른 회원이 보는 화면)에서도 실행되지 않는다.
    await expect(mainArea(page).getByText('스크립트 앞에 있는 문장입니다.', { exact: true })).toBeVisible();
    expect(await marker(page, '__board_xss')).toBeUndefined();
    await expect(page.locator('script', { hasText: '__board_xss' })).toHaveCount(0);

    // 남의 브라우저에서도 같은 답인지 다른 회원으로 다시 본다.
    await logout(page);
    await login(page, E2E_USERS.userB);
    await openPost(page, title);
    expect(await marker(page, '__board_xss')).toBeUndefined();
    await expect(page.locator('script', { hasText: '__board_xss' })).toHaveCount(0);
  });

  test('NFR-SEC-04 상세에서 본문의 HTML 실행 코드(script·onerror·javascript:)는 작동하지 않는다', async ({ page }) => {
    const title = '본문에 HTML 실행 코드를 넣은 글';
    const postId = await createTestPost({
      title,
      author: 'userA',
      bodyMd: [
        '이 문장은 그대로 보여야 합니다.',
        '',
        '<script>window.__board_xss_script = 1<' + '/script>',
        '<img src="data:image/png;base64,zzz" onerror="window.__board_xss_error = 1">',
        '<a href="javascript:window.__board_xss_link = 1">자바스크립트 링크</a>',
      ].join('\n'),
    });

    // 본문을 읽는 사람은 작성자가 아니다(다른 회원의 브라우저에서 판정한다).
    await login(page, E2E_USERS.userB);
    await page.goto(`/posts/${postId}`);
    await expect(mainArea(page).getByText('이 문장은 그대로 보여야 합니다.', { exact: true })).toBeVisible();

    // `onerror`는 이미지를 못 읽을 때 asynchronously 뜨므로, 그 사건이 끝나기를 기다린 뒤 표지 값을 본다.
    // (차단되지 않으면 표지가 찍히고, 이미지가 아예 없으면 마지막 문구로 떨어진다.)
    const outcome = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const started = Date.now();
          const check = (): void => {
            if ((window as never as Record<string, unknown>).__board_xss_error === 1) {
              resolve('onerror가 실행됐다');
              return;
            }
            if (Array.from(document.images).some((img) => img.complete && img.naturalWidth === 0)) {
              resolve('실행 코드를 거른 채 이미지를 못 읽었다');
              return;
            }
            if (Date.now() - started > 5000) {
              resolve('이미지 로드 실패 사건을 보지 못했다');
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
    );
    expect(outcome).toBe('실행 코드를 거른 채 이미지를 못 읽었다');

    expect(await marker(page, '__board_xss_script'), '본문의 script가 실행됐다').toBeUndefined();
    expect(await marker(page, '__board_xss_error'), '본문의 onerror가 실행됐다').toBeUndefined();
    expect(await marker(page, '__board_xss_link'), 'javascript: 링크가 살아 있다').toBeUndefined();
    await expect(page.locator('script', { hasText: '__board_xss' })).toHaveCount(0);
    await expect(mainArea(page).locator('a[href^="javascript:"]')).toHaveCount(0);
  });
});

/* -------------------------------------------------------------------------- */
/* NFR-UX-02: 작은 화면                                                                 */
/* -------------------------------------------------------------------------- */

test.describe('작은 화면', () => {
  test('작은 화면 @narrow — 편집 화면이 가로로 넘치지 않는다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await expectNoHorizontalOverflow(page);

    // 긴 단어가 있어도 본문 칸이 화면을 밀지 않는다.
    await typeWysiwyg(page, 'https://example.com/' + 'a'.repeat(60));
    await expectNoHorizontalOverflow(page);
  });
});
