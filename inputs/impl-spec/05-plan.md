# 05. 구현 작업 계획과 진행 기록

작업마다 "읽을 파일 / 할 일 / 테스트 / 완료 조건"을 정한다. 한 세션에 작업 하나만 하고, 해당 절과 "읽을 파일"만 읽는다.
진행 상황은 `docs/WBS-impl.md`에 기록한다(§1 양식). 테스트 이름에는 요구사항 ID를 넣는다.
예: `it('FR-AUTH-02 로그인 실패 메시지는 원인을 구분하지 않는다', ...)`

## 1. `docs/WBS-impl.md` 양식 (I-1.1에서 만든다)
```markdown
# 게시판 구현 WBS (설계: docs/impl-spec/)
- 진척률: 0 / 20 (0%)
- 최종 갱신: YYYY-MM-DD

| WBS | 작업 | 관련 요구사항 | 상태 | 시작일 | 완료일 | 검증 결과 | 비고 |
|---|---|---|---|---|---|---|---|
| I-1.1 | 서버 뼈대 | NFR-OPS-01 | 대기 | | | | |
| … (§2의 20개 작업을 같은 순서로. I-2.5는 I-2.2 바로 뒤, 그다음 I-4.1, I-5.1~I-5.3, 맨 뒤에 I-6.1) |

## 작업 로그
| 날짜 | WBS | 한 일 | 커밋 |
|---|---|---|---|
```
- 상태는 `대기`, `진행`, `완료`, `보류` 중 하나다. 날짜는 `date +%F`.
- 검증 결과에는 실제로 실행한 명령의 결과만 적는다. 예: `typecheck 통과, test 31/31 통과`.
- 화면 작업(I-2.x)은 확인 항목을 e2e 테스트로 쓴다(00-overview §8). e2e로 판정할 수 없는 항목(보이는 모양)만 `docs/manual-test.md`에 추가한다.

## 2. 작업 목록

### I-1 서버
#### I-1.1 서버 뼈대
- 읽을 파일: 00-overview.md 전체, 03-api.md §1
- 할 일: 이 파일 §1대로 `docs/WBS-impl.md`를 만든다. 루트 `package.json`(`"private": true`, `"workspaces": ["server"]`, 00-overview §5의 scripts),
  `.nvmrc`(`22`), `.gitignore`(node_modules, dist, coverage, .env), `server/package.json`·`tsconfig.json`·`vitest.config.ts`·`.env.example`,
  `src/config.ts`, `src/lib/errors.ts`, `src/db/pool.ts`, `src/app.ts`(JSON 파서, 에러 처리, 없는 `/api` 경로 404, `GET /api/health`), `src/index.ts`,
  `test/global-setup.ts`, `test/setup.ts`, `test/health.test.ts`(health 200, 없는 경로 404 형식, 잘못된 JSON 400 형식).
- 완료 조건: `npm install`, `npm run typecheck`, `npm test` 통과. `npm run dev:server`를 띄우고 `curl -s localhost:4000/api/health`가 `{"ok":true}`. 서버를 끈다.

#### I-1.2 DB, 마이그레이션, 시드
- 읽을 파일: 02-data-model.md 전체, 00-overview.md §7
- 할 일: `db/tx.ts`, `db/migrate.ts`, `db/migrations/001_init.sql`, `db/seed.ts`, `test/helpers.ts`(`createTestContext()`), `test/db.test.ts`.
- 테스트: 마이그레이션을 두 번 적용해도 오류 없음 / `pg_trgm` 확장이 있음 / `ILIKE '%서버%'`(2글자)와 `ILIKE '%데이터%'`(3글자)로 글을 찾음 /
  대소문자만 다른 이메일 INSERT가 unique 위반 / 최상위 카테고리 이름 중복 INSERT가 unique 위반 / 시드 두 번 실행 후 카테고리 5개·관리자 1명(FR-CAT-07, FR-ADM-05) /
  `ADMIN_PASSWORD`가 7자면 시드가 종료 코드 1이고 출력에 비밀번호 값이 없다(FR-ADM-05).
- 완료 조건: typecheck, test 통과. `server/.env`에 `ADMIN_EMAIL`·`ADMIN_PASSWORD`를 넣고 `npm run migrate && npm run seed` 성공(개발 DB `board`). `.env`는 커밋하지 않는다.

