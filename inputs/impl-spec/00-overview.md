# 00. 개요 — 구현 기술서

`docs/requirements.md`를 구현하기 위한 설계다. 구현은 이 폴더(`docs/impl-spec/`)를 따른다.
이전 단계에서 만든 `docs/usecase/`, `docs/design/`은 참고 자료일 뿐, 이 기술서와 다르면 **이 기술서가 우선**이다.

## 1. 파일 (필요한 것만 읽는다)
| 파일 | 내용 | 읽는 때 |
|---|---|---|
| 00-overview.md | 기술 스택, 구조, 공통 규칙, 명령, 환경 변수 | 뼈대 작업, 처음 한 번 |
| 01-permissions.md | 역할, 권한 함수, 미들웨어 | 권한 관련 작업 |
| 02-data-model.md | PostgreSQL DDL, 마이그레이션, 시드 | DB, 저장소 작업 |
| 03-api.md | API 명세, 검색 알고리즘 | 서버 API, 클라이언트 API |
| 04-screens.md | 화면, 컴포넌트, 편집기 | 클라이언트 작업 |
| 05-plan.md | 구현 작업 목록(WBS)과 완료 조건, 진행 기록 양식 | 매 작업 |

## 2. 기술 스택 (고정 — 바꾸지 않는다)
| 영역 | 선택 | 비고 |
|---|---|---|
| 런타임 | Node.js 22 | 루트 `.nvmrc`에 `22` |
| 언어 | TypeScript 5, `strict: true` | 서버·클라이언트 모두 |
| 서버 | Express 5 | 첨부 올리기 본문은 Express 내장 `express.raw`로 받는다. multipart 라이브러리를 쓰지 않는다(05-plan §3) |
| DB | PostgreSQL 17, 드라이버 `pg` 8 (node-postgres) | ORM 없이 SQL. 검색은 `pg_trgm` 확장 |
| 입력 검증 | `zod` 3 | |
| Markdown → 평문 | `remove-markdown` | 검색용 `body_text` |
| 서버 실행 | `tsx` 4 | 빌드 산출물 없음, 타입 검사는 `tsc --noEmit` |
| 테스트 | `vitest` 3, `supertest` 7 | |
| 클라이언트 | Vue 3.5, Vite 6, Vuetify 3, Pinia 3, vue-router 4, axios 1, `@mdi/font` | `vite-plugin-vuetify` 자동 import |
| 편집기 | `@toast-ui/editor` 3.2.2, `dompurify` 3 | WYSIWYG ↔ Markdown 전환 |
| E2E 테스트 | `@playwright/test` 1.63.0 (Chromium) | 루트 devDependency. 브라우저는 에이전트 컨테이너 이미지에 들어 있다(`PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`). **버전을 이미지와 같게 고정한다**(`^` 없이) |

## 3. 디렉터리 구조
```
package.json            # npm workspaces: ["server", "client"]
.nvmrc  .gitignore  README.md  AGENTS.md
playwright.config.ts    # e2e 설정(§8)
e2e/                    # 화면 e2e 테스트: global-setup.ts  helpers.ts  *.spec.ts
server/
  package.json  tsconfig.json  vitest.config.ts  .env.example
  src/
    index.ts            # 환경변수 로드 → createPool → createApp → listen
    app.ts              # createApp(pool, config): 미들웨어, 라우터, 에러 처리 (테스트에서도 사용)
    config.ts           # 환경변수를 zod로 검증해 Config 객체로 반환
    db/  pool.ts  tx.ts  migrate.ts  seed.ts  migrations/001_init.sql  migrations/002_attachments.sql
    lib/  errors.ts  password.ts  session.ts  markdown.ts  permissions.ts  rateLimit.ts  search.ts  attachments.ts  reservedNames.ts
    middleware/  auth.ts  origin.ts
    repositories/  users.ts  sessions.ts  categories.ts  posts.ts  attachments.ts
    routes/  auth.ts  categories.ts  posts.ts  admin.ts  attachments.ts
  test/  global-setup.ts  setup.ts  helpers.ts  health.test.ts  db.test.ts  auth.test.ts  categories.test.ts  posts.test.ts  search.test.ts  admin.test.ts  attachments.test.ts
client/
  package.json  tsconfig.json  vite.config.ts  index.html  env.d.ts
  src/  main.ts  App.vue  plugins/  router/  api/  stores/  layouts/  components/  views/  utils/
```

