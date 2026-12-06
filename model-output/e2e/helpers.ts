import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Pool } from 'pg';

import { createPool } from '../server/src/db/pool';
import { withTx } from '../server/src/db/tx';
import { hashPassword } from '../server/src/lib/password';
import { createAttachment, listAttachments, type Attachment } from '../server/src/repositories/attachments';
import { createCategory } from '../server/src/repositories/categories';
import { createPost } from '../server/src/repositories/posts';
import { createUser } from '../server/src/repositories/users';

/**
 * e2e 헬퍼(00-overview §8). 두 가지를 한 파일에 둔다.
 * 1. **데이터 기준**: `global-setup.ts`가 e2e DB에 넣는 사용자·카테고리·글의 이름(테스트는 이 이름으로 찾는다).
 *    테스트가 서로 흔들리지 않게, 삭제·분류 변경처럼 값을 바꾸는 테스트는 `createTestPost()`로 **자기 글**을 만든다.
 * 2. **화면 동작**: 로그인(`login`)과 자주 쓰는 선택자. 선택자는 역할과 문구로 고르되, 같은 문구가 앱바와 화면에
 *    동시에 나오는 것(앱바 [로그인] ↔ 로그인 화면의 [로그인])은 앱바/본문/대화상자로 범위를 좁혀 찾는다.
 */

export const E2E_DATABASE = process.env.E2E_PGDATABASE ?? 'board_e2e';
/** 가입 규칙(비밀번호 8~128자)에 맞는 e2e 공용 비밀번호. 시드처럼 비밀값이 아니라 테스트 값이다. */
export const E2E_PASSWORD = 'e2e-password-1';

export type E2eRole = 'user' | 'admin';
export type E2eStatus = 'active' | 'disabled';

export type E2eUser = {
  email: string;
  displayName: string;
  password: string;
  role: E2eRole;
  status: E2eStatus;
};

/** e2e DB의 사용자 네 명(00-overview §8: 관리자 1·회원 2·비활성 1). */
export const E2E_USERS = {
  admin: { email: 'admin.e2e@example.com', displayName: '관리원', password: E2E_PASSWORD, role: 'admin', status: 'active' },
  userA: { email: 'a.e2e@example.com', displayName: '회원가', password: E2E_PASSWORD, role: 'user', status: 'active' },
  userB: { email: 'b.e2e@example.com', displayName: '회원나', password: E2E_PASSWORD, role: 'user', status: 'active' },
  disabled: { email: 'off.e2e@example.com', displayName: '회원다', password: E2E_PASSWORD, role: 'user', status: 'disabled' },
} satisfies Record<string, E2eUser>;

/** 카테고리 이름(서랍 트리와 [분류 변경] 선택에서 그대로 보인다). 하위는 `백엔드`·`프론트엔드`. */
export const E2E_CATEGORIES = {
  notice: '공지사항',
  qa: '질문답변',
  backend: '백엔드',
  frontend: '프론트엔드',
  chat: '잡담',
} as const;

export type CategorySeed = { name: string; parent: string | null; writeRole: E2eRole };

/** `global-setup.ts`가 만드는 카테고리(FR-CAT-01의 2단계 트리, 하위가 있는 최상위는 `질문답변`). */
export const E2E_CATEGORY_SEED: readonly CategorySeed[] = [
  { name: E2E_CATEGORIES.notice, parent: null, writeRole: 'admin' },
  { name: E2E_CATEGORIES.qa, parent: null, writeRole: 'user' },
  { name: E2E_CATEGORIES.chat, parent: null, writeRole: 'user' },
  { name: E2E_CATEGORIES.backend, parent: E2E_CATEGORIES.qa, writeRole: 'user' },
  { name: E2E_CATEGORIES.frontend, parent: E2E_CATEGORIES.qa, writeRole: 'user' },
];

/**
 * 발췌(FR-SRCH-06) 확인용 긴 본문(350자 남짓). `강조단어`는 180번째쯤에 한 번만 나온다.
 * 서버 발췌는 "첫 검색어 앞 40자부터 160자 + 잘린 쪽에 `…`"이므로, 발췌는 검색어를 포함하면서 잘려 있어야 한다.
 */