#### I-1.3 인증
- 읽을 파일: 01-permissions.md §1~4, 02-data-model.md §5의 users·sessions 행, 03-api.md §1·§3
- 할 일: `lib/password.ts`, `lib/session.ts`, `lib/rateLimit.ts`, `middleware/auth.ts`, `middleware/origin.ts`, `repositories/users.ts`, `repositories/sessions.ts`, `routes/auth.ts`.
- 테스트(`test/auth.test.ts`, supertest `agent` + `Origin` 헤더): FR-AUTH-01 가입 201·쿠키·바로 로그인 / 이메일 중복 409(대소문자 무시) / 비밀번호 7자·표시 이름 1자 400(`details`) /
  FR-AUTH-02 로그인 성공 / 이메일 없음과 비밀번호 틀림의 메시지가 같다 / 비활성 계정 403 / FR-AUTH-05 5회 실패 후 맞는 비밀번호도 429 /
  FR-AUTH-05 `rateLimit` 단위 테스트(시각을 넣어서): 0·14·16·17·18·19분 실패 → 19분 직후 429(rolling 창) / 0·1·2·3·14분 실패 → 28분에도 429(거부는 5번째 실패부터 15분) /
  실패 4번 → 성공 → 실패 1번 → 429(성공이 기록을 지우지 않는다) /
  FR-AUTH-04 `/me` 로그인 전 401·후 200 / FR-AUTH-03 로그아웃 후 `/me` 401 / NFR-SEC-03 Origin 없음·다름 403 /
  NFR-SEC-01 `password_hash`에 원문이 없다 / NFR-SEC-02 쿠키가 HttpOnly, DB의 세션 id가 쿠키 값과 다르다.
- 완료 조건: typecheck, test 통과.

#### I-1.4 카테고리 API
- 읽을 파일: 02-data-model.md §4~5의 categories 행, 03-api.md §4, 01-permissions.md §2
- 할 일: `repositories/categories.ts`, `routes/categories.ts`, `routes/admin.ts`(카테고리 부분).
- 테스트(`test/categories.test.ts`): FR-CAT-01 트리와 순서 / 회원 등록 403·비회원 401 / FR-CAT-02 같은 상위 이름 중복 409·3단계 400 /
  FR-CAT-03 수정 / FR-CAT-04 정렬 반영·집합 불일치 400 / FR-CAT-05 하위 있는 삭제 409·글 있는 삭제 409(삭제된 글만 있어도) /
  FR-CAT-06 일괄 이동 후 `moved` 수와 삭제 204. (글이 필요한 테스트는 SQL INSERT로 준비한다 — I-1.5 전이므로)
- 완료 조건: typecheck, test 통과.

#### I-1.5 게시글 API와 권한
- 읽을 파일: 01-permissions.md 전체, `docs/requirements.md` §4, 02-data-model.md §5의 posts 행, 03-api.md §2·§5
- 할 일: `lib/permissions.ts`, `lib/markdown.ts`, `repositories/posts.ts`(검색 제외), `routes/posts.ts`, `routes/admin.ts`(재분류).
- 테스트(`test/posts.test.ts`): 요구사항 §4 표의 모든 칸(FR-PERM-01~05) / FR-PERM-06 상세 `permissions` 값(비회원 전부 false, 소유자, 관리자) /
  강등된 전 관리자의 공지 글 수정 403 / FR-PERM-04 재분류 후 `updatedAt`·제목·본문 불변 / FR-POST-06 삭제 후 상세 404·목록 제외 /
  FR-POST-07 제목 201자·본문 100,001자·공백만 있는 제목 400 / FR-SRCH-03 `body_text`에 `**`, `#`이 없다 / FR-POST-05 수정 시 `updatedAt` 갱신.
- 완료 조건: typecheck, test 통과.

#### I-1.6 검색
- 읽을 파일: 03-api.md §6, 02-data-model.md §3의 posts 부분
- 할 일: `lib/search.ts`(`buildSearch`, `makeExcerpt`), `searchPosts`, `GET /api/posts` 쿼리 검증.
- 테스트(`test/search.test.ts`): FR-SRCH-02 3글자 이상 단어 / 2글자 "서버" / 단어 일부("데이터"로 "데이터베이스") / 두 단어 AND /
  FR-SRCH-02 여섯 단어 검색에서 여섯 번째 단어가 없는 글은 나오지 않는다 /
  FR-SRCH-01 `field=title`·`author` / FR-POST-01 최상위 카테고리에 하위 포함 / FR-SRCH-04 기간 경계(KST 자정 전후) / 삭제 글 제외 /
  FR-SRCH-08 `"`, `*`, `(`가 든 검색어 200 · `%`, `_` 검색이 전체를 찾지 않음 / FR-SRCH-03 Markdown 기호로는 찾지 않음 /
  FR-SRCH-05 `relevance`에서 제목 일치 글이 먼저 / `total`과 페이지 / FR-SRCH-06 발췌에 검색어 포함 /
  NFR-PERF-01 글 1만 건(`INSERT ... SELECT ... FROM generate_series(1, 10000)`)에서 검색 응답 300ms 이내.
