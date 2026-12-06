import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

import {
  appBar,
  attachmentsOfTitle,
  chooseOption,
  closeE2ePool,
  createTestAttachment,
  createTestPost,
  detailTitle,
  E2E_CATEGORIES,
  E2E_USERS,
  expectEditFormShown,
  expectNoHorizontalOverflow,
  expectNotify,
  field,
  login,
  logout,
  mainArea,
  snackbar,
  truncateAttachments,
} from './helpers';

/**
 * 첨부 파일 화면 e2e(05-plan I-5.2, 요구사항 1.1 FR-ATT-01~06).
 * 작성 화면의 **대기 목록**(FR-ATT-01)·수정 화면의 **바로 올리기**(FR-ATT-01)·첨부 삭제(FR-ATT-02)·
 * 크기와 개수 한도(FR-ATT-03)·허용하지 않는 확장자(FR-ATT-04)·비회원의 내려받기(FR-ATT-05)·
 * 이미지를 `<img>`로 보이지 않음과 편집기의 파일 막기(FR-ATT-06)·본문에 넣지 않음(FR-POST-09)·
 * 파일만 고르고 떠날 때 확인(FR-POST-08)·남의 글 상세에 첨부 단추가 없음(FR-PERM-06)·
 * 파일 이름의 HTML 글자(NFR-SEC-04)·긴 파일 이름의 360px(NFR-UX-02).
 *
 * 서버 한도는 `playwright.config.ts`가 작게 잡는다(1MB·3개). 화면이 미리 막는 기준과 서버가 거부하는 기준이 같다.
 * 첨부는 각 테스트가 자기 글(`createTestPost`)에 얹고 `afterEach`로 비운다.
 */

/** e2e 서버의 첨부 한도(`playwright.config.ts`의 `ATTACHMENT_MAX_BYTES`·`ATTACHMENT_MAX_COUNT`). */
const MAX_BYTES = 1024 * 1024;
const MAX_COUNT = 3;

/** 서버가 알려 주는 한도 문구(03-api §9 1번). 화면이 미리 막을 때도 같은 문구를 쓴다. */
const SIZE_MESSAGE = '파일이 너무 큽니다(최대 1MB).';
const COUNT_MESSAGE = `첨부 파일은 글당 ${MAX_COUNT}개까지입니다.`;

test.afterEach(truncateAttachments);
test.afterAll(closeE2ePool);

/* -------------------------------------------------------------------------- */
/* 화면에 닿는 헬퍼                                                            */
/* -------------------------------------------------------------------------- */

type FileFixture = { name: string; mimeType: string; buffer: Buffer };

/** `setInputFiles({ name, mimeType, buffer })`에 바로 넘기는 파일(실제 디스크에 파일을 만들지 않는다 — 05-plan I-5.2). */
function fileFixture(name: string, size: number, mimeType = 'application/pdf'): FileFixture {
  return { name, mimeType, buffer: Buffer.alloc(size, 0x61) };
}