function longBody(): string {
  const filler = '발췌가 잘리는 지점을 확인하기 위한 본문 문장입니다.'; // 29자
  const before = filler.repeat(6); // 174자
  const after = filler.repeat(4);
  return `${before} 여기에는 강조단어 가 없고 그 뒤에 계속 본문이 이어집니다. ${after}`;
}

export type PostSeed = {
  title: string;
  bodyMd: string;
  category: string;
  author: keyof typeof E2E_USERS;
};

/** 목록에서 제목으로 찾을 수 있는 글 이름. */
export const E2E_POSTS = {
  server: '서버 로그 남기기',
  database: '데이터베이스 백업 메모',
  qaPost: '질문답변에 있는 글',
  fruits: '과일 두 개',
  apple: '사과만 있는 글',
  carrot: '당근만 있는 글',
  markdown: '마크다운 기호 글',
  special: '특수 문자 글',
  excerpt: '긴 본문 발췌',
  edited: '한 번 수정된 글',
  untouched: '수정되지 않은 글',
  relevanceHigh: '관련도 확인 높은 글',
  relevanceLow: '관련도 확인 낮은 글',
  oldPost: '기간 테스트 예전 글',
  recentPost: '기간 테스트 최근 글',
  author: '작성자 확인 글',
  /** 페이지 나누기 확인용 21개는 `페이지 테스트 01` … `페이지 테스트 21`. */
  pagePrefix: '페이지 테스트',
} as const;

/** `global-setup.ts`가 만드는 글. 페이지 나누기용 21개는 마지막에 붙인다(최신순이므로 목록 첫 쪽을 채운다). */
export const E2E_POST_SEED: readonly PostSeed[] = [
  {
    title: E2E_POSTS.server,
    bodyMd: '서버에 로그를 남기는 설정을 정리했습니다. 접근 로그와 오류 로그를 나누고 날짜마다 회전시킵니다.',
    category: E2E_CATEGORIES.chat,
    author: 'userA',
  },
  {
    title: E2E_POSTS.database,
    bodyMd: '데이터베이스 백업은 매주 월요일에 합니다. 백업 파일은 이틀 동안 보관합니다.',
    category: E2E_CATEGORIES.backend,
    author: 'userB',
  },
  { title: E2E_POSTS.qaPost, bodyMd: '질문답변 최상위에 직접 올린 글입니다. 하위 카테고리의 글과 함께 찾아야 합니다.', category: E2E_CATEGORIES.qa, author: 'userA' },
  { title: E2E_POSTS.fruits, bodyMd: '장보기 목록에 사과와 당근을 같이 적었습니다.', category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.apple, bodyMd: '장보기 목록에 사과만 적었습니다.', category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.carrot, bodyMd: '장보기 목록에 당근만 적었습니다.', category: E2E_CATEGORIES.chat, author: 'userB' },
  {
    title: E2E_POSTS.markdown,
    bodyMd: '## 머리말\n\n**굵게** 와 `기호`가 있습니다.\n\n| 가 | 나 |\n| - | - |\n| 1 | 2 |',
    category: E2E_CATEGORIES.chat,
    author: 'userA',
  },
  {
    title: E2E_POSTS.special,
    bodyMd: '따옴표 " 인용과 별표 * 와 밑줄 _ 와 괄호 (여기), 그리고 a.*b 같은 조합을 넣습니다.',
    category: E2E_CATEGORIES.chat,
    author: 'userA',
  },
  { title: E2E_POSTS.excerpt, bodyMd: longBody(), category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.edited, bodyMd: '이 글은 한 번 고쳤습니다. 남은 시각이 둘입니다.', category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.untouched, bodyMd: '이 글은 고치지 않았습니다. 남은 시각은 하나입니다.', category: E2E_CATEGORIES.chat, author: 'userB' },
  {
    title: E2E_POSTS.relevanceHigh,
    bodyMd: '관련도 정렬 확인. 관련도 관련도 관련도 관련도 관련도 관련도 관련도 관련도 관련도 관련도 관련도 관련도.',
    category: E2E_CATEGORIES.chat,
    author: 'userA',
  },
  { title: E2E_POSTS.relevanceLow, bodyMd: '관련도가 한 번만 나오는 글입니다.', category: E2E_CATEGORIES.chat, author: 'userB' },
  { title: E2E_POSTS.oldPost, bodyMd: '2020년 1월 1일(한국 시간)에 작성한 것으로 놓은 글입니다.', category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.recentPost, bodyMd: '방금 작성한 글입니다. 기간 필터에서 예전 글과 함께 보여야 합니다.', category: E2E_CATEGORIES.chat, author: 'userA' },
  { title: E2E_POSTS.author, bodyMd: '이 글의 작성자는 회원나입니다. 대상이 작성자일 때만 찾아야 합니다.', category: E2E_CATEGORIES.chat, author: 'userB' },
  // 페이지 나누기 확인용 21개. `userA`가 최신순으로 먼저 오지 않게 번호와 만든 순서를 같이 둔다(21이 최신).
  ...Array.from({ length: 21 }, (_, index): PostSeed => ({
    title: `${E2E_POSTS.pagePrefix} ${String(index + 1).padStart(2, '0')}`,
    bodyMd: '페이지 나누기 확인용 본문입니다.',
    category: E2E_CATEGORIES.chat,
    author: 'userA',
  })),
];