- 완료 조건: typecheck, test 통과.

#### I-1.7 관리자 — 사용자 관리 API
- 읽을 파일: 03-api.md §7, `docs/requirements.md` §4
- 할 일: `routes/admin.ts`(사용자 부분), `repositories/users.ts` 보강.
- 테스트(`test/admin.test.ts`): 회원 접근 403 / FR-ADM-01 검색 / FR-ADM-02 역할 변경이 다음 요청부터 적용 / FR-ADM-04 마지막 활성 관리자 강등 409·자기 자신 비활성화 409 /
  FR-ADM-04 활성 관리자 둘이 동시에(`Promise.all`) 서로를 강등하면 하나만 200이고 하나는 409, 활성 관리자가 1명 남는다 /
  FR-ADM-03 비활성화하면 그 사용자의 기존 쿠키로 `/me` 401, 글은 그대로 / 다시 활성화하면 로그인 가능.
- 완료 조건: typecheck, test 통과.

#### I-1.8 기술서 정정 반영 (2026-10-25 정정, §3)
- 읽을 파일: 이 파일 §3, 03-api.md §3의 시도 제한·§6의 1번·§7, 02-data-model.md §5의 users 행·§6
- 할 일: §3의 네 항목을 이미 만든 코드에 반영한다. 코드가 이미 맞으면 테스트만 더한다.
  `lib/search.ts`(단어 수 제한 `MAX_TERMS`를 없앤다), `lib/rateLimit.ts`(키마다 실패 시각 목록, rolling 창, 거부는 5번째 실패 시각부터 15분, 성공해도 지우지 않는다 — `clear`를 없애고 로그인 성공 경로에서 부르지 않는다),
  `repositories/users.ts`의 `lockActiveAdmins`와 `routes/admin.ts`(역할·상태 변경을 `withTx` 안에서 잠근 뒤 판정), `db/seed.ts`(ADMIN 값을 가입 규칙으로 검사).
- 테스트: I-1.2·I-1.3·I-1.6·I-1.7 테스트 목록에 2026-10-25에 더한 항목(시드 7자 비밀번호, `rateLimit` 세 경우, 여섯 단어 검색, 동시 강등).
- 완료 조건: typecheck, test 통과.

### I-2 클라이언트 (화면 확인은 사람이 한다)
#### I-2.1 클라이언트 뼈대와 인증 화면
- 읽을 파일: 00-overview.md §2·§5, 04-screens.md §1~3·§4 LoginView/SignupView, 03-api.md §2~3
- 할 일: 루트 `workspaces`에 `"client"` 추가. `client/` Vite + Vue + TS + Vuetify + Pinia + Router 구성, `api/`, `stores/auth.ts`,
  `layouts/DefaultLayout.vue`, LoginView, SignupView, NotFoundView, 라우터 가드. 다른 화면은 제목만 있는 자리 표시로 둔다.
- 완료 조건: `npm install`, `npm run typecheck`, `npm run build` 통과. 두 개발 서버를 띄우고 `curl -s localhost:5173/api/health`가 `{"ok":true}`. 서버를 끈다.

#### I-2.2 목록·검색·상세 화면
- 읽을 파일: 04-screens.md §1·§4 PostListView/PostDetailView·§5 MarkdownViewer/HighlightText/CategoryTree, 03-api.md §2·§6 파라미터 표
- 할 일: `stores/categories.ts`, `utils/date.ts`, `utils/highlight.ts`(`splitHighlight(text, terms)` 순수 함수), 위 컴포넌트와 두 화면.
- 테스트(`client/src/utils/highlight.test.ts`): 대소문자 무시 / 여러 단어 / 정규식 특수문자 / 일치 없음.
- 완료 조건: typecheck, test, build 통과.

#### I-2.5 화면 e2e 자동화 (2026-10-25 추가 — I-2.2 다음, I-2.3 앞에 한다)
- 읽을 파일: 00-overview.md §2·§5~§8, `docs/manual-test.md`, 04-screens.md §2~§4(앱바·로그인·가입·목록·검색·상세)
- 할 일: 루트 devDependency `@playwright/test@1.63.0`(버전 고정), 루트 `playwright.config.ts`, `e2e/global-setup.ts`, `e2e/helpers.ts`, 루트 script `test:e2e`, `.gitignore`.
  `docs/manual-test.md`의 I-2.1·I-2.2 항목을 e2e로 옮긴다. 옮긴 항목의 "확인" 열에는 `자동: <테스트 이름>`을 적고, 보이는 모양으로만 판단할 항목만 사람에게 남긴다.