const PNG_FIXTURE = { name: '그림.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) };

/** 수정·작성 화면의 숨긴 파일 선택 칸(04-screens §4). `setInputFiles`는 숨은 input에도 동작한다. */
function fileInput(page: Page): Locator {
  return page.locator('input[name="attachments"]');
}

async function pickFiles(page: Page, files: FileFixture[]): Promise<void> {
  await fileInput(page).setInputFiles(files.map((file) => ({ name: file.name, mimeType: file.mimeType, buffer: file.buffer })));
}

/** 작성·수정 화면과 상세의 첨부 목록(`.attachment-list`). 행마다 이름·크기·단추가 있다. */
function attachmentList(page: Page): Locator {
  return mainArea(page).locator('.attachment-list');
}

function attachmentRow(page: Page, name: string): Locator {
  return attachmentList(page).locator('li').filter({ hasText: name });
}

/**
 * 첨부 행이 **자기 칸보다 넓어지지** 않는지 본다(NFR-UX-02).
 * `documentElement.scrollWidth`만 보면 줄을 바꾸는 규칙(`word-break`)을 없애도 실패하지 않는다(변형 확인 M13·M14).
 * 넘치는 글자가 칸 밖으로 나가만 있고 문서 폭은 그대로이기 때문이라, 행 자체의 `scrollWidth`로 판정한다.
 */
async function expectAttachmentRowsFit(page: Page): Promise<void> {
  await expectNoHorizontalOverflow(page);
  const rows = mainArea(page).locator('.attachment-row');
  await expect(rows.first()).toBeVisible();
  const widths = await rows.evaluateAll((elements) =>
    elements.map((element) => ({ scroll: element.scrollWidth, client: element.clientWidth })),
  );
  for (const { scroll, client } of widths) {
    expect(scroll, `첨부 행이 칸보다 ${scroll - client}px 넓습니다(줄을 바꿔야 한다)`).toBeLessThanOrEqual(client + 1);
  }
}

/** 상세의 첨부 링크(링크 문구는 파일 이름 그대로 — 04-screens §4). */
function attachmentLink(page: Page, name: string): Locator {
  return mainArea(page).getByRole('link', { name, exact: true });
}

/** 알림 문구를 부분 일치로 본다(한 줄에 파일 이름과 이유가 같이 들어 있다). */
async function expectNotifyContains(page: Page, text: string): Promise<void> {
  await expect(snackbar(page)).toContainText(text, { timeout: 10_000 });
}

/** WYSIWYG 모드 본문. 편집기에 실제로 타이프하게 한다(edit.spec.ts와 같은 로케이터). */
function wysiwygBody(page: Page): Locator {
  return mainArea(page).locator('.toastui-editor-ww-container .ProseMirror');
}

async function typeWysiwyg(page: Page, text: string): Promise<void> {
  await expectEditFormShown(page);
  await wysiwygBody(page).click();
  await page.keyboard.type(text, { delay: 15 });
}

async function saveButton(page: Page): Promise<void> {
  await mainArea(page).getByRole('button', { name: '저장', exact: true }).click();
}

/**
 * 편집기에 파일을 끌어 놓는다(edit.spec.ts의 `sendImageFile`과 같은 합성 사건).
 * 반환값은 그 사건이 **잡혔는지**(`defaultPrevented`). 잡히지 않으면 편집기가 파일을 스스로 처리한 것이다(FR-ATT-06 위반).
 */
async function dropFileOnEditor(page: Page, fixture: FileFixture): Promise<boolean> {
  return page.evaluate(
    ({ name, mimeType, bytes }: { name: string; mimeType: string; bytes: number[] }) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }));
      const target = document.querySelector('.toastui-editor-ww-container .ProseMirror') as HTMLElement;
      const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { name: fixture.name, mimeType: fixture.mimeType, bytes: Array.from(fixture.buffer) },
  );
}

/**
 * 첨부를 올리러 서버에 나가는 요청만 센다. FR-ATT-03·FR-ATT-04는 **화면이 미리 막는** 것이 기준이다(04-screens §4).
 * 서버가 같은 문구로 거부해도 테스트가 지나가지 않게, 요청이 나가지 않는 것을 같이 확인한다.
 */
function uploadRequests(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/posts\/\d+\/attachments$/.test(new URL(request.url()).pathname)) {
      sent.push(new URL(request.url()).pathname);
    }
  });
  return sent;
}

/** `window.confirm`을 다루는 대화상자 기록(취소/확인 순서를 같이 본다). */
function recordDialogs(page: Page, accept: () => boolean): string[] {
  const seen: string[] = [];
  page.on('dialog', async (dialog) => {
    seen.push(dialog.message());
    if (accept()) await dialog.accept();
    else await dialog.dismiss();
  });
  return seen;
}

/* -------------------------------------------------------------------------- */
/* FR-ATT-01: 작성 화면의 대기 목록, 수정 화면의 바로 올리기                              */
/* -------------------------------------------------------------------------- */

