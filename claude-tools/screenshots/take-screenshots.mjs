// Screenshots of the board written by Qwen3.8 Flash-Next IQ3_XXS (agent-test/par-full-flash-iq3xxs/integ, eda8e3f).
// Runs inside VM board-a from ~/eval-flash3/screenshot-tool/ (uses that copy's @playwright/test and Chromium).
// Server: started by run-screenshots-in-vm.sh on http://localhost:4100, fresh database board_shots, seeded admin.
// Sample data is made up here (fictional users @example.com, neutral posts) through the board's own API.
// Output: ~/shots/*.png in the VM (copied back to agent-test/board-screenshots/png/ by the host script).
import { chromium, request } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';

const BASE_URL = 'http://localhost:4100';
const OUTPUT_DIR = `${homedir()}/shots`;
const ADMIN_EMAIL = 'admin@example.com';
const ADMIN_PASSWORD = readFileSync(`${homedir()}/shots/admin-password.txt`, 'utf8').trim();
const MEMBER_PASSWORD = 'sample-pass-2026';
mkdirSync(OUTPUT_DIR, { recursive: true });

function findId(body) {
  if (body && typeof body === 'object') {
    if (typeof body.id === 'number' || typeof body.id === 'string') return body.id;
    for (const value of Object.values(body)) {
      const id = findId(value);
      if (id !== undefined) return id;
    }
  }
  return undefined;
}

async function apiSession() {
  return request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Origin: BASE_URL } });
}