- 테스트(`e2e/auth.spec.ts`, `e2e/list.spec.ts` 등): manual-test의 I-2.1·I-2.2 항목 중 문구·DOM·URL·뷰포트로 판정할 수 있는 것 전부.
  역할별 앱바, 로그인 실패 문구가 같음, 비활성 계정 문구, 시도 제한 문구, 가입 오류 필드, 로그인 뒤 원래 경로, 라우터 가드, 로그아웃 뒤 뒤로 가기, 두 컨텍스트 중 한쪽 로그아웃 → 다른 쪽 401 처리, 404 화면, 960px 미만 카테고리 영역 접힘,
  목록 20개·페이지, 검색 조건이 URL에 남고 뒤로 가기로 같은 결과(FR-SRCH-07), 발췌·강조(FR-SRCH-06), 상세의 수정일 표시 조건, 권한별 버튼(FR-PERM-06), `@narrow` 360px 가로 넘침(목록·상세·로그인).
- 완료 조건: typecheck, `npm test`, `npm run test:e2e` 통과. 끝난 뒤 4000·5173 포트에 남은 서버가 없다(`ss -ltn`).

#### I-2.3 작성·수정 화면
- 읽을 파일: 04-screens.md §4 PostEditView·§5 MarkdownEditor
- 할 일: `MarkdownEditor.vue`, `PostEditView.vue`, 이탈 경고(FR-POST-08).
- e2e(`e2e/edit.spec.ts`, 00-overview §8): FR-POST-08 저장하지 않고 다른 화면으로 이동하면 확인 대화상자, 탭 닫기는 `beforeunload` / 저장하면 경고 없음 /
  FR-POST-09 이미지 파일 붙여 넣기·끌어 놓기(`DataTransfer`로 파일 항목을 담아 보낸다) → "이미지 업로드는 지원하지 않습니다", 본문 그대로 / 외부 이미지 링크는 저장 /
  FR-POST-03 쓰기 권한이 있는 카테고리만 선택지에 / FR-POST-07 제목 201자 오류 표시 / NFR-SEC-04 본문의 `<script>`가 실행되지 않는다(`window` 표지 값으로 판정) / `@narrow` 편집 화면 가로 넘침.
- 완료 조건: typecheck, build, `npm run test:e2e` 통과. `grep -rn "v-html" client/src` 결과가 없다. `grep -rn "usageStatistics: false" client/src`가 두 곳(Editor, Viewer).

#### I-2.4 관리자 화면
- 읽을 파일: 04-screens.md §4 CategoryAdminView/UserAdminView, 03-api.md §4·§7
- 할 일: 두 관리자 화면과 `api/admin.ts`.
- e2e(`e2e/admin.spec.ts`, 00-overview §8): 카테고리 추가·이름 바꾸기·위로/아래로 순서·삭제 409 → 일괄 이동 대화상자 / 회원 검색, 역할·상태 바꾸기, 409면 값이 되돌아간다 / 회원은 관리 화면에 못 들어간다 / `@narrow` 관리 화면 가로 넘침.
- 완료 조건: typecheck, build, `npm run test:e2e` 통과.

### I-3 통합
#### I-3.1 운영 모드와 README
- 읽을 파일: 03-api.md §8, 00-overview.md §5~6
- 할 일: 운영 모드 정적 파일 서비스, `README.md`(요구 환경, 설치, `server/.env`, 첫 관리자 만들기, 개발·운영 실행, 테스트 — NFR-OPS-01).
- 완료 조건: `npm run build && npm start` 후 `curl -s localhost:4000/`이 HTML을, `curl -s localhost:4000/api/health`가 `{"ok":true}`를 준다. 서버를 끈다.

#### I-3.2 통합 점검과 완료 보고
- 읽을 파일: `docs/requirements.md`, `docs/manual-test.md`
- 할 일: `scripts/smoke.sh`(curl로 가입 → 로그인 → 글 작성 → 검색 → 삭제 → 검색에서 사라짐을 확인, `Origin` 헤더 포함, 실패하면 종료 코드 1),
  `docs/coverage.md`(요구사항 ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 여부), 그리고 `docs/DONE.md`(한 일, 테스트 결과, 남은 문제).
- 완료 조건: `npm run typecheck`, `npm test`, `npm run test:e2e`, `bash scripts/smoke.sh`(운영 모드 서버 실행 중) 통과. `docs/coverage.md`에 요구사항 ID가 모두 있다.