test.describe('첨부 추가', () => {
  test('FR-ATT-01 작성 화면에서 파일 둘을 고르고 저장하면 상세에 두 첨부(이름·크기)가 있고 수정일이 보이지 않는다', async ({
    page,
  }) => {
    const title = '첨부를 함께 저장한 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await chooseOption(page, mainArea(page), '카테고리', E2E_CATEGORIES.chat);
    await field(page, 'title').fill(title);
    await typeWysiwyg(page, '본문도 함께 적고 파일을 고릅니다.');

    // 안내 문구는 서버 정책대로(03-api §9 7번). 확장자 목록을 클라이언트에 다시 적지 않는다.
    await expect(mainArea(page).getByText('파일당 최대 1MB, 글당 3개', { exact: false })).toBeVisible();

    await pickFiles(page, [fileFixture('보고서.pdf', 1024), fileFixture('자료.zip', 512, 'application/zip')]);
    // 아직 올리지 않았으므로 **대기 목록**(이름·크기·[빼기])이다.
    await expect(attachmentRow(page, '보고서.pdf')).toContainText('1KB');
    await expect(attachmentRow(page, '자료.zip')).toContainText('512B');
    await expect(attachmentRow(page, '보고서.pdf').getByRole('button', { name: '보고서.pdf 빼기' })).toBeVisible();

    await saveButton(page);
    await expect(detailTitle(page)).toHaveText(title);

    // 상세: `첨부 파일 (2)` 안에 이름 링크와 크기. 첨부를 함께 올려도 수정일은 생기지 않는다(FR-ATT-01).
    await expect(mainArea(page).getByRole('heading', { name: '첨부 파일 (2)' })).toBeVisible();
    await expect(attachmentLink(page, '보고서.pdf')).toBeVisible();
    await expect(attachmentLink(page, '자료.zip')).toBeVisible();
    // FR-ATT-05: 상세 행에도 이름과 크기가 있다.
    await expect(attachmentRow(page, '보고서.pdf')).toContainText('1KB');
    await expect(attachmentRow(page, '자료.zip')).toContainText('512B');
    await expect(mainArea(page).getByText('수정일', { exact: false })).toHaveCount(0);

    const rows = await attachmentsOfTitle(title);
    expect(rows.map((row) => row.filename)).toEqual(['보고서.pdf', '자료.zip']);
    expect(rows.map((row) => row.sizeBytes)).toEqual([1024, 512]);
  });

  test('FR-ATT-01 대기 목록에서 파일을 빼면 올리지 않는다', async ({ page }) => {
    const title = '대기 파일 하나를 뺀 글';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await chooseOption(page, mainArea(page), '카테고리', E2E_CATEGORIES.chat);
    await field(page, 'title').fill(title);
    await typeWysiwyg(page, '파일 하나를 뺐습니다.');

    await pickFiles(page, [fileFixture('남길 파일.txt', 32, 'text/plain'), fileFixture('뺄 파일.txt', 32, 'text/plain')]);
    await attachmentRow(page, '뺄 파일.txt').getByRole('button', { name: '뺄 파일.txt 빼기' }).click();
    await expect(attachmentRow(page, '뺄 파일.txt')).toHaveCount(0);

    await saveButton(page);
    await expect(detailTitle(page)).toHaveText(title);
    const rows = await attachmentsOfTitle(title);
    expect(rows.map((row) => row.filename)).toEqual(['남길 파일.txt']);
  });

  test('FR-ATT-01 수정 화면에서 고른 파일은 바로 올라가 목록에 더해진다', async ({ page }) => {
    const title = '수정 화면에서 첨부를 더한 글';
    const postId = await createTestPost({ title, author: 'userA' });
    await createTestAttachment(postId, '먼저 있는 첨부.md', Buffer.from('# 먼저'));

    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);
    await expectEditFormShown(page);
    await expect(attachmentRow(page, '먼저 있는 첨부.md')).toBeVisible();

    await pickFiles(page, [fileFixture('나중에 더한 첨부.pdf', 2048)]);
    await expectNotify(page, '첨부했습니다.');
    await expect(attachmentRow(page, '나중에 더한 첨부.pdf')).toContainText('2KB');

    // 바로 서버에 반영되므로 화면을 떠나지 않아도 목록이 DB와 같다(순서는 id 순).
    expect((await attachmentsOfTitle(title)).map((row) => row.filename)).toEqual(['먼저 있는 첨부.md', '나중에 더한 첨부.pdf']);

    // 수정화면을 다시 불러도 남아 있다. 첨부는 dirty에 넣지 않으므로 확인 대화상자도 없다.
    await page.reload();
    await expectEditFormShown(page);
    await expect(attachmentRow(page, '나중에 더한 첨부.pdf')).toBeVisible();
  });
});