async function call(api, method, path, data) {
  const response = await api.fetch(path, { method, data });
  const text = await response.text();
  if (!response.ok()) throw new Error(`${method} ${path} -> ${response.status()} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function login(email, password) {
  const api = await apiSession();
  await call(api, 'POST', '/api/auth/login', { email, password });
  return api;
}

// ---- sample data ----
const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
const categoryId = {};
// The seed already made 공지사항, 자유게시판, 질문답변 (> 프론트엔드, 백엔드); reuse them by name, add the rest.
(function collect(nodes) { for (const n of nodes) { categoryId[n.name] = n.id; collect(n.children || []); } })(
  await call(admin, 'GET', '/api/categories'));
async function category(name, parentName, writeRole) {
  if (categoryId[name] !== undefined) return;
  const data = { name };
  if (parentName) data.parentId = categoryId[parentName];
  if (writeRole) data.writeRole = writeRole;
  categoryId[name] = findId(await call(admin, 'POST', '/api/admin/categories', data));
}
await category('사는 이야기', '자유게시판');
await category('개발');
await category('로컬 LLM', '개발');

const members = {};
for (const [email, displayName] of [['minji@example.com', '민지'], ['junho@example.com', '준호'], ['sora@example.com', '소라']]) {
  const api = await apiSession();
  await call(api, 'POST', '/api/auth/signup', { email, password: MEMBER_PASSWORD, displayName });
  await api.dispose();
  members[displayName] = await login(email, MEMBER_PASSWORD);
}

const postId = {};
async function post(author, categoryName, title, bodyMd) {
  postId[title] = findId(await call(author, 'POST', '/api/posts', { categoryId: categoryId[categoryName], title, bodyMd }));
}
await post(admin, '공지사항', '게시판 이용 안내', [
  '# 게시판 이용 안내', '', '이 게시판은 **로컬 LLM 에이전트가 구현한 예제**입니다.', '',
  '- 글은 마크다운으로 씁니다.', '- 파일은 글마다 5개, 10MB까지 붙일 수 있습니다.', '- 카테고리는 관리자가 정합니다.',
].join('\n'));
await post(members['민지'], '로컬 LLM', 'llama.cpp 에서 MTP 헤드로 속도 올리기', [
  '## 요약', '', '추측 디코딩(MTP)을 켜면 같은 모델에서 생성 속도가 눈에 띄게 오릅니다.', '',
  '| 설정 | 생성 속도 |', '|---|---|', '| MTP 끔 | 41 tok/s |', '| MTP 켬 | 67 tok/s |', '',
  '서버 실행 예:', '', '```bash', 'llama-server -m model.gguf -c 131072 -np 1 -fa on --spec-type draft-mtp', '```', '',
  '> 수치는 예시입니다. 기계와 모델마다 다릅니다.',
].join('\n'));
await post(members['준호'], '질문답변', '양자화 파일은 어떤 걸 고르면 되나요?', [
  'Q4_K_M, Q6_K, IQ3_XXS 중에서 고민 중입니다.', '', '1. 메모리는 96GB 입니다.', '2. 주로 코딩 에이전트로 씁니다.', '', '경험 있으신 분 조언 부탁드립니다.',
].join('\n'));
await post(members['소라'], '사는 이야기', '주말에 다녀온 북한산 둘레길', '날씨가 좋아서 오랜만에 걸었습니다. 단풍은 거의 졌지만 공기가 맑았어요.');
await post(members['민지'], '프론트엔드', 'Vue 3 + Vuetify 로 카테고리 트리 만들기', [
  '`v-treeview` 대신 재귀 컴포넌트로 만들었습니다.', '', '```ts', 'defineProps<{ nodes: CategoryNode[] }>();', '```',
].join('\n'));
await post(members['준호'], '로컬 LLM', '에이전트가 테스트를 watch 모드로 띄워서 멈춘 이야기', [
  '`vitest` 를 그냥 실행하면 watch 모드로 끝나지 않습니다. 에이전트 하네스의 bash 도구에 시간 제한이 없으면 그대로 멈춥니다.', '',
  '해결: `vitest run` 을 쓰고, 도구에 시간 제한을 둡니다.',
].join('\n'));
await post(members['소라'], '백엔드', 'PostgreSQL 잠금 대기 시간은 어떻게 정하나요?', '`lock_timeout` 과 `statement_timeout` 의 차이가 궁금합니다.');
await post(members['민지'], '사는 이야기', '새로 산 키보드 후기', '갈축으로 바꿨더니 손목이 덜 아픕니다.');
await post(members['준호'], '프론트엔드', 'Playwright 로 화면 테스트 시작하기', 'e2e 테스트는 서버와 DB 를 따로 띄워서 돌리는 것이 안전합니다.');
await post(members['소라'], '로컬 LLM', '모델 크기별 메모리 사용량 정리', [
  '| 모델 | 파일 크기 |', '|---|---|', '| 14B Q4_K_M | 11 GB |', '| 27B Q6_K | 25 GB |', '| 120B Q4 | 87 GB |',
].join('\n'));
await post(admin, '공지사항', '첨부 파일 정책 변경', '첨부 파일은 글마다 **최대 5개**, 파일마다 **10MB** 까지입니다.');

const attachmentResponse = await members['민지'].fetch(
  `/api/posts/${postId['llama.cpp 에서 MTP 헤드로 속도 올리기']}/attachments?filename=${encodeURIComponent('bench-notes.txt')}`,
  { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, data: Buffer.from('MTP off 41 tok/s\nMTP on 67 tok/s\n') },
);
if (!attachmentResponse.ok()) throw new Error(`attachment -> ${attachmentResponse.status()} ${await attachmentResponse.text()}`);

// ---- screenshots ----
const browser = await chromium.launch();
async function shoot(name, path, { session, width = 1280, height = 800, fullPage = true, before } = {}) {
  const storageState = session ? await session.storageState() : undefined;
  const context = await browser.newContext({ viewport: { width, height }, storageState, locale: 'ko-KR' });
  const page = await context.newPage();
  await page.goto(BASE_URL + path, { waitUntil: 'networkidle' });
  if (before) await before(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUTPUT_DIR}/${name}.png`, fullPage });
  console.log('saved', name, path);
  await context.close();
}
const mtpPost = postId['llama.cpp 에서 MTP 헤드로 속도 올리기'];
await shoot('01-post-list', '/', { session: members['민지'] });
await shoot('02-post-detail', `/posts/${mtpPost}`, { session: members['민지'] });
await shoot('03-search', `/?q=${encodeURIComponent('모델')}`, { session: members['민지'] });
await shoot('04-category-filter', `/?categoryId=${categoryId['로컬 LLM']}`, { session: members['준호'] });
await shoot('05-post-edit', `/posts/${mtpPost}/edit`, { session: members['민지'] });
await shoot('06-login', '/login');
await shoot('07-signup', '/signup');
await shoot('08-admin-categories', '/admin/categories', { session: admin });
await shoot('09-admin-users', '/admin/users', { session: admin });
await shoot('10-mobile-list', '/', { session: members['소라'], width: 390, height: 844 });
await browser.close();
console.log('DONE');