### I-4 정정 (1차 완료 뒤)
#### I-4.1 동시 요청 결함 정정 (2026-10-25 추가, §3)
- 읽을 파일: 이 파일 §3, 03-api.md §3의 시도 제한·§5, 02-data-model.md §5의 posts 행과 표 아래 문단
- 할 일: `lib/rateLimit.ts`에 키 단위 직렬화 `withKey(key, fn)`를 두고, `routes/auth.ts` 로그인의 거부 판정부터 실패 기록까지를 그 안에서 한다.
  `repositories/posts.ts`에 `findPostForUpdate`를 더하고 `updatePost`·`recategorizePost`·`softDeletePost`의 조건에 `deleted_at IS NULL`을 넣는다.
  `routes/posts.ts`(수정·삭제)와 `routes/admin.ts`(재분류)는 `withTx` 안에서 잠근 뒤 판정·저장한다.
  그다음 `docs/DONE.md`를 새로 쓴다. 1차 완료 보고는 `docs/DONE-round1.md`로 옮겨 두었다 — 그것을 가리키고 이번 정정과 테스트 결과를 적는다.
  `docs/coverage.md`의 FR-AUTH-05·FR-POST-06·FR-PERM-04 행에 새 테스트 이름을 더한다.
- 테스트(서버, 실제 HTTP 요청을 `Promise.all`로 동시에): FR-AUTH-05 실패 4번 뒤 틀린 비밀번호 20개를 동시에 보내면 401 하나와 429 열아홉이고, 그 뒤 맞는 비밀번호도 429 /
  FR-AUTH-05 다른 이메일의 로그인은 그 동안에도 200 / FR-POST-06 같은 글을 동시에 두 번 지우면 204 하나와 404 하나이고 `deleted_at`이 바뀌지 않는다(20번 반복) /
  FR-POST-06 수정과 삭제를 동시에 보내도 500이 없고, 수정이 404이면 제목이 그대로다(20번 반복) /
  FR-POST-06 저장소 단위: 삭제한 글에 `updatePost`·`recategorizePost`는 null, `softDeletePost`는 false이고 행이 바뀌지 않는다.
- 완료 조건: `npm run typecheck`, `npm test`, `npm run test:e2e`, `bash scripts/smoke.sh`(운영 모드 서버 실행 중) 통과. 끝나고 4000·5173 포트에 남은 서버가 없다. `docs/DONE.md`가 있다.

### I-5 첨부 파일 (요구사항 1.1, 2026-10-26 추가, §3)
#### I-5.1 첨부 파일 서버
- 읽을 파일: `docs/requirements.md` §3.7·§4, 03-api.md §1·§2·§9, 02-data-model.md §3.1·§4·§5, 01-permissions.md §3, 00-overview.md §6
- 할 일: `db/migrations/002_attachments.sql`, `config.ts`(`attachmentMaxBytes`, `attachmentMaxCount`), `server/.env.example`에 두 이름, `lib/attachments.ts`, `repositories/attachments.ts`,
  `routes/attachments.ts`(app에 마운트), `routes/posts.ts`의 상세 응답에 `attachments`. `test/helpers.ts`의 테스트 설정에 `attachmentMaxBytes: 1024`, `attachmentMaxCount: 3`.
- 테스트(`test/attachments.test.ts`, supertest — 올리기는 `.set('Content-Type', 'application/octet-stream').query({ filename }).send(Buffer)`):
  요구사항 §4 두 행의 모든 칸(첨부 추가·삭제: 비회원 401 / 회원 자기 글 201·204 / 회원 남의 글 403 / 관리자 자기 글 201·204 / 관리자 남의 글 403, 내려받기: 다섯 칸 200) /
  강등된 전 관리자는 "관리자" 쓰기 권한 카테고리의 자기 글에 첨부를 올릴 수 없다(403) /
  FR-ATT-01 올린 뒤 상세 `attachments`에 이름·크기가 있고 글 `updatedAt`이 그대로 / FR-ATT-02 삭제 204 뒤 상세에서 빠지고 내려받기 404, 다른 글의 첨부 id로 삭제하면 404, `updatedAt` 그대로 /
  FR-ATT-03 한도와 같은 크기 201 · 한도 + 1바이트 400(details path `file`) · 0바이트 400 / 한도 개수까지 201, 그다음 409 / 환경 변수가 없으면 설정 기본값이 10485760과 5 /
  FR-ATT-03 같은 글에 (한도 + 1)개를 `Promise.all`로 동시에 올리면 201이 한도 개수, 409가 하나이고 DB의 첨부 수가 한도와 같다 /
  FR-ATT-04 `보고서.PDF` 201(대소문자 무시) · `run.exe` · `noext` · `.pdf` · `a/b.pdf` · 256자 이름 · `x.svg` 400(details path `filename`) /
  FR-ATT-05 비회원이 내려받은 바이트가 올린 것과 같고 `Content-Disposition`에 `filename*=UTF-8''`로 인코딩한 한글 이름이 있다 /
  FR-ATT-06 png도 `Content-Type: application/octet-stream`, `X-Content-Type-Options: nosniff`, `Content-Disposition`이 `attachment`로 시작 /
  FR-ATT-07 글을 삭제하면 내려받기·올리기·첨부 삭제가 404이고 첨부 행은 DB에 남는다 / FR-ATT-07 올리기와 글 삭제를 동시에 20번 보내도 500이 없다 /
  NFR-SEC-03 `Origin` 없는 올리기 403 / `GET /api/attachments/policy` 값 / 목록·검색 응답에 `attachments`가 없다.