/* -------------------------------------------------------------------------- */
/* FR-ATT-02: 첨부 삭제                                                              */
/* -------------------------------------------------------------------------- */

test('FR-ATT-02 수정 화면의 [삭제]는 확인 대화상자를 거쳐 목록과 상세에서 사라진다', async ({ page }) => {
  const title = '첨부를 지운 글';
  const postId = await createTestPost({ title, author: 'userA' });
  await createTestAttachment(postId, '남기는 첨부.md', Buffer.from('# 남김'));
  const doomed = await createTestAttachment(postId, '지울 첨부.pdf', Buffer.from('삭제 대상'));

  let accept = false;
  const dialogs = recordDialogs(page, () => accept);

  await login(page, E2E_USERS.userA);
  await page.goto(`/posts/${postId}/edit`);
  await expectEditFormShown(page);

  // 확인하지 않으면 그대로 있다(FR-ATT-02의 확인).
  await attachmentRow(page, '지울 첨부.pdf').getByRole('button', { name: '지울 첨부.pdf 삭제' }).click();
  await expect(attachmentRow(page, '지울 첨부.pdf')).toBeVisible();
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]).toBe(`첨부 파일 "지울 첨부.pdf"을(를) 삭제할까요?`);

  // 확인하면 목록에서 빠진다.
  accept = true;
  await attachmentRow(page, '지울 첨부.pdf').getByRole('button', { name: '지울 첨부.pdf 삭제' }).click();
  await expect(attachmentRow(page, '지울 첨부.pdf')).toHaveCount(0);
  await expectNotify(page, '삭제했습니다.');
  expect((await attachmentsOfTitle(title)).map((row) => row.filename)).toEqual(['남기는 첨부.md']);

  // 상세에서도 사라진다(내려받을 수 없음은 서버 테스트에서 확인한다).
  await page.goto(`/posts/${postId}`);
  await expect(detailTitle(page)).toHaveText(title);
  await expect(mainArea(page).getByRole('heading', { name: '첨부 파일 (1)' })).toBeVisible();
  await expect(attachmentLink(page, doomed.filename)).toHaveCount(0);
  await expect(attachmentLink(page, '남기는 첨부.md')).toBeVisible();
});

/* -------------------------------------------------------------------------- */
/* FR-ATT-03·FR-ATT-04: 화면이 미리 막는 한도                                                   */
/* -------------------------------------------------------------------------- */