/** 페이지 나누기용 글 제목(`페이지 테스트 01` … `페이지 테스트 21`). */
export function pageTitle(index: number): string {
  return `${E2E_POSTS.pagePrefix} ${String(index).padStart(2, '0')}`;
}

/* -------------------------------------------------------------------------- */
/* DB 접근                                                                    */
/* -------------------------------------------------------------------------- */

let pool: Pool | null = null;

/**
 * 테스트가 쓰는 e2e DB 풀. `PGDATABASE`는 서버 개발 서버에만 넣으므로(웹 서버의 환경),
 * **이 프로세스의 `PGDATABASE`(= 개발 DB `board`)를 절대 쓰지 않고 이름을 명시**한다.
 */
export function e2ePool(): Pool {
  pool ??= createPool({ database: E2E_DATABASE });
  return pool;
}

export async function closeE2ePool(): Promise<void> {
  await pool?.end();
  pool = null;
}

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await e2ePool().query(sql, params);
  return result.rows as T[];
}

/** e2e DB에서 제목으로 글 id를 찾는다. 준비된 글은 제목이 겹치지 않는다. */
export async function postIdOf(title: string): Promise<number> {
  const rows = await query<{ id: string }>('select id from posts where title = $1', [title]);
  if (rows.length !== 1) throw new Error(`제목 "${title}"인 글이 ${rows.length}개입니다(e2e DB 준비 상태를 확인하세요).`);
  return Number(rows[0].id);
}

/** 삭제·분류 변경 테스트가 자기 글만 건드리도록 만든다. */
export async function createTestPost(input: {
  title: string;
  bodyMd?: string;
  category?: string;
  author?: keyof typeof E2E_USERS;
}): Promise<number> {
  const categoryName = input.category ?? E2E_CATEGORIES.chat;
  const author = E2E_USERS[input.author ?? 'userA'];
  const categories = await query<{ id: string }>('select id from categories where name = $1', [categoryName]);
  const users = await query<{ id: string }>('select id from users where email = $1', [author.email]);
  if (categories.length !== 1 || users.length !== 1) throw new Error(`글 준비 실패: 카테고리/사용자 없음(${categoryName})`);

  const post = await createPost(e2ePool(), {
    categoryId: Number(categories[0].id),
    authorId: Number(users[0].id),
    title: input.title,
    bodyMd: input.bodyMd ?? '테스트로 만든 글의 본문입니다.',
  });
  return post.id;
}

/** 한 실행 안에서 겹치지 않는 이메일(가입 화면 테스트·시도 제한 테스트는 서로 다른 회원을 쓴다). */
let uniqueCount = 0;
export function uniqueEmail(prefix: string): string {
  uniqueCount += 1;
  return `${prefix}-${Date.now().toString(36)}-${uniqueCount}@example.com`;
}