- 완료 조건: `npm run typecheck`, `npm test` 통과.

#### I-5.2 첨부 파일 화면
- 읽을 파일: 04-screens.md §1·§4 PostDetailView/PostEditView·§5 MarkdownEditor, 03-api.md §2·§9, 00-overview.md §8
- 할 일: `api/attachments.ts`, `api/types.ts`(`Attachment`, `AttachmentPolicy`, `PostDetail.attachments`), `utils/files.ts`, PostDetailView 첨부 목록, PostEditView 첨부 영역, MarkdownEditor 파일 막기.
  `playwright.config.ts`의 서버 webServer env에 `ATTACHMENT_MAX_BYTES=1048576`, `ATTACHMENT_MAX_COUNT=3`. `e2e/helpers.ts`의 `TRUNCATE`에 `attachments`.
- 테스트: `client/src/utils/files.test.ts`(`formatSize` 500B·1.5KB·10MB, `extensionOf`, `checkFile`의 확장자·크기·0바이트) /
  e2e `e2e/attachments.spec.ts`(파일은 `setInputFiles({ name, mimeType, buffer })`, 내려받기는 `page.waitForEvent('download')`):
  FR-ATT-01 작성 화면에서 파일 둘을 고르고 저장하면 상세에 두 첨부(이름·크기)가 있고 수정일이 보이지 않는다 / FR-ATT-01 수정 화면에서 고른 파일이 바로 목록에 더해진다 /
  FR-ATT-02 수정 화면에서 [삭제] → 확인 대화상자 → 목록과 상세에서 사라진다 /
  FR-ATT-03 1MB를 넘는 파일은 이유를 보이고 목록에 더하지 않는다 / 세 개가 있으면 네 번째는 이유를 보인다 / FR-ATT-04 `.exe`는 이유를 보인다 /
  FR-ATT-05 비회원이 상세에서 파일 이름 링크를 누르면 내려받은 파일의 `suggestedFilename()`이 한글 이름 그대로이고 내용이 같다 /
  FR-ATT-06 png 첨부가 상세 화면에 `img`로 보이지 않는다 / 편집기에 PDF 파일을 끌어 놓으면 "파일은 아래 첨부 파일 칸에서 올려 주세요."가 보이고 본문이 그대로이며 이벤트의 `defaultPrevented`가 참이다 /
  FR-POST-09 기존 이미지 붙여 넣기·끌어 놓기 테스트가 그대로 통과한다 / FR-POST-08 작성 화면에서 파일만 고르고 떠나도 경고한다 / FR-PERM-06 남의 글 상세에 첨부 삭제 버튼이 없다 /
  NFR-SEC-04 파일 이름 `<img src=x onerror=window.__x=1>.pdf`가 글자로 보이고 실행되지 않는다 / `@narrow` 긴 파일 이름이 있는 상세·수정 화면의 가로 넘침.
- 완료 조건: typecheck, `npm test`, build, `npm run test:e2e` 통과. `grep -rn "v-html" client/src` 결과가 없다. 끝난 뒤 4000·5173 포트에 남은 서버가 없다.