test.describe('한도와 허용 형식', () => {
  test('FR-ATT-03 한도(1MB)를 넘는 파일은 이유를 보이고 목록에 더하지 않는다', async ({ page }) => {
    const title = '너무 큰 첨부를 고른 글';
    const postId = await createTestPost({ title, author: 'userA' });
    const requests = uploadRequests(page);
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);
    await expectEditFormShown(page);

    await pickFiles(page, [fileFixture('너무 큰 파일.pdf', MAX_BYTES + 1)]);
    await expectNotify(page, `너무 큰 파일.pdf: ${SIZE_MESSAGE}`);
    await expect(attachmentRow(page, '너무 큰 파일.pdf')).toHaveCount(0);
    expect(await attachmentsOfTitle(title)).toHaveLength(0);
    // 서버가 같은 문구로 거부해도 이 테스트는 지나가지 않는다: 화면이 **보내기 전에** 막는다.
    expect(requests, '한도를 넘는 파일은 서버에 보내지 않는다').toEqual([]);
  });

  test('FR-ATT-03 개수 한도(3개)가 채워지면 네 번째는 이유를 보인다', async ({ page }) => {
    const title = '첨부 한도를 채운 글';
    const postId = await createTestPost({ title, author: 'userA' });
    for (const name of ['첨부 1.pdf', '첨부 2.pdf', '첨부 3.pdf']) {
      await createTestAttachment(postId, name, fileFixture(name, 16).buffer);
    }

    const requests = uploadRequests(page);
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);
    await expectEditFormShown(page);
    await expect(attachmentList(page).locator('li')).toHaveCount(MAX_COUNT);

    await pickFiles(page, [fileFixture('네 번째.pdf', 16)]);
    await expectNotify(page, `네 번째.pdf: ${COUNT_MESSAGE}`);
    await expect(attachmentRow(page, '네 번째.pdf')).toHaveCount(0);

    // 작성 화면은 **대기 파일까지 합쳐** 센다(04-screens §4). 한 번에 넷을 고르면 넷째만 거부된다.
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await pickFiles(page, [
      fileFixture('대기 1.pdf', 16),
      fileFixture('대기 2.pdf', 16),
      fileFixture('대기 3.pdf', 16),
      fileFixture('대기 4.pdf', 16),
    ]);
    await expectNotify(page, `대기 4.pdf: ${COUNT_MESSAGE}`);
    await expect(attachmentList(page).locator('li')).toHaveCount(MAX_COUNT);
    expect(requests, '한도를 넘는 파일은 서버에 보내지 않는다').toEqual([]);
  });

  test('FR-ATT-04 허용하지 않는 확장자(.exe)는 이유를 보인다', async ({ page }) => {
    const title = 'exe를 고른 글';
    const postId = await createTestPost({ title, author: 'userA' });
    const requests = uploadRequests(page);
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);
    await expectEditFormShown(page);

    await pickFiles(page, [{ name: '프로그램.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }]);
    expect(requests, '허용하지 않는 형식은 서버에 보내지 않는다').toEqual([]);
    await expectNotifyContains(page, '프로그램.exe: 허용하지 않는 파일 형식입니다');
    await expect(attachmentRow(page, '프로그램.exe')).toHaveCount(0);
    expect(await attachmentsOfTitle(title)).toHaveLength(0);
  });

  test('FR-ATT-04 [파일 선택] 단추가 숨긴 선택 칸을 열리고, 선택 칸의 `accept`는 정책 목록이다', async ({ page }) => {
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);

    // 정책에서 만든 `accept`(04-screens §4). 목록 전체를 클라이언트에 다시 적지 않는다.
    const accept = await fileInput(page).getAttribute('accept');
    expect(accept?.split(',')).toContain('.pdf');
    expect(accept?.split(',')).toContain('.7z');

    const chooser = page.waitForEvent('filechooser');
    await mainArea(page).getByRole('button', { name: '파일 선택' }).click();
    const picked = await chooser;
    expect(picked.isMultiple()).toBe(true);
    await picked.setFiles([fileFixture('단추로 고른 파일.txt', 16, 'text/plain')]);
    await expect(attachmentRow(page, '단추로 고른 파일.txt')).toBeVisible();
  });
});

/* -------------------------------------------------------------------------- */
/* FR-ATT-05·FR-ATT-06: 내려받기, 본문에 넣지 않기                                            */
/* -------------------------------------------------------------------------- */