## 4. 공통 규칙
- 모든 패키지는 ESM(`"type": "module"`)이다. tsconfig는 `"module": "ESNext"`, `"moduleResolution": "Bundler"`,
  `"noEmit": true`를 쓴다. 그래서 import 경로에 `.js` 확장자를 붙이지 않는다.
- SQL은 `repositories/`에만 쓰고, 값은 항상 `$1, $2 …` 파라미터로 넘긴다. 문자열로 SQL을 이어 붙이지 않는다.
- 저장소 함수는 첫 인자로 `Queryable`(= `pg.Pool | pg.PoolClient`)을 받는다. 여러 문장을 한 트랜잭션으로 묶을 때는
  `db/tx.ts`의 `withTx(pool, async (client) => { ... })`를 쓴다(BEGIN → 성공 시 COMMIT, 예외 시 ROLLBACK, 항상 release).
- DB 컬럼은 snake_case, API JSON은 camelCase다. 변환은 repositories에서 한다. `bigint` id는 `Number(...)`로 바꿔 돌려준다.
- 시간 컬럼은 `timestamptz`다. API로는 ISO 문자열(`toISOString()`)로 내보내고, 화면에서 `Asia/Seoul`로 표시한다.
- 라우트 → (권한 함수) → 저장소 순서로 호출한다. 권한 판단은 `lib/permissions.ts`의 순수 함수로만 한다.
- 모든 사용자 노출 문구는 한국어다.

## 5. 실행 명령 (루트 package.json scripts)
| 명령 | 동작 |
|---|---|
| `npm run dev:server` | `npm run dev -w server` → `tsx watch src/index.ts` (포트 **4000**) |
| `npm run dev:client` | `npm run dev -w client` → `vite` (포트 5173, `/api`를 4000으로 프록시) |
| `npm run typecheck` | `npm run typecheck --workspaces --if-present` (서버 `tsc --noEmit`, 클라이언트 `vue-tsc --noEmit`) |
| `npm test` | `npm test --workspaces --if-present` (서버 `vitest run`, 클라이언트 `vitest run --passWithNoTests`) |
| `npm run test:e2e` | `playwright test` — 서버(4000)·클라이언트(5173)를 webServer로 띄우고 끝나면 끈다. e2e DB를 쓴다(§8) |
| `npm run migrate` / `npm run seed` | DB 마이그레이션 / 첫 관리자·기본 카테고리 생성 |
| `npm run build` | 클라이언트 `vite build` → `client/dist` |
| `npm start` | `NODE_ENV=production tsx src/index.ts` — API와 `client/dist`를 함께 서비스 |

포트 2222, 3000, 5000, 5432, 5433, 8080, 8443, 11434는 다른 프로그램이 쓴다. 쓰지 않는다.

## 6. 환경 변수 (`server/.env.example`; 로드는 `process.loadEnvFile()`, 파일이 없으면 무시)
| 이름 | 예시 | 설명 |
|---|---|---|
| `PORT` | `4000` | |
| `PGHOST` `PGPORT` `PGUSER` `PGPASSWORD` `PGDATABASE` | (실행 환경에 이미 있음) | `pg`가 그대로 읽는다. `.env.example`에는 이름만 적고 값은 비운다 |
| `TEST_PGDATABASE` | `board_test` | 테스트용 DB 이름. 없으면 테스트가 만든다 |
| `E2E_PGDATABASE` | `board_e2e` | e2e용 DB 이름. 없으면 e2e global-setup이 만든다 |
| `APP_ORIGIN` | `http://localhost:5173` | 변경 요청의 Origin 검사 기준. `npm start`로 운영할 때는 `http://localhost:4000` |
| `SESSION_TTL_DAYS` | `7` | |
| `ATTACHMENT_MAX_BYTES` | `10485760` | 첨부 파일 하나의 최대 크기(바이트). 기본 10MB (FR-ATT-03) |
| `ATTACHMENT_MAX_COUNT` | `5` | 글 하나의 최대 첨부 수. 기본 5 (FR-ATT-03) |
| `RESERVED_ACCOUNT_NAMES` | `root,admin,administrator,system,dba,관리자,운영자,시스템` | 회원가입에서 막는 표시 이름·이메일 아이디(쉼표로 구분, FR-AUTH-06). 없으면 이 기본 목록, 빈 문자열이면 막지 않는다 |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | | `npm run seed`가 활성 관리자가 없을 때만 사용 (FR-ADM-05) |