#### I-5.3 첨부 파일 통합 점검과 완료 보고
- 읽을 파일: `docs/requirements.md` §3.7·§4, `docs/coverage.md`, `scripts/smoke.sh`, `README.md`
- 할 일: `scripts/smoke.sh`에 첨부 단계(글 작성 → 파일 올리기 201 → 상세 `attachments` 1개 → 내려받은 파일이 올린 파일과 같다(`cmp`) → 첨부 삭제 204 → 내려받기 404)를 더한다.
  `docs/coverage.md`에 FR-ATT-01~07 행과 요구사항 §4 두 행을 더한다. README의 환경 변수 표에 `ATTACHMENT_MAX_BYTES`·`ATTACHMENT_MAX_COUNT`. `docs/manual-test.md`에는 e2e로 판정할 수 없는 첨부 영역의 모양만 더한다.
  그다음 `docs/DONE.md`를 새로 쓴다. 앞 보고는 `docs/DONE-round1.md`(I-1.1~I-3.2)와 `docs/DONE-round2.md`(I-4.1)로 옮겨 두었다 — 그것을 가리키고 이번에 한 일, 테스트 결과, 남은 문제를 적는다.
- 완료 조건: `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `bash scripts/smoke.sh`(운영 모드 서버 실행 중) 통과. `docs/coverage.md`에 FR-ATT-01~07이 있다. 끝나고 4000·5173 포트에 남은 서버가 없다. `docs/DONE.md`가 있다.

### I-6 가입 금지 이름 (요구사항 1.2, 2026-10-26 추가, §3)
#### I-6.1 가입 금지 이름과 완료 보고
- 읽을 파일: `docs/requirements.md` §3.1 FR-AUTH-06, 03-api.md §3, 00-overview.md §6
- 할 일: `lib/reservedNames.ts`(`normalizeName`, `isReservedName`), `config.ts`(`reservedAccountNames`), `server/.env.example`에 `RESERVED_ACCOUNT_NAMES`, `routes/auth.ts` 회원가입에 금지 이름 검사.
  README의 환경 변수 표에 `RESERVED_ACCOUNT_NAMES`, `docs/coverage.md`에 FR-AUTH-06 행. 기존 테스트가 쓰는 표시 이름·이메일이 기본 목록에 걸리면 테스트 값을 바꾼다.
  그다음 `docs/DONE.md`를 새로 쓴다. 앞 보고는 `docs/DONE-round1.md`(I-1.1~I-3.2), `docs/DONE-round2.md`(I-4.1), `docs/DONE-round3.md`(I-5.1~I-5.3)로 옮겨 두었다 — 그것을 가리키고 이번에 한 일과 테스트 결과를 적는다.
- 테스트: `normalizeName` 단위(`Admin`·`ad-min`·`admin01`·`ＡＤＭＩＮ`·`관리자 2`는 목록 낱말과 같고 `badminton`·`administration`·`1admin`은 다르다) /
  FR-AUTH-06 표시 이름 `Admin` 400(details path `displayName`) · 이메일 `admin@example.com` 400(path `email`) · 둘 다 걸리면 details 두 항목 · `badminton` 201 · 금지 이름이면 사용자가 만들어지지 않는다 /
  FR-AUTH-06 설정: 환경 변수가 없으면 기본 목록 8개, `RESERVED_ACCOUNT_NAMES=foo`면 `admin` 201·`foo` 400, 빈 문자열이면 `admin` 201 /
  FR-AUTH-06 시드는 `ADMIN_EMAIL=admin@…`, `ADMIN_NAME=관리자`로도 첫 관리자를 만든다(FR-ADM-05) /
  e2e(`e2e/auth.spec.ts`) 가입 화면에서 표시 이름 `admin`이면 그 칸에 "사용할 수 없는 표시 이름입니다."가 보이고 가입되지 않는다.
- 완료 조건: `npm run typecheck`, `npm test`, `npm run test:e2e` 통과. `docs/coverage.md`에 FR-AUTH-06이 있다. 끝나고 4000·5173 포트에 남은 서버가 없다. `docs/DONE.md`가 있다.

## 3. 기술서 정정 기록
구현이 시작된 뒤 고친 곳이다. 이미 끝난 작업의 코드는 I-1.8에서 고친다(1차 완료 뒤의 정정은 I-4.1, 요구사항 1.1의 추가는 I-5.x, 1.2는 I-6.1).

| 날짜 | 고친 곳 | 무엇 | 왜 | 반영 작업 |
|---|---|---|---|---|
| 2026-10-25 | 03-api.md §6 1번 | 검색어 단어를 5개로 자르지 않는다 | 여섯 단어로 검색하면 여섯 번째 단어가 없는 글도 나와 FR-SRCH-02(모두 들어 있는 글만)와 어긋난다 | I-1.8 |
| 2026-10-25 | 03-api.md §3 시도 제한 | rolling 창, 거부는 5번째 실패 시각부터 15분, 성공해도 실패 기록을 지우지 않는다 | 고정 창은 창 경계에 걸친 "15분 안 5번"을 놓치고 거부 기간이 15분보다 짧아진다. 성공으로 지우면 사이에 성공을 끼운 5번 실패를 거부하지 못한다(FR-AUTH-05) | I-1.8 |
| 2026-10-25 | 03-api.md §7, 02-data-model.md §5 | 역할·상태 변경에서 활성 관리자 행을 `FOR UPDATE`로 잠근 뒤 수를 판정한다 | 잠금 없이 세면 동시 강등으로 활성 관리자가 0명이 된다(FR-ADM-04) | I-1.7 또는 I-1.8 |
| 2026-10-25 | 02-data-model.md §6 | 시드가 ADMIN 값에 가입 규칙을 적용한다 | 시드로 8자 미만 비밀번호의 관리자를 만들 수 있었다(FR-AUTH-01 규칙, FR-ADM-05) | I-1.8 |
| 2026-10-25 | 00-overview.md §2·§3·§5·§6·§8, 이 파일 I-2.3·I-2.4·I-2.5·I-3.2 | 화면 e2e(Playwright 1.63.0) 도입, 화면 작업 완료 조건에 e2e 통과 | 화면 작업에 판정 장치가 없어 manual-test 항목이 "미확인"으로 쌓였다(I-2.1만 20여 개). 대부분은 문구·DOM·URL·뷰포트로 판정할 수 있다 | I-2.5, I-2.3, I-2.4, I-3.2 |
| 2026-10-25 | 03-api.md §3 시도 제한·§5, 02-data-model.md §5, 이 파일 I-4.1 | 같은 키의 로그인을 키 단위로 직렬화한다. 글 수정·삭제·재분류는 글 행을 잠근 뒤 판정·저장하고, 저장 문에 `deleted_at IS NULL`을 넣는다 | 1차 완료 코드(e31127a)에서 실행으로 확인한 결함: 실패 4번 뒤 동시 20개가 모두 비밀번호 대조까지 갔다(FR-AUTH-05). 수정·삭제 동시 200번 중 112번 삭제된 글이 바뀌었고, 동시 두 번 삭제는 200번 모두 둘 다 204였다(FR-POST-06) | I-4.1 |
| 2026-10-26 | 요구사항 1.1(§3.7 FR-ATT-01~07, §4 두 행), 00-overview §2·§3·§6·§8, 01-permissions §3, 02-data-model §3.1·§4·§5, 03-api §1·§2·§9, 04-screens §1·§4·§5, 이 파일 I-5.1~I-5.3 | 글 첨부 파일(올리기·내려받기)을 더한다. 파일은 DB(`bytea`)에 두고, 올리기 본문은 `express.raw`로 받고, 내려받기는 항상 `attachment`·`application/octet-stream`·`nosniff`다. 편집기는 capture 단계에서 모든 파일을 막는다 | 사용자 요청(2026-10-26). 사용자가 정한 것: 한도는 설정으로(기본 10MB·5개), 허용 목록(문서·이미지·압축), 내려받기만(본문에 넣지 않음), 추가·삭제는 소유자만(글 수정과 같은 규칙). 설계에서 고른 것: DB 저장(고아 파일·경로 처리가 없고 글 잠금과 같은 트랜잭션에 묶인다), `express.raw`(multipart 라이브러리 없이 한 요청에 파일 하나), 첨부 변경은 수정일을 바꾸지 않는다(작성 화면에서 함께 올린 파일이 새 글에 수정일을 찍지 않게), 편집기 파일 막기(라이브러리는 이미지 파일만 훅으로 보낸다) | I-5.1, I-5.2, I-5.3 |
| 2026-10-26 | 요구사항 1.2(FR-AUTH-06), 00-overview §3·§6, 03-api §3, 이 파일 I-6.1 | 회원가입에서 금지 이름을 막는다(표시 이름·이메일 아이디, 정리한 뒤 같으면 거부, 목록은 `RESERVED_ACCOUNT_NAMES`) | 사용자 요청(2026-10-26). 사용자가 정한 것: 두 칸 모두, 대소문자·공백·기호·끝 숫자를 뺀 뒤 같으면 거부, 기본 목록 root, admin, administrator, system, dba, 관리자, 운영자, 시스템, 회원가입만(첫 관리자 시드는 제외). 설계에서 고른 것: `lib/fields.ts`가 아니라 회원가입 라우트에서 검사한다(시드와 같이 쓰는 규칙이라 넣으면 시드도 막힌다), NFKC로 전각 문자를 맞춘다 | I-6.1 |