test.describe('내려받기와 본문에 넣지 않기', () => {
  test('FR-ATT-05 비회원이 상세의 파일 이름 링크를 누르면 이름과 내용이 그대로 내려받는다', async ({ page }) => {
    const title = '비회원이 내려받는 글';
    const postId = await createTestPost({ title, author: 'userA' });
    const content = Buffer.from('한글 첨부 내용입니다. 바이트가 그대로 가야 합니다.', 'utf8');
    await createTestAttachment(postId, '첨부 보고서.pdf', content);

    // 글 보기와 같은 권한(01-permissions §3): 로그인하지 않아도 내려받을 수 있다.
    await page.goto(`/posts/${postId}`);
    const link = attachmentLink(page, '첨부 보고서.pdf');
    await expect(link).toBeVisible();
    // 04-screens §4: 링크 문구는 파일 이름 그대로다.
    await expect(link).toHaveText('첨부 보고서.pdf');

    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe('첨부 보고서.pdf');
    const path = await download.path();
    if (path === null) throw new Error('내려받은 파일을 찾지 못했다');
    expect(readFileSync(path)).toEqual(content);
  });

  test('FR-ATT-06 이미지 첨부는 상세 화면에 <img>로 보이지 않는다', async ({ page }) => {
    const title = 'png 첨부가 있는 글';
    const postId = await createTestPost({ title, author: 'userA', bodyMd: '본문에는 이미지를 넣지 않았습니다.' });
    await createTestAttachment(postId, PNG_FIXTURE.name, PNG_FIXTURE.buffer);

    await page.goto(`/posts/${postId}`);
    await expect(attachmentLink(page, PNG_FIXTURE.name)).toBeVisible();
    // 링크 문구만 있고 그림 태그는 없다(FR-ATT-06).
    await expect(mainArea(page).locator('img')).toHaveCount(0);
  });

  test('FR-ATT-06 편집기에 PDF 파일을 끌어 놓으면 첨부 칸을 안내하고 본문은 그대로다', async ({ page }) => {
    const sentence = '끌어 놓기 전에 적어 둔 문장입니다.';
    await login(page, E2E_USERS.userA);
    await page.goto('/posts/new');
    await expectEditFormShown(page);
    await typeWysiwyg(page, sentence);

    const prevented = await dropFileOnEditor(page, fileFixture('설명서.pdf', 64));
    expect(prevented, 'capture 단계에서 잡아 편집기가 파일을 처리하지 않게 한다').toBe(true);

    await expectNotify(page, '파일은 아래 첨부 파일 칸에서 올려 주세요.');
    // 본문은 그대로이고 파일이 링크·그림으로 바뀌지 않는다.
    await expect(wysiwygBody(page)).toContainText(sentence);
    await expect(wysiwygBody(page).locator('a')).toHaveCount(0);
    await expect(wysiwygBody(page).locator('img')).toHaveCount(0);
  });

  test('NFR-SEC-04 첨부 파일 이름의 HTML 코드는 상세·수정 화면에서 글자로만 보이고 실행되지 않는다', async ({ page }) => {
    const filename = '<img src=x onerror=window.__board_xss_name=1>.pdf';
    const title = '위험한 이름의 첨부가 있는 글';
    const postId = await createTestPost({ title, author: 'userA' });
    await createTestAttachment(postId, filename, Buffer.from('이름만 문제인 파일'));

    // 읽는 사람은 작성자가 아니다(남의 회원의 브라우저에서 판정한다).
    await login(page, E2E_USERS.userB);
    await page.goto(`/posts/${postId}`);
    await expect(detailTitle(page)).toHaveText(title);
    await expect(mainArea(page).getByText(filename, { exact: true })).toBeVisible();
    await expect(mainArea(page).locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as never as Record<string, unknown>).__board_xss_name)).toBeUndefined();

    // 소유자의 수정 화면도 같다(파일 이름은 `{{ }}`로만 출력한다).
    await logout(page);
    await login(page, E2E_USERS.userA);
    await page.goto(`/posts/${postId}/edit`);
    await expectEditFormShown(page);
    await expect(attachmentRow(page, filename)).toContainText(filename);
    await expect(mainArea(page).locator('img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as never as Record<string, unknown>).__board_xss_name)).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/* FR-POST-08·FR-PERM-06, NFR-UX-02                                                     */
/* -------------------------------------------------------------------------- */

test('FR-POST-08 작성 화면에서 파일만 골라도 저장하지 않고 떠나면 확인한다', async ({ page }) => {
  await login(page, E2E_USERS.userA);
  await page.goto('/posts/new');
  await expectEditFormShown(page);

  await pickFiles(page, [fileFixture('아직 안 올린 파일.txt', 16, 'text/plain')]);
  await expect(attachmentRow(page, '아직 안 올린 파일.txt')).toBeVisible();

  const dialogs = recordDialogs(page, () => false);
  await appBar(page).getByRole('link', { name: '게시판' }).click();
  await expect(page).toHaveURL('/posts/new');
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]).toContain('저장하지 않은 내용이 있습니다.');

  // 대기 파일을 빼면 확인하지 않는다.
  await attachmentRow(page, '아직 안 올린 파일.txt').getByRole('button', { name: '아직 안 올린 파일.txt 빼기' }).click();
  await appBar(page).getByRole('link', { name: '게시판' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(dialogs).toHaveLength(1);
});

test('FR-PERM-06 남의 글 상세에는 첨부 삭제 단추가 없다(상세는 어디나 그렇다)', async ({ page }) => {
  const title = '남의 글의 첨부';
  const postId = await createTestPost({ title, author: 'userA' });
  await createTestAttachment(postId, '남의 첨부.pdf', fileFixture('남의 첨부.pdf', 16).buffer);

  // 비회원: 첨부는 보이고 단추는 없다.
  await page.goto(`/posts/${postId}`);
  await expect(detailTitle(page)).toHaveText(title);
  await expect(attachmentLink(page, '남의 첨부.pdf')).toBeVisible();
  await expect(attachmentList(page).getByRole('button')).toHaveCount(0);

  // 회원이지만 남의 글: 첨부는 보이고 단추는 없다(FR-PERM-01의 `첨부 파일 추가·삭제` 행).
  await login(page, E2E_USERS.userB);
  await page.goto(`/posts/${postId}`);
  await expect(detailTitle(page)).toHaveText(title);
  await expect(attachmentLink(page, '남의 첨부.pdf')).toBeVisible();
  await expect(attachmentList(page).getByRole('button')).toHaveCount(0);

  // 소유자의 상세도 같다(삭정은 수정 화면에서 한다 — 04-screens §4).
  await logout(page);
  await login(page, E2E_USERS.userA);
  await page.goto(`/posts/${postId}`);
  await expect(detailTitle(page)).toHaveText(title);
  await expect(attachmentLink(page, '남의 첨부.pdf')).toBeVisible();
  await expect(attachmentList(page).getByRole('button')).toHaveCount(0);
});

test('작은 화면 @narrow — 긴 파일 이름이 있는 상세·수정 화면이 가로로 넘치지 않는다', async ({ page }) => {
  // 끊을 데가 없는 로마자 70자를 넣어 줄을 바꾸는 규칙(`word-break`) 없이는 넘치게 한다.
  const longName = `긴한글파일이름${'a'.repeat(70)}꼬리.pdf`;
  const title = '긴 파일 이름이 있는 글';
  const postId = await createTestPost({ title, author: 'userA' });
  await createTestAttachment(postId, longName, fileFixture(longName, 16).buffer);

  await page.goto(`/posts/${postId}`);
  await expect(detailTitle(page)).toHaveText(title);
  await expect(attachmentLink(page, longName)).toBeVisible();
  await expectAttachmentRowsFit(page);

  await login(page, E2E_USERS.userA);
  await page.goto(`/posts/${postId}/edit`);
  await expectEditFormShown(page);
  await expect(attachmentRow(page, longName)).toBeVisible();
  await expectAttachmentRowsFit(page);
});