/**
 * FR-ADM-01의 페이지 나누기처럼 **회원이 여러 명** 필요한 테스트용. 비밀번호 해시를 매번 만들면 가장 느리므로
 * 한 번만 만들어 같이 쓴다(준비 사용자 넷도 같은 비밀번호를 쓴다).
 */
export async function createTestUsers(count: number, prefix = 'many'): Promise<E2eUser[]> {
  const passwordHash = await hashPassword(E2E_PASSWORD);
  const made: E2eUser[] = [];
  for (let index = 0; index < count; index += 1) {
    const email = uniqueEmail(prefix);
    const created = await createUser(e2ePool(), {
      email,
      displayName: '여러회원',
      passwordHash,
      role: 'user',
    });
    made.push({ email, displayName: created.displayName, password: E2E_PASSWORD, role: 'user', status: 'active' });
  }
  return made;
}

/**
 * `createTestUsers`로 만든 회원만 지운다(글·세션을 만들지 않은 테스트 회원). 화면을 조작하는 테스트가 DB를
 * 바꾸므로, 각 테스트가 끝나면 이 것으로 원상을 되돌린다(다른 화면 테스트가 회원 수에 기대지 않는다).
 */
export async function deleteTestUsers(prefix: string): Promise<void> {
  await query<{ id: string }>('delete from users where email like $1 returning id', [`${prefix}-%@example.com`]);
}

/* -------------------------------------------------------------------------- */
/* 첨부 파일(I-5.2 화면)                                                             */
/* -------------------------------------------------------------------------- */

/**
 * 첨부를 DB로 준비한다(화면에서 올리기 전에 **이미 첨부가 있는** 글로 시작하는 테스트용 — 05-plan I-5.2).
 * `createAttachment`는 트랜잭션의 클라이언트를 받으므로 `withTx`로 감싼다(서버 저장은 03-api §9 3번 순서를 지킨다).
 */
export async function createTestAttachment(postId: number, filename: string, data: Buffer): Promise<Attachment> {
  return withTx(e2ePool(), (client) => createAttachment(client, { postId, filename, data }));
}

/** 글 제목으로 그 글의 첨부 목록을 DB에서 읽는다(화면이 서버에 실제로 무엇을 남겼는지 보는 판정). */
export async function attachmentsOfTitle(title: string): Promise<Attachment[]> {
  const rows = await query<{ id: string }>('select id from posts where title = $1', [title]);
  if (rows.length !== 1) throw new Error(`제목 "${title}"인 글이 ${rows.length}개입니다(e2e DB 준비 상태를 확인하세요).`);
  return listAttachments(e2ePool(), Number(rows[0].id));
}

/**
 * e2e가 만든 첨부를 정리한다(00-overview §8: "테스트마다 데이터를 비우는 `TRUNCATE`에 `attachments`도 넣는다").
 * 첨부는 전부 테스트가 만든 것(`global-setup.ts`은 첨부를 준비하지 않는다)이고, 화면 테스트는 순차(`workers: 1`)로 돈다.
 */
export async function truncateAttachments(): Promise<void> {
  await query('truncate table attachments restart identity cascade');
}

/* -------------------------------------------------------------------------- */
/* 카테고리(I-2.4 관리자 화면)                                                            */
/* -------------------------------------------------------------------------- */

/** 이름으로 카테고리 id를 찾는다(준비된 카테고리는 이름이 겹치지 않는다). */
export async function categoryIdOf(name: string): Promise<number> {
  const rows = await query<{ id: string }>('select id from categories where name = $1', [name]);
  if (rows.length !== 1) throw new Error(`카테고리 "${name}"가 ${rows.length}개입니다(e2e DB 준비 상태를 확인하세요).`);
  return Number(rows[0].id);
}

/** 카테고리를 DB로 준비한다(화면에서 만들고 지우는 것과 별개로, 시작 값을 정해 두기 위한 것이다). */
export async function createTestCategory(
  name: string,
  options: { parent?: string; writeRole?: E2eRole } = {},
): Promise<number> {
  const parentId = options.parent === undefined ? null : await categoryIdOf(options.parent);
  const created = await createCategory(e2ePool(), { name, parentId, writeRole: options.writeRole ?? 'user' });
  return created.id;
}