## 7. 테스트 DB 규칙
- `vitest.config.ts`: `test: { fileParallelism: false, globalSetup: ['test/global-setup.ts'], setupFiles: ['test/setup.ts'] }`
  — 테스트 파일들이 같은 DB를 쓰므로 하나씩 실행한다.
- `test/global-setup.ts`: `postgres` DB에 접속해 `TEST_PGDATABASE ?? 'board_test'` DB가 없으면 `CREATE DATABASE`로 만든다(한 번만 실행된다).
- `test/setup.ts`: 각 테스트 파일 전에 `process.env.PGDATABASE`를 그 테스트 DB 이름으로 바꾼다.
- `test/helpers.ts`의 `createTestContext()`: 풀을 열고 `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` 후 마이그레이션을 적용하고,
  `createApp(pool, testConfig)`과 사용자 생성 함수(`createUser({role, status})`, `loginAs(user)` → supertest agent)를 돌려준다.
  각 테스트 파일은 `beforeAll`에서 만들고 `afterAll`에서 `pool.end()` 한다.
- 개발용 DB(`board`)는 테스트가 건드리지 않는다.

## 8. E2E 테스트 규칙 (Playwright, 2026-10-25 추가 — 05-plan §3)
화면에서 확인할 것은 **사람이 보기 전에 e2e로 판정한다.** e2e로 판정할 수 없는 것(색·여백 같은 보이는 모양)만 `docs/manual-test.md`에 남긴다.
- `playwright.config.ts`(루트): `testDir: 'e2e'`, `workers: 1`(DB 하나를 같이 쓴다), `retries: 0`,
  `use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' }`.
  projects: `desktop`(1280×800)와 `narrow`(360×740). `narrow`는 제목에 `@narrow`가 붙은 테스트만 돌린다(`grep: /@narrow/`). desktop은 `grepInvert: /@narrow/`.
- `webServer`는 두 개다. `npm run dev:server`(env `PGDATABASE`=e2e DB, `ATTACHMENT_MAX_BYTES=1048576`, `ATTACHMENT_MAX_COUNT=3` — 첨부 한도를 작은 파일로 시험한다, `url: http://localhost:4000/api/health`)와 `npm run dev:client`(`url: http://localhost:5173`).
  `reuseExistingServer: false` — 포트가 이미 쓰이고 있으면 실패한다(남은 서버를 찾는 신호다). 테스트가 끝나면 Playwright가 둘 다 끈다.
- `e2e/global-setup.ts`: `postgres` DB에 접속해 e2e DB가 없으면 만든다 → `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` → 마이그레이션 →
  테스트 사용자(관리자 1, 회원 2, 비활성 1)와 기본 카테고리를 저장소 함수로 만든다. 개발 DB와 vitest 테스트 DB는 건드리지 않는다.
- `e2e/helpers.ts`: `login(page, user)`, 사용자·글 준비 함수. 테스트마다 데이터를 비우는 `TRUNCATE`에 `attachments`도 넣는다. 로그인 시도 제한(서버 메모리)이 다른 테스트에 걸리지 않게 테스트마다 다른 이메일을 쓴다.
- 선택자는 역할과 문구로 찾는다(`getByRole`, `getByLabel`, `getByText`). `waitForTimeout` 같은 고정 대기를 쓰지 않는다. 시간이 걸리는 것(알림 4초)은 `page.clock`으로 다룬다.
- 브라우저 대화상자: `window.confirm`은 `page.on('dialog')`, 탭 닫기 경고는 `page.close({ runBeforeUnload: true })` 뒤 `dialog.type() === 'beforeunload'`로 판정한다.
- 360px 가로 넘침(NFR-UX-02): `document.documentElement.scrollWidth <= clientWidth`로 판정한다.
- 테스트 이름에 요구사항 ID나 manual-test 항목 이름을 넣는다. 예: `test('FR-AUTH-02 로그인 실패 문구는 원인을 구분하지 않는다', ...)`
- `.gitignore`에 `test-results/`, `playwright-report/`를 넣는다. 실패하면 트레이스와 스크린샷이 `test-results/`에 남는다(사람이 볼 수 있다).
- e2e는 `npm test`와 따로 돌린다. 이 PC의 다른 프로그램이 쓰는 포트(§5)는 쓰지 않는다.