/**
 * 테스트가 만든 카테고리를 그 하위와 함께 지운다(화면 테스트가 중간에 실패해도 다음 테스트가 흔들리지 않게).
 * 안에 있는 글도 같이 지운다. 삭제한 글이 남아 있으면 카테고리를 지울 수 없기 때문이다(FR-CAT-05).
 */
export async function deleteTestCategories(names: string[]): Promise<void> {
  const targets =
    `select id from categories where name = any($1::text[]) ` +
    `union select id from categories where parent_id = any(select id from categories where name = any($1::text[]))`;
  await query(`delete from posts where category_id in (${targets})`, [names]);
  await query(`delete from categories where id in (${targets})`, [names]);
}

/**
 * 로그인 시도 제한(FR-AUTH-05)처럼 사용자 상태가 필요한 테스트용. 저장소 함수로 만들고 이메일을 겹치지 않게 만든다.
 * 세션 수나 세션 id는 화면이 아니라 쿠키로 이어지므로 두 브라우저(같은 컨텍스트의 두 페이지)로 확인한다.
 */
export async function createTestUser(options: { displayName?: string; role?: E2eRole; status?: E2eStatus } = {}): Promise<E2eUser> {
  const email = uniqueEmail('made-for-test');
  const passwordHash = await hashPassword(E2E_PASSWORD);
  const created = await createUser(e2ePool(), {
    email,
    displayName: options.displayName ?? '테스트회원',
    passwordHash,
    role: options.role ?? 'user',
  });
  const status = options.status ?? 'active';
  if (status !== 'active') {
    await query('update users set status = $2 where id = $1', [created.id, status]);
  }
  return { email, displayName: created.displayName, password: E2E_PASSWORD, role: created.role, status };
}

/* -------------------------------------------------------------------------- */
/* 화면 선택자                                                               */
/* -------------------------------------------------------------------------- */

/** 앱바(같은 문구가 본문에도 있으므로 범위 좁히기에 쓴다). */
export function appBar(page: Page): Locator {
  return page.locator('header.v-app-bar');
}

/** 서랍(카테고리 트리). 960px 미만에서는 접힌다. */
export function categoryDrawer(page: Page): Locator {
  return page.locator('nav.v-navigation-drawer');
}

/** 서랍 왼쪽 끝의 화면 기준 x. 접히면 음수가 된다. */
async function drawerLeft(page: Page): Promise<number | null> {
  const box = await categoryDrawer(page).boundingBox();
  return box === null ? null : box.x;
}

/**
 * 서랍이 접혀 있는지(960px 미만, 04-screens §3). Vuetify는 접힌 임시 서랍을 화면 밖으로 밀어 둔다
 * (`display:none`이 아니라 `inert`로 화면 밖에 있으므로 Playwright의 "숨김"으로 잡히지 않는다).
 * 여닫기에 이동이 들어가므로 위치를 `expect.poll`로 본다(고정 대기는 쓰지 않는다 — 00-overview §8).
 */
export async function expectDrawerClosed(page: Page): Promise<void> {
  await expect.poll(async () => (await drawerLeft(page)) ?? 0).toBeLessThan(0);
}

/** 서랍이 열려 화면 안에 있는지. */
export async function expectDrawerOpen(page: Page): Promise<void> {
  await expect.poll(async () => (await drawerLeft(page)) ?? -1).toBeGreaterThanOrEqual(0);
  await expect(categoryDrawer(page).getByText('전체')).toBeVisible();
}

/** 서랍 안의 카테고리 항목(트리). */
export function drawerCategory(page: Page, name: string): Locator {
  return categoryDrawer(page).locator('.v-list-item', { hasText: name });
}

/** 본문(`v-main`). 서랍·앱바에 있는 같은 문구를 잡지 않게 좁힌다. */
export function mainArea(page: Page): Locator {
  return page.locator('main.v-main');
}

/** 화면 안에 있는 폼. 앱바의 [로그인] 링크와 로그인 화면의 [로그인] 단추가 겹치지 않게 범위를 좁힌다. */
export function form(page: Page): Locator {
  return mainArea(page).locator('form');
}

/** `v-text-field`의 입력 칸. 화면마다 `name`을 붙여 두었다(04-screens §4). */
export function field(page: Page, name: string): Locator {
  return page.locator(`input[name="${name}"]`);
}

/** 입력 칸 아래 나오는 서버 오류 문구(`v-text-field`의 메시지 자리). */
export function fieldError(page: Page, name: string): Locator {
  return page.locator(`.v-input:has(input[name="${name}"]) .v-messages`);
}

/** 알림(`v-snackbar`)의 문구. 전역 알림 하나(04-screens §1). */
export function snackbar(page: Page): Locator {
  return page.locator('.v-snackbar');
}

/** 목록 행(서랍·앱바와 분리해 본문만). */
export function listRows(page: Page): Locator {
  return mainArea(page).locator('.v-list > .v-list-item');
}

/**
 * 목록에서 제목이 보이는 행 하나. 준비한 글의 제목은 서로 겹치지 않게 이름을 잡아두었다(`E2E_POSTS`).
 * 행을 눌러 상세에 간 뒤에는 상세의 제목(`h1`)과 행이 같지 않으므로, 상세에서는 `detailTitle()`를 쓴다.
 */
export function rowOf(page: Page, title: string): Locator {
  return listRows(page).filter({ hasText: title }).first();
}

/**
 * 행의 제목 칸. 행을 고를 때 `hasText`는 부분 일치라, 제목이 서로 겹치지 않게 준비한 덕분에 하나만 잡힌다.
 * 정확히 같은 제목인지까지 봐야 할 때는 이 로케이터에 `toHaveText(제목)`을 쓴다(`<mark>`가 있어도 텍스트는 같다).
 */
export function rowTitle(page: Page, title: string): Locator {
  return rowOf(page, title).locator('.v-list-item-title');
}

/** 상세 화면의 제목. */
export function detailTitle(page: Page): Locator {
  return mainArea(page).locator('h1');
}

/** 상세 화면에서 `id`로 직행한다(검색으로 찾는 테스트와 분리한다). */
export async function openPost(page: Page, title: string): Promise<number> {
  const id = await postIdOf(title);
  await page.goto(`/posts/${id}`);
  await expect(detailTitle(page)).toHaveText(title);
  return id;
}

/** 행의 발췌 칸(FR-SRCH-06). */
export function excerptOf(page: Page, title: string): Locator {
  return rowOf(page, title).locator('.post-excerpt');
}

/** 본문에 뜨는 알림 문구. */
export async function expectNotify(page: Page, message: string): Promise<void> {
  await expect(snackbar(page).getByText(message, { exact: true })).toBeVisible();
}

/** 대화상자(삭제·분류 변경). Vuetify는 `role="dialog"` 오버레이를 화면 끝에 렌더링한다. */
export function dialogOf(page: Page, text: string): Locator {
  return page.getByRole('dialog').filter({ hasText: text });
}

/** `v-select` 하나(라벨 문구로 고른다. Vuetify는 라벨을 같은 블록 안에 렌더링한다). */
export function selectOf(scope: Locator, label: string): Locator {
  return scope.locator('.v-select').filter({ hasText: label });
}

/** `v-select`를 열어 항목을 고른다(항목은 `role="option"`). */
export async function chooseOption(page: Page, scope: Locator, label: string, option: string): Promise<void> {
  await selectOf(scope, label).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** 로그인 화면의 입력을 채우고 [로그인]을 누른다(화면 이동은 하지 않는다 — `?redirect=`를 보존한다). */
export async function submitLoginForm(page: Page, email: string, password: string): Promise<void> {
  await field(page, 'email').fill(email);
  await field(page, 'password').fill(password);
  await form(page).getByRole('button', { name: '로그인' }).click();
}

/**
 * 로그인(00-overview §8의 `login(page, user)`). 성공하면 앱바에 표시 이름이 뜬다.
 * 이미 로그인 화면에 있으면 그 자리에서 입력한다(가드가 보내준 `?redirect=`를 잃지 않게).
 */
export async function login(page: Page, user: E2eUser): Promise<void> {
  if (new URL(page.url()).pathname !== '/login') await page.goto('/login');
  await submitLoginForm(page, user.email, user.password);
  await expect(appBar(page).getByText(user.displayName, { exact: true })).toBeVisible();
}

/** 로그아웃. 앱바가 비회원으로 바뀐다(비회원의 앱바 [로그인][회원가입]은 `v-btn to=`이므로 링크다). */
export async function logout(page: Page): Promise<void> {
  await appBar(page).getByRole('button', { name: '로그아웃' }).click();
  await expect(appBar(page).getByRole('link', { name: '로그인' })).toBeVisible();
}

/** 앱바의 비회원 링크([로그인][회원가입]). */
export function appBarLink(page: Page, name: string): Locator {
  return appBar(page).getByRole('link', { name });
}

/**
 * 목록 요청(/api/posts)이 끝날 때까지 기다린다. 클릭 직후에는 이전 결과가 화면에 남아 있을 수 있어서,
 * 결과를 보기 전에 한 번 끼워 둔다(고정 대기는 쓰지 않는다 — 00-overview §8).
 */
export async function waitApi(page: Page, pathname: string, trigger: () => Promise<void>): Promise<void> {
  const response = page.waitForResponse((res) => new URL(res.url()).pathname === pathname, { timeout: 15_000 });
  await trigger();
  await response;
}

export async function waitPostsLoaded(page: Page, trigger: () => Promise<void>): Promise<void> {
  await waitApi(page, '/api/posts', trigger);
}

/** 목록 화면에서 검색어를 넣고 [검색]을 누른다. */
export async function searchBy(page: Page, q: string): Promise<void> {
  await field(page, 'q').fill(q);
  await waitPostsLoaded(page, async () => {
    await mainArea(page).getByRole('button', { name: '검색' }).click();
  });
}

/** 서랍의 카테고리 항목을 누른다(주소가 바뀌며 목록을 다시 부른다). */
export async function clickDrawerCategory(page: Page, name: string): Promise<void> {
  await waitPostsLoaded(page, async () => {
    await drawerCategory(page, name).click();
  });
}

/** 목록 아래 쪽 달력에서 쪽 번호를 누른다. */
export async function clickPageNumber(page: Page, pageNumber: number): Promise<void> {
  await waitPostsLoaded(page, async () => {
    await mainArea(page).locator('.v-pagination__item', { hasText: String(pageNumber) }).click();
  });
}

/** 목록 화면의 주소 쿼리(`?q=…`를 디코딩한 값으로 본다). */
export function urlQuery(page: Page): URLSearchParams {
  return new URL(page.url()).searchParams;
}

/** NFR-UX-02: 360px에서 화면이 가로로 넘치지 않는지. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const root = document.documentElement;
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
  });
  expect(scrollWidth, `화면이 가로로 넘칩니다(scrollWidth ${scrollWidth} > clientWidth ${clientWidth})`).toBeLessThanOrEqual(
    clientWidth,
  );
}

/**
 * 편집 화면(I-2.3)이 실제로 떴는지 확인하는 기준 시간(ms).
 * 편집 화면은 `@toast-ui/editor` 청크(600kB 남짓)를 **처음** 받을 때가 가장 느리다. 기본 5초로 두면
 * 기계가 몰릴 때 화면이 뜨기 전에 다음 동작(로그아웃·입력)을 시키게 되어, 화면을 떠나는 것이
 * 편집기 로드에 밀리는 실패가 난다(`FR-AUTH-03 로그아웃 뒤로 뒤로 가기도…`에서 실제로 그런 일이 있었다).
 */
export const EDIT_FORM_TIMEOUT = 20_000;

/** 편집 화면의 헤딩([글 작성]/[글 수정])과 편집기가 뜬 것을 확인한다. */
export async function expectEditFormShown(page: Page): Promise<void> {
  await expect(mainArea(page).getByRole('heading', { name: /글 작성|글 수정/ })).toBeVisible({ timeout: EDIT_FORM_TIMEOUT });
  await expect(mainArea(page).locator('.toastui-editor-defaultUI')).toBeVisible({ timeout: EDIT_FORM_TIMEOUT });
}
