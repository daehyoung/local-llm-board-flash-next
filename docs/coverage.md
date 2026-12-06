# 요구사항 충족 점검 (I-3.2 · I-4.1에서 동시 요청 항목 보강 · I-5.3에서 첨부 파일 7개 추가 · I-6.1에서 가입 금지 이름 1개 추가)

기준 문서: `docs/requirements.md` **1.2**. 이 표는 그 문서의 요구사항 ID **65개**(기능 48 · 비기능 12 · 제약 5)를 한 번씩 다 다룬다.
각 줄에는 **어디에 구현했는지**(구현 위치)와 **무엇으로 확인하는지**(테스트 이름 또는 수동 점검 항목)를 담는다.

확인 종류와 실행 명령(README 7절):

| 표지 | 실행 | 범위 |
|---|---|---|
| `서버` | `npm test` | `server/test/*.test.ts` (vitest + supertest) — API·저장소·검색·시드 |
| `클` | `npm test` | `client/src/**/*.test.ts` (vitest) — 화면이 쓰는 순수 함수 |
| `화면` | `npm run test:e2e` | `e2e/*.spec.ts` (Playwright/Chromium 1280×800, `@narrow` 360×740) |
| `스모크` | `bash scripts/smoke.sh` | 운영 모드 서버에 curl로 한 흐름(가입→로그인→작성→검색→삭제→사라짐). `스모크 3)` 처럼 쓰면 그 스크립트의 단계 번호 |
| `검사` | I-2.3·I-3.1 완료 조건의 문자열·파일 검사 | 자동 테스트로 판정하지 못하는 것 (`grep` 등) |
| `사람` | `docs/manual-test.md` | 색·여백·문장의 자연스러움처럼 판정이 눈에만 남은 항목 |

테스트 이름에는 요구사항 ID가 들어 있다(NFR-QA-01). 한 ID의 테스트가 여러 개일 때는 본 항목을 한 줄로 옮기고 **개수를 괄호에** 적었다(`외 N건`).
수행 결과는 `docs/DONE.md`에 있고, 같은 표를 다시 실행하면 같은 결과가 나온다.

## 1. 기능 요구사항 (FR)

### 1.1 인증 (AUTH) — 요구사항 §3.1

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-AUTH-01 | `server/src/routes/auth.ts`(`signupSchema`·`POST /api/auth/signup`·23505→409), `server/src/repositories/users.ts`(`normalizeEmail`), `client/src/views/SignupView.vue`, `client/src/api/auth.ts` | 서버 `auth.test.ts > FR-AUTH-01 가입에 성공하면 201과 User, sid 쿠키가 오고 바로 로그인 상태다`(외 2건), `db.test.ts > FR-AUTH-01 기준을 DB에서 확인한다: 대소문자만 다른 이메일은 unique 위반`, 화면 `auth.spec.ts > FR-AUTH-01 가입과 동시에 로그인된다`(외 3건), 스모크 3) | 충족 |
| FR-AUTH-02 | `routes/auth.ts`(login·`LOGIN_FAILED_MESSAGE`·비활성 403), `views/LoginView.vue` | 서버 `auth.test.ts > FR-AUTH-02 이메일이 없을 때와 비밀번호가 틀릴 때의 메시지가 같다`(외 2건 — 메시지는 두 경우를 비교해 확인), 화면 `auth.spec.ts > FR-AUTH-02 로그인 실패 문구는 원인을 구분하지 않는다`(외 2건), 스모크 4) | 충족 |
| FR-AUTH-03 | `routes/auth.ts`(logout·세션 삭제), `lib/session.ts`(`clearSessionCookie`), `client/src/stores/auth.ts`, `client/src/layouts/DefaultLayout.vue`([로그아웃]) | 서버 `auth.test.ts > FR-AUTH-03 로그아웃은 쿠키를 지우고 /me를 401로 바꾼다(서버에서도 세션이 사라진다)` · `…로그아웃 전에 발급된 쿠키 값을 그대로 재사용해도 /me는 401`, 화면 `auth.spec.ts > FR-AUTH-03 로그아웃 후 새로 고침해도 비회원이다`(외 2건 — 뒤로 가기·다른 탭 401), 스모크 4)·11) | 충족 |
| FR-AUTH-04 | `lib/session.ts`(`sessionExpiresAt`·`newSessionToken`·쿠키 `Max-Age`), `server/src/config.ts`(`SESSION_TTL_DAYS`), `client/src/main.ts`(마운트 전에 `fetchMe()`를 기다린다 — 새로 고침에서도 앱바가 회원으로 뜬다) | 서버 `auth.test.ts > FR-AUTH-04 /me는 로그인 전 401, 로그인 후 200이고 세션은 7일 후 만료된다`, 화면 `auth.spec.ts > FR-AUTH-04 새로 고침에도 앱바에 표시 이름이 남는다` | 충족 |
| FR-AUTH-05 | `server/src/lib/rateLimit.ts`(rolling 창·`blockedUntil`·성공으로 지우지 않음·**키 단위 직렬화 `withKey`**), `routes/auth.ts`(429. 거부 판정→조회→대조→실패 기록을 `withKey` 안에서 한다), `views/LoginView.vue`(`잠시 후 다시 시도하세요.`) | 서버 `auth.test.ts > FR-AUTH-05 같은 접속지에서 같은 이메일로 5번 실패하면 6번째는 맞는 비밀번호도 429` 외 2건, **동시 요청 2건**(`FR-AUTH-05 실패 4번 뒤 틀린 비밀번호 20개를 동시에 보내면 401 하나와 429 열아홉이고…` · `FR-AUTH-05 같은 키를 직렬화하는 동안에도 다른 이메일의 로그인은 200이고, 같은 키는 순서대로 세진다` — `Promise.all`로 같은 키를 함께 보낸다), 단위 3건(`lib/rateLimit.ts` 규칙 — 05-plan §3의 2026-10-25 정정 반영), 화면 `auth.spec.ts > FR-AUTH-05 시도 제한에 걸리면 잠시 후 다시 시도하세요` | 충족 |
| FR-AUTH-06 | `server/src/lib/reservedNames.ts`(`normalizeName`·`DEFAULT_RESERVED_ACCOUNT_NAMES` 8개·`parseReservedAccountNames`·`isReservedName`·`emailIdPart`), `server/src/config.ts`(`RESERVED_ACCOUNT_NAMES` → `config.reservedAccountNames`. 환경 변수에 **이름이 없으면** 기본 목록 8개, **빈 문자열이면** 빈 목록), `routes/auth.ts`(**회원가입에서만** 검사한다. 순서는 zod 형식(400) → 금지 이름(400, `details.path`가 `displayName`/`email`) → 이메일 중복(409). `signupSchema`에는 넣지 않아 첫 관리자 시드(FR-ADM-05)는 걸리지 않는다), `client/src/views/SignupView.vue`(서버 `details`를 각 칸 아래에 표시) | 서버 `auth.test.ts > FR-AUTH-06 가입 금지 이름` 6건(`…비교 모양: Admin·ad-min·admin01·ＡＤＭＩＮ·관리자 2는 목록 낱말과 같고 badminton·administration·1admin은 다르다` · `…표시 이름이 금지 이름(Admin)이면 400과 details.path=displayName이고 회원은 만들어지지 않는다` · `…이메일 아이디가 금지 이름(admin@…)이면 400과 details.path=email이다` · `…표시 이름과 이메일 아이디가 둘 다 걸리면 details가 두 항목이다` · `…목록 낱말과 다른 이름(badminton)과 같은 아이디가 아닌 이메일(admin.e2e@…)은 201로 가입된다` · `…설정: 환경 변수가 없으면 기본 목록 8개, RESERVED_ACCOUNT_NAMES=foo면 admin 201·foo 400, 빈 문자열이면 admin 201`), `db.test.ts > FR-AUTH-06 FR-ADM-05 시드는 금지 이름(admin@…, 관리자)으로도 첫 관리자를 만든다`, 화면 `auth.spec.ts > FR-AUTH-06 금지 이름이면 그 칸 아래에 이유가 보이고 가입되지 않는다` | 충족 |

### 1.2 권한 (PERM) — 요구사항 §3.2·§4

권한 판정은 전부 서버에 있다(`client/src`는 상세 응답의 `permissions`를 볼 뿐 숨기지 않는다 — FR-PERM-06의 요구).

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-PERM-01 | `server/src/lib/permissions.ts`(순수 함수 4개 + `postPermissions`), `middleware/auth.ts`(`requireAuth`·`requireAdmin`), `routes/*.ts`의 검사 | §2의 권한 규칙표 대응 표(표의 8행마다 테스트). 서버 `posts.test.ts`의 `FR-PERM-01 요구사항 §4 표의 보기 행` 절 2건(`… 글 상세는 비회원·회원(자기/남의)·관리자(자기/남의) 모두 볼 수 있다`, `FR-PERM-01 없거나 삭제된 글은 네 종류 누구에게나 404`), `categories.test.ts > FR-CAT-01 카테고리를 만드는 일은 비회원 401, 회원은 403`, `admin.test.ts > FR-PERM-01 §4 표의 … 행: 비회원 401`(외 2건) | 충족 |
| FR-PERM-02 | `lib/permissions.ts`(`canEditPost`), `routes/posts.ts` PATCH | 서버 `posts.test.ts > FR-PERM-02 회원은 자기 글만 수정할 수 있다(비회원 401, 남의 글 403)` · `FR-PERM-02 관리자는 남의 글의 제목과 본문을 수정할 수 없다(403), 자기 글은 O`, 화면 `edit.spec.ts > FR-PERM-02 수정 권한이 없는 글의 수정 화면은 상세로 돌려보낸다` | 충족 |
| FR-PERM-03 | `lib/permissions.ts`(`canDeletePost`), `routes/posts.ts` DELETE | 서버 `posts.test.ts > FR-PERM-03 소유자와 관리자는 삭제할 수 있다(관리자는 남의 글도)` · `FR-PERM-03 회원은 남의 글을 삭제할 수 없고(403) 비회원은 로그인 필요하다(401)`, 화면 `detail.spec.ts > FR-PERM-03 관리자는 남의 글도 삭제한다`, 스모크 9) | 충족 |
| FR-PERM-04 | `lib/permissions.ts`(`canRecategorizePost`), `routes/admin.ts`(`PATCH /api/admin/posts/:id/category`를 `withTx` 안에서 `findPostForUpdate` → 판정 → `recategorizePost`로 돌린다), `repositories/posts.ts`(`findPostForUpdate`·`recategorizePost`의 `deleted_at is null`), `client/src/api/admin.ts`(`recategorizePost`) | 서버 `posts.test.ts > FR-PERM-04 재분류해도 제목·본문·소유자·수정일은 그대로다`(관리자 자기·남의 글 모두) · `FR-PERM-04 회원은 재분류할 수 없다…`(외 1건) · **동시·잠금 2건**(`FR-PERM-04 재분류와 삭제를 동시에 보내도 삭제된 글의 카테고리는 그대로다(20번 반복)` · `FR-PERM-04 다른 요청이 카테고리를 바꾸는 동안에도 findPostForUpdate는 글을 놓치지 않는다`), 화면 `detail.spec.ts > FR-PERM-04 관리자의 분류 변경은 칩만 바꾸고 수정일을 만들지 않는다` | 충족 |
| FR-PERM-05 | `lib/permissions.ts`(`canWriteCategory`), `repositories/categories.ts`(`write_role`), `routes/posts.ts`(PATCH는 **수정 후** 카테고리로 검사), `client/src/stores/categories.ts`(`writable`) | 서버 `posts.test.ts > FR-PERM-05 회원과 관리자가 글을 쓰고 비회원은 401 UNAUTHENTICATED` · `FR-PERM-05 공지 카테고리에는 관리자만 글을 쓴다(회원 403, 비회원 401)` · `FR-PERM-05 자기 글이어도 관리자 쓰기 카테고리로 옮기는 수정은 403` · `FR-PERM-05 강등된 전 관리자는 공지 카테고리의 자기 글이 수정 false이고 수정하면 403, 다른 카테고리로 옮기면 O` (외 2건 — 쓰기 권한을 바꾼 직후 판정, 카테고리 값의 저장·응답), 첨부 — 서버 `attachments.test.ts > FR-PERM-05 강등된 전 관리자는 관리자 쓰기 카테고리의 자기 글에 첨부를 올릴 수 없다(403)`, 화면 `edit.spec.ts > FR-POST-03 쓰기 권한이 있는 카테고리만 선택지에 보인다`, 스모크 5) | 충족 |
| FR-PERM-06 | `routes/posts.ts`(`toPostDetail`의 `permissions`), `client/src/views/PostDetailView.vue`(서버 값으로 버튼), `client/src/router/index.ts`(`requiresAdmin` 가드) | 서버 `posts.test.ts > FR-PERM-06 비회원은 전부 false, 소유자는 수정·삭제, 관리자는 삭제·재분류`, 화면 `detail.spec.ts > FR-PERM-06 상세 동작 버튼은 서버가 준 권한대로 보인다`, `admin.spec.ts > FR-ADM-01·FR-PERM-06 회원과 비회원은 관리 화면에 들어가지 못한다`, 첨부 — 화면 `attachments.spec.ts > FR-PERM-06 남의 글 상세에는 첨부 삭제 단추가 없다(상세는 어디나 그렇다)` | 충족 |

### 1.3 카테고리 (CAT) — 요구사항 §3.3

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-CAT-01 | `server/src/routes/categories.ts`(`GET /api/categories`), `repositories/categories.ts`(`buildCategoryTree`, `sort_order, id` 순), `client/src/components/CategoryTree.vue`, `views/admin/CategoryAdminView.vue` | 서버 `categories.test.ts > FR-CAT-01 최상위·하위 트리와 같은 상위 안의 순서대로 나온다` · `FR-CAT-01 카테고리를 만드는 일은 비회원 401, 회원은 403`, 화면 `admin.spec.ts > FR-CAT-02 하위 추가는 최상위 행에만 있다…`(행 배치), 스모크 5) | 충족 |
| FR-CAT-02 | `routes/admin.ts`(POST), `repositories/categories.ts`(`createCategory`), `client/src/api/admin.ts`, `CategoryAdminView.vue`(추가 대화상자) | 서버 `categories.test.ts > FR-CAT-02 같은 상위 안에 같은 이름은 409, 다른 상위에는 같은 이름을 허용한다`(외 2건 — 하위의 하위/없는 상위 400, 이름 1자·31자·쓰기 권한 값 400), 화면 `admin.spec.ts > FR-CAT-02·FR-CAT-03 최상위 카테고리를 만들고 이름·쓰기 권한을 바꾼다(이름 중복은 거부)` · `FR-CAT-02 하위 추가는 최상위 행에만 있다…` | 충족 |
| FR-CAT-03 | `routes/admin.ts`(PATCH `/:id`), `client/src/api/admin.ts`(`updateCategory`) | 서버 `categories.test.ts > FR-CAT-03 이름과 쓰기 권한을 바꾸고, 형제와 같은 이름으로 바꾸면 409, 없는 id는 404`, 화면 `admin.spec.ts > FR-CAT-02·FR-CAT-03 …`(이름·쓰기 권한 수정 포함) | 충족 |
| FR-CAT-04 | `routes/admin.ts`(PUT `order`), `repositories/categories.ts`(`reorderSiblings`), `CategoryAdminView.vue`([위로][아래로]) | 서버 `categories.test.ts > FR-CAT-04 같은 상위 안에서 순서를 바꾸면 트리에 그 순서가 반영되고 다른 상위는 그대로다`(외 2건 — 집합 불일치 400, 최상위 순서), 화면 `admin.spec.ts > FR-CAT-04 위로·아래로로 같은 상위 안의 순서가 바뀐다` | 충족 |
| FR-CAT-05 | `routes/admin.ts`(DELETE), `repositories/categories.ts`(`countChildren`·`countPosts` — 삭제한 글 포함), `CategoryAdminView.vue`(409 문구 + [글 일괄 이동]) | 서버 `categories.test.ts > FR-CAT-05 하위 카테고리가 있는 카테고리는 409와 이유를 알려준다`(외 2건 — 글/삭제한 글만 있어도 409, 비우면 204), 화면 `admin.spec.ts > FR-CAT-05 하위 카테고리가 있으면 삭제할 수 없고 트리는 그대로다` · `FR-CAT-05·FR-CAT-06 …` | 충족 |
| FR-CAT-06 | `routes/admin.ts`(POST `:id/move-posts`), `repositories/categories.ts`(`movePosts` — 삭제한 글도, `updated_at` 불변) | 서버 `categories.test.ts > FR-CAT-06 한 카테고리의 글을 다른 카테고리로 한꺼번에 옮기고 그 수를 알려준다` · `FR-CAT-06 자기 자신으로 옮기려 하면 400, 없는 대상은 404`, 화면 `admin.spec.ts > FR-CAT-05·FR-CAT-06 글이 있어 삭제가 거부되면 이유를 보이고 글 일괄 이동 대화상자를 연다` | 충족 |
| FR-CAT-07 | `server/src/db/seed.ts`(카테고리 5개: 공지사항(admin)·자유게시판·질문답변(프론트엔드·백엔드)) | 서버 `db.test.ts > FR-CAT-07 FR-ADM-05 시드를 두 번 실행하면 카테고리 5개·활성 관리자 1명으로 같다`, 스모크 5)(시드의 공지사항 = 쓰기 권한이 관리자 카테고리), README 4절 | 충족 |

### 1.4 게시글 (POST) — 요구사항 §3.4

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-POST-01 | `repositories/posts.ts`(`searchPosts` - `childIds`로 하위 포함, 쪽 크기 상수 20), `routes/posts.ts`(`GET /api/posts`), `client/src/views/PostListView.vue`(`v-pagination`) | 서버 `search.test.ts > FR-POST-01 최상위로 필터하면 그 하위 카테고리의 글이 함께 온다`(외 2건), `FR-SRCH-02 검색어 없이 목록만 요청하면 기본 페이지(1쪽 20개)로 답한다`, `search.test.ts`(describe `03-api §1 페이지 응답과 total`)의 `total은 조건에 맞는 전체 개수이고 page·size를 같이 주며 쪽을 나눠 준다`, 화면 `list.spec.ts > FR-POST-01 목록은 최신순 20개, 두 번째 쪽으로 넘어간다`, 스모크 8) | 충족 |
| FR-POST-02 | `routes/posts.ts`(`GET /api/posts/:id`), `client/src/views/PostDetailView.vue`(제목·칩·작성자·작성일·`수정일`), `components/MarkdownViewer.vue`, `client/src/utils/date.ts` | 화면 `detail.spec.ts > FR-POST-02 상세 항목과 수정일은 수정한 글에만 보인다` · `list.spec.ts > FR-POST-02 목록 행을 누르면 상세로 간다`, 스모크 8)(상세의 제목·작성자), 사람 `본문 서식` 행(표·코드 블록의 여백) | 충족 |
| FR-POST-03 | `routes/posts.ts`(POST), `client/src/views/PostEditView.vue`(카테고리 `v-select` = `categories.writable(user)`), `stores/categories.ts` | 화면 `edit.spec.ts > FR-POST-03 쓰기 권한이 있는 카테고리만 선택지에 보인다` · `04-screens §2 ?categoryId는 미리 선택되고, 쓸 수 없는 카테고리는 고르지 않는다`, 스모크 7)(회원 카테고리에 작성) | 충족 |
| FR-POST-04 | `client/src/components/MarkdownEditor.vue`(`initialEditType: 'wysiwyg'`, `previewStyle: 'tab'`, `change` → `getMarkdown()`), `posts.body_md`에 원문 저장 | 화면 `edit.spec.ts > FR-POST-04 WYSIWYG로 열리고 마크다운 모드로 바꿀 수 있다(저장된 본문은 Markdown 원문)`, 스모크 7)(저장된 `bodyMd`가 원문), 사람 `본문 편집과 모드 바꾸기`·`편집기 한국어`·`편집 화면 모양` 행 | 충족 |
| FR-POST-05 | `repositories/posts.ts`(`updatePost` — 바꿀 값만 + `updated_at = now()`), `routes/posts.ts` PATCH, `PostEditView.vue`(수정 화면 값 채움) | 서버 `posts.test.ts > FR-POST-05 제목·본문·카테고리를 바꾸면 수정일이 갱신된다` · `FR-POST-05 카테고리를 바꾸는 것도 수정일의 갱신 대상이다…`, 화면 `edit.spec.ts > FR-POST-05 수정 화면은 기존 값을 채우고, 고치면 수정일이 생긴다` | 충족 |
| FR-POST-06 | `routes/posts.ts` DELETE(`withTx` 안에서 `findPostForUpdate` → 판정 → `softDeletePost`) + `findPost`(삭제 제외), `updatePost`·`recategorizePost`·`softDeletePost`의 `deleted_at is null`(행 유지), `PostDetailView.vue`(확인 대화상자), `searchPosts`의 `deleted_at is null` | 서버 `posts.test.ts > FR-POST-06 삭제한 글의 상세는 404, 이미 삭제된 글을 다시 지우려 해도 404`, `search.test.ts > FR-POST-06 삭제한 글은 목록과 개수에서 빠진다`, **동시·잠금 5건**(`FR-POST-06 같은 글을 동시에 두 번 지우면 204 하나와 404 하나이고 삭제 시각은 그대로다(20번 반복)` · `FR-POST-06 수정과 삭제를 동시에 보내도 500이 없고, 수정이 404이면 제목은 그대로다(20번 반복)` · `FR-POST-06 저장소: 삭제한 글에는 updatePost·recategorizePost는 null, softDeletePost는 false이고 행은 그대로다` · `FR-POST-06 findPostForUpdate는 글 행을 잠그고, 잠을 기다린 요청은 삭제된 글을 보지 못한다` · `FR-POST-06 삭제 요청은 글 행을 잠근 뒤 판정한다(다른 트랜잭션의 잠금에서 기다리는 것이 보인다)`), 화면 `detail.spec.ts > FR-POST-06 글 삭제는 확인을 거치고 목록·상세에서 사라진다` · `FR-POST-06 손으로 고친 주소는 서버에 보내지 않고 없는 글로 답한다`, 스모크 9)(상세 404 + 목록·검색에서 사라짐) | 충족 |
| FR-POST-07 | `routes/posts.ts`(`titleSchema` 1~200·`bodySchema` 1~100,000·trim), `client/src/api/posts.ts`(같은 값과 문구), `PostEditView.vue`(저장 전 검사) | 서버 `posts.test.ts > FR-POST-07 제목 201자·본문 100,001자·공백만 있는 제목은 400, 끝 값(200자·100,000자)은 201` · `FR-POST-07 앞뒤 공백은 버린 값이 저장되고 수정에서도 같은 기준이다`, 화면 `edit.spec.ts > FR-POST-07 제목 201자는 서버에 보내지 않고 칸 아래에 보인다`, 스모크 6)(201자 400 + `details.path`) | 충족 |
| FR-POST-08 | `client/src/views/PostEditView.vue`(`dirty` = 서버 값과 비교, `onBeforeRouteLeave`의 `window.confirm`, `beforeunload`를 dirty일 때만 등록) | 화면 `edit.spec.ts > FR-POST-08 저장하지 않고 다른 화면으로 가면 확인 대화상자` · `FR-POST-08 저장하지 않은 채 탭을 닫으면 브라우저가 확인한다` · `FR-POST-08 저장한 뒤에는 확인하지 않는다`. 첨부 대기도 dirty에 넣는다: `attachments.spec.ts > FR-POST-08 작성 화면에서 파일만 골라도 저장하지 않고 떠나면 확인한다` | 충족 |
| FR-POST-09 | `components/MarkdownEditor.vue`(`hooks.addImageBlobHook`에서 알림만 보이고 콜백을 부르지 않는다) | 화면 `edit.spec.ts > FR-POST-09 이미지를 붙여 넣기·끌어 놓으면 알림만 보이고 본문은 그대로다` · `FR-POST-09 외부 주소 이미지 링크는 저장된다` | 충족 |

### 1.5 검색 (SRCH) — 요구사항 §3.5

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-SRCH-01 | `server/src/lib/search.ts`(`buildSearch`의 `field` 분기), `routes/posts.ts`(`searchQuerySchema.field`) | 서버 `search.test.ts > FR-SRCH-01 기본은 제목+본문, \`field=title\`은 제목만 본다` · `FR-SRCH-01 \`field=author\`는 작성자 표시 이름으로 찾고, 기본 검색 대상에 작성자는 없다`, 화면 `list.spec.ts > FR-SRCH-01 검색 대상은 제목과 작성자` · `FR-SRCH-01·FR-SRCH-04 이상한 값이 든 주소는 기본값 목록으로 본다`, 스모크 8) | 충족 |
| FR-SRCH-02 | `lib/search.ts`(`searchTerms` 공백 분리, 단어 수 상한 없음 — 05-plan §3 정정), `LIKE … escape '\'` + `pg_trgm` 인덱스(`001_init.sql`) | 서버 `search.test.ts > FR-SRCH-02 2글자 검색어 "서버"도 찾는다`(외 5건 — 3글자/부분 일치/두 단어 AND/여섯 단어/검색어 없음) + 단위 `search.test.ts > FR-SRCH-02 공백으로 나눈 단어를 모두 쓴다. 개수로 자르지 않는다`, `db.test.ts > FR-SRCH-02를 DB에서 확인한다: ILIKE 2글자·3글자 부분 일치로 글을 찾는다`, 클 `highlight.test.ts > FR-SRCH-02 공백으로 나눈 여러 단어를 모두 강조한다`(외 1건), 화면 `list.spec.ts > FR-SRCH-02 2글자와 부분 일치 검색` · `FR-SRCH-02 여러 단어를 모두 포함한 글만 찾는다`, 스모크 8) | 충족 |
| FR-SRCH-03 | `server/src/lib/markdown.ts`(`toPlainText` = `remove-markdown`), `posts.body_text`를 저장·수정 때 함께 갱신(`repositories/posts.ts`) | 서버 `posts.test.ts > FR-SRCH-03 body_text에는 Markdown 기호가 없고 내용은 있다` · `FR-SRCH-03 본문을 수정하면 body_text도 함께 바뀐다`, `search.test.ts > FR-SRCH-03 기호로 감싼 내용 자체는 찾는다`(외 2건 — 기호로는 못 찾음, 발췌에도 기호 없음), 화면 `list.spec.ts > FR-SRCH-03 마크다운 기호로는 찾지 않는다` | 충족 |
| FR-SRCH-04 | `lib/search.ts`(`parseKstDate` KST 00:00 경계, `[from, to+1일)`), `routes/posts.ts`(`kstDateSchema`), `client/src/components/PostSearchBar.vue`(시작일·종료일)·`CategoryTree.vue` | 서버 `search.test.ts > FR-SRCH-04 같은 날로 기간을 정하면 그 날(KST)의 글만 온다`(외 2건 — 한쪽만, 시작일>종료일), 화면 `list.spec.ts > FR-SRCH-04 기간은 양 끝 날짜를 포함한다` · `FR-SRCH-04 카테고리는 하위까지 포함한다` · `FR-SRCH-04·FR-SRCH-07 카테고리를 고르면 남은 조건은 남는다`(외 1건 — `FR-SRCH-01·FR-SRCH-04 이상한 값이 든 주소는 기본값 목록으로 본다`) | 충족 |
| FR-SRCH-05 | `lib/search.ts`(관련도 = 제목 3점 + `LEAST(10, 본문 등장 횟수)` → `created_at desc, id desc`), `routes/posts.ts`(`sort`) | 서버 `search.test.ts > FR-SRCH-05 기본은 최신 순(나중에 만든 글이 먼저)`(외 2건), 화면 `list.spec.ts > FR-SRCH-05 정렬은 관련도순과 최신순이 다르다` | 충족 |
| FR-SRCH-06 | `lib/search.ts`(`makeExcerpt`), `searchPosts`의 `excerpt`, `client/src/utils/highlight.ts`(`splitHighlight`), `components/HighlightText.vue`(`<mark>`) | 서버 `search.test.ts > FR-SRCH-06 발췌에 검색어가 들어 있다` · `FR-SRCH-06 본문에 검색어가 없으면 본문의 앞부분을 주고, 짧은 본문은 그대로 준다` + 단위 2건, 클 `highlight.test.ts > FR-SRCH-06 대소문자가 달라도 같은 문자로 찾는다`(외 2건), 화면 `list.spec.ts > FR-SRCH-06 발췌는 검색어 주변을 보여 주고 검색어는 강조한다`, 스모크 8)(발췌에 검색어), 사람 `발췌 모양` 행 | 충족 |
| FR-SRCH-07 | `client/src/views/PostListView.vue`(URL ↔ 조건 양방향, `watch(route.query)`), `PostSearchBar.vue` | 화면 `list.spec.ts > FR-SRCH-07 주소에 조건을 남기고 그대로 다시 연다` · `FR-SRCH-07 상세에서 뒤로 가면 같은 조건·같은 결과` · `FR-SRCH-07 초기화를 누르면 칸과 주소가 돌아간다`(외 1건 — `FR-SRCH-04·FR-SRCH-07 카테고리를 고르면 남은 조건은 남는다`) | 충족 |
| FR-SRCH-08 | `lib/search.ts`(`likePattern` — `\`·`%`·`_` 이스케이프, 정규식 미사용), `client/src/utils/highlight.ts`(문자열 `indexOf`) | 서버 `search.test.ts > FR-SRCH-08 \`"\`, \`*\`, \`(\`, \`\\\`가 든 검색어도 오류 없이 그 문자대로 찾는다` · `FR-SRCH-08 \`%\`, \`_\`는 LIKE 뜻으로 쓰이지 않아 전체를 찾지 않는다`, `GET /api/posts 쿼리 검증 > 범위를 벗어난 파라미터는 400 …`(경계 포함), 클 `highlight.test.ts > FR-SRCH-08 정규식·LIKE 특수문자가 든 검색어도 그 문자 그대로 찾는다`, 화면 `list.spec.ts > FR-SRCH-08 특수문자 검색어는 그 문자 그대로다` | 충족 |

### 1.6 관리자 (ADM) — 요구사항 §3.6

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-ADM-01 | `routes/admin.ts`(`GET /api/admin/users`), `repositories/users.ts`(`listUsers` — 이메일·표시 이름 `ilike`, 역할·상태·가입일), `client/src/views/admin/UserAdminView.vue`, `client/src/layouts/DefaultLayout.vue`([관리] 메뉴) | 서버 `admin.test.ts > FR-ADM-01 이메일의 일부로 검색하고 역할·상태·가입일을 함께 본다`(외 3건 — 표시 이름, 조건 없음/페이지, 쿼리 검증), 화면 `admin.spec.ts > FR-ADM-01 검색은 이메일·표시 이름으로 하고 역할·상태·가입일을 함께 보인다` · `FR-ADM-01 페이지가 넘어가면 나머지 회원이 보인다`(쪽 나누기 판정은 이 테스트가 만든 회원 22명으로만 정한다 — I-5.3) · `FR-ADM-01·FR-PERM-06 회원과 비회원은 관리 화면에 들어가지 못한다`(외 1건 — `auth.spec.ts > FR-ADM-01 관리자 앱바 — [관리] 메뉴로 두 관리 화면에 간다`) | 충족 |
| FR-ADM-02 | `routes/admin.ts`(`PATCH /api/admin/users/:id`), `middleware/auth.ts`(`loadActor`는 매 요청마다 역할을 읽는다) | 서버 `admin.test.ts > FR-ADM-02 회원을 관리자로 바꾸면 그 회원의 다음 요청부터 관리자다`(외 2건 — 강등 후 403, 404/400), 화면 `admin.spec.ts > FR-ADM-02 역할 바꾸기는 그 자리에서 저장된다` | 충족 |
| FR-ADM-03 | `routes/admin.ts`(상태 변경 트랜잭션에서 `deleteSessionsOfUser`), `repositories/sessions.ts` | 서버 `admin.test.ts > FR-ADM-03 비활성화하면 그 회원의 기존 쿠키로 /me 401, 서버 세션은 지워지고 글은 남는다`(외 2건 — 재활성화, 잘못된 값), 화면 `admin.spec.ts > FR-ADM-03 비활성화한 회원은 세션이 사라지고 다시 로그인할 수 없다` | 충족 |
| FR-ADM-04 | `routes/admin.ts`(`lockActiveAdmins`로 활성 관리자 행을 `FOR UPDATE`로 잠근 뒤 판정 — 05-plan §3 정정), `repositories/users.ts` | 서버 `admin.test.ts > FR-ADM-04 마지막 활성 관리자를 강등할 수 없다(409)`(외 5건 — 비활성화, 자기 계정, 동시 강등, 승격, 비활성 관리자), 화면 `admin.spec.ts > FR-ADM-04 마지막 관리자 강등과 자기 계정 비활성화는 409이고 값이 되돌아간다` | 충족 |
| FR-ADM-05 | `server/src/db/seed.ts`(`ADMIN_EMAIL`·`ADMIN_PASSWORD`·`ADMIN_NAME`을 `signupSchema`로 검사, 값은 출력하지 않음), README 3·4절 | 서버 `db.test.ts > FR-ADM-05 FR-AUTH-01 시드는 \`ADMIN_*\`를 가입 규칙으로 검사하고 비밀번호 값은 출력하지 않는다` · `FR-ADM-05 \`npm run seed\`는 비밀번호 7자이면 종료 코드 1로 끝나고 출력에 비밀번호 값이 없다` · `FR-CAT-07 FR-ADM-05 시드를 두 번 실행하면…`, README 4절(설치 순서) | 충족 |

### 1.7 첨부 파일 (ATT) — 요구사항 §3.7 (요구사항 1.1에서 추가)

첨부 파일은 DB(`attachments.data`의 `bytea`)에 둔다. 올리기 본문은 `express.raw`, 내려받기는 항상 `attachment` + `application/octet-stream` + `nosniff`다(03-api §9). 저장 순서는 `routes/attachments.ts`에서 **글 행을 잠근 뒤** 판정·개수 세기·저장이다(I-4.1의 글 잠금 규칙과 같다).

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| FR-ATT-01 | `server/src/routes/attachments.ts`(POST `/api/posts/:id/attachments?filename=` — `express.raw` 본문 → `withTx`(`findPostForUpdate` → `postPermissions().canEdit` → 개수 → `createAttachment`), 글의 `updated_at`을 바꾸지 않는다), `repositories/attachments.ts`, `routes/posts.ts`·`routes/admin.ts`의 `toPostDetail`(상세·작성·수정·재분류 응답에 `attachments`), `client/src/api/attachments.ts`(`uploadAttachment`), `client/src/views/PostEditView.vue`(작성은 대기 목록 → [저장] 때 함께 올리기, 수정은 바로 올리기) | 서버 `attachments.test.ts > FR-ATT-01 올린 뒤 상세 attachments에 이름·크기가 있고 글 updatedAt이 그대로다` · `FR-ATT-01 목록·검색 응답에는 attachments가 없다(상세에만 있다)`, 화면 `attachments.spec.ts > FR-ATT-01 작성 화면에서 파일 둘을 고르고 저장하면 상세에 두 첨부(이름·크기)가 있고 수정일이 보이지 않는다`(외 2건 — 대기에서 빼기, 수정 화면은 바로 목록에 더해짐), 스모크 10)(올리기 201 → 상세 `attachments` 1개 → 수정일 불변), 사람 `첨부 파일 섹션 모양`·`첨부 칸 모양과 안내 문구` 행 | 충족 |
| FR-ATT-02 | `routes/attachments.ts` DELETE `/api/posts/:id/attachments/:attachmentId`(글 행 잠금 → 판정 → `deleteAttachment`. 그 글의 첨부가 아니면 404), `client/src/views/PostEditView.vue`([삭제] → `window.confirm` → 행 제거) | 서버 `attachments.test.ts > FR-ATT-02 삭제 204 뒤 상세에서 빠지고 내려받을 수 없고, 다른 글의 첨부 id로 삭제해도 404, updatedAt 그대로`, 화면 `attachments.spec.ts > FR-ATT-02 수정 화면의 [삭제]는 확인 대화상자를 거쳐 목록과 상세에서 사라진다`, 스모크 10)(삭제 204 → 상세 `attachments` 0개 → 같은 id 내려받기 404) | 충족 |
| FR-ATT-03 | `server/src/config.ts`(`attachmentMaxBytes`·`attachmentMaxCount` = `ATTACHMENT_MAX_BYTES`·`ATTACHMENT_MAX_COUNT`, 기본 `10485760`·`5`, 빈 값은 없는 값), `routes/attachments.ts`(본문 한도는 `express.raw`의 `limit` → `entity.too.large`를 `file` 항목 400으로, 0바이트 400, **글 행을 잠근 뒤** `countAttachments` → 넘으면 409), `GET /api/attachments/policy`(03-api §9 7번), `client/src/utils/files.ts`(`checkFile`·`checkCount` — 서버와 같은 기준과 문구), README 3절의 두 환경 변수 | 서버 `attachments.test.ts`의 `FR-ATT-03` 절 6건(한도 경계·0바이트와 본문 형식·개수 한도 409와 DB 행 수·동시 (한도+1)·동시 (한도+5)·**글 행 잠금 관찰**·설정 기본값과 환경 변수 우선), 화면 `attachments.spec.ts > FR-ATT-03 한도(1MB)를 넘는 파일은 이유를 보이고 목록에 더하지 않는다` · `FR-ATT-03 개수 한도(3개)가 채워지면 네 번째는 이유를 보인다`, 스모크 10)(정책 값과 0바이트 400) | 충족 |
| FR-ATT-04 | `server/src/lib/attachments.ts`(`ATTACHMENT_EXTENSIONS` 19개 = 요구사항 목록 그대로, `checkFilename` — trim 뒤 1~255자, `/`·`\`·제어문자 거부, 마지막 `.` 뒤를 소문자로 바꿔 비교), `routes/attachments.ts`(거부 이유를 `filename` 항목으로), `client/src/utils/files.ts`(`extensionOf`·`acceptAttribute`) | 서버 `attachments.test.ts > FR-ATT-04 확장자 대소문자는 가리지 않는다(보고서.PDF 201)`(외 3건 — 목록 밖·이상한 이름 400과 `details.path`, 이름 255자 통과, 요구사항의 허용 목록 19개 그대로), 화면 `attachments.spec.ts > FR-ATT-04 허용하지 않는 확장자(.exe)는 이유를 보인다` · `FR-ATT-04 [파일 선택] 단추가 숨긴 선택 칸을 열리고, 선택 칸의 accept는 정책 목록이다`, 스모크 10)(`도구.exe` 400 + `details.path=filename`) | 충족 |
| FR-ATT-05 | `routes/attachments.ts`의 내려받기(`res.attachment(filename)` → `Content-Disposition: attachment; filename="…"; filename*=UTF-8''<이름>` — 한글 이름 그대로), `client/src/views/PostDetailView.vue`(`첨부 파일 (N)` 행 = 이름 링크 + 크기), `client/src/api/attachments.ts`(`attachmentUrl`), `client/src/utils/files.ts`(`formatSize`) | 서버 `attachments.test.ts > FR-ATT-05 비회원이 내려받은 바이트가 올린 것과 같고 Content-Disposition에 UTF-8으로 인코딩한 한글 이름이 있다`, 화면 `attachments.spec.ts > FR-ATT-05 비회원이 상세의 파일 이름 링크를 누르면 이름과 내용이 그대로 내려받는다`(`suggestedFilename()`과 바이트), 스모크 10)(쿠키 없이 내려받기 → `filename*`를 디코딩해 이름 비교 + `cmp`로 바이트 동일) | 충족 |
| FR-ATT-06 | `routes/attachments.ts`(내려받기에서 `res.attachment` 뒤에 `Content-Type: application/octet-stream` + `X-Content-Type-Options: nosniff` + `Cache-Control: no-store`를 항상 덮어쓴다), `client/src/views/PostDetailView.vue`(첨부는 링크로만 주고 `<img>`로 그리지 않는다), `client/src/components/MarkdownEditor.vue`(capture `drop`·`paste` — 파일이 있으면 본문을 건드리지 않고 막는다. 이미지는 FR-POST-09 문구) | 서버 `attachments.test.ts > FR-ATT-06 png도 application/octet-stream + nosniff + attachment로 시작하는 Content-Disposition`, 화면 `attachments.spec.ts > FR-ATT-06 이미지 첨부는 상세 화면에 <img>로 보이지 않는다` · `FR-ATT-06 편집기에 PDF 파일을 끌어 놓으면 첨부 칸을 안내하고 본문은 그대로다`, 스모크 10)(본문 형식·`nosniff` 헤더를 실측으로 본다) | 충족 |
| FR-ATT-07 | `routes/attachments.ts`(내려받기가 `findPost`(삭제 제외)로 글을 먼저 보고 없으면 첨부도 "없음"으로 404. `findAttachmentData`는 `post_id` 조건), `repositories/attachments.ts`·`002_attachments.sql`(글을 지워도 첨부 행은 남긴다 — `posts`는 soft delete, `attachments`는 행 유지) | 서버 `attachments.test.ts > FR-ATT-07 글을 삭제하면 내려받기·올리기·첨부 삭제가 404이고 첨부 행은 DB에 남는다` · `FR-ATT-07 올리기와 글 삭제를 동시에 20번 보내도 500이 없다(20번 반복)` · `FR-ATT-05·FR-ATT-07 없는 글·없는 첨부는 내려받기 404`, 스모크 10)(첨부가 있는 글을 삭제한 뒤 내려받기 404) | 충족 |

## 2. §4 권한 규칙표의 모든 칸 (FR-PERM-01의 수용 기준)

요구사항 §4 표의 행마다 테스트를 연결한다. O는 허용, X는 요구된 거부(`401` 로그인 필요, `403` 권한 없음).

| 표의 행 | 거부 칸의 테스트 | 허용 칸의 테스트 |
|---|---|---|
| 글 목록·검색·상세 보기 | — (모두 O) | 서버 `search.test.ts`는 인증 없이(`request(ctx.app)`) 목록·검색을 부른다. 상세는 `posts.test.ts > FR-PERM-01 글 상세는 비회원·회원(자기/남의)·관리자(자기/남의) 모두 볼 수 있다` |
| 글 쓰기 — 쓰기 권한이 "회원" | `FR-PERM-05 회원과 관리자가 글을 쓰고 비회원은 401 UNAUTHENTICATED` | 같은 테스트의 회원·관리자 201 |
| 글 쓰기 — 쓰기 권한이 "관리자" | `FR-PERM-05 공지 카테고리에는 관리자만 글을 쓴다(회원 403, 비회원 401)` | 같은 테스트의 관리자 201 |
| 글 수정 (제목, 본문, 카테고리) | `FR-PERM-02 회원은 자기 글만 수정할 수 있다(비회원 401, 남의 글 403)` · `FR-PERM-02 관리자는 남의 글의 제목과 본문을 수정할 수 없다(403), 자기 글은 O` | 같은 두 테스트의 소유자·관리자 자기 글 O |
| 글 삭제 | `FR-PERM-03 회원은 남의 글을 삭제할 수 없고(403) 비회원은 로그인 필요하다(401)` | `FR-PERM-03 소유자와 관리자는 삭제할 수 있다(관리자는 남의 글도)` |
| 글 재분류 (카테고리만) | `FR-PERM-04 회원은 재분류할 수 없다(자기 글·남의 글 403, 비회원 401)` | `FR-PERM-04 재분류해도 제목·본문·소유자·수정일은 그대로다`(관리자 자기 글·남의 글 두 칸) |
| 카테고리 만들기·바꾸기·순서·삭제, 글 한꺼번에 옮기기 | `FR-CAT-01 카테고리를 만드는 일은 비회원 401, 회원은 403` | `categories.test.ts`의 FR-CAT-02~06 전부(관리자 에이전트로 실행) |
| 회원 목록, 역할 변경, 계정 상태 변경 | `admin.test.ts > FR-PERM-01 §4 표의 … 행: 비회원 401` · `… 회원(자기·남의 계정) 403` | `FR-PERM-06 §4 표의 같은 행 관리자 O 두 칸: 남의 계정과 자기 계정을 모두 바꾼다` |
| (단서) 비활성 계정은 비회원과 같이 취급 | `FR-AUTH-02 비활성 계정은 로그인할 수 없고 그 사실을 알린다(403)` · `FR-ADM-03 비활성화하면 그 회원의 기존 쿠키로 /me 401…` | — |
| (단서) 강등된 전 관리자의 자기 글 | `FR-PERM-05 강등된 전 관리자는 공지 카테고리의 자기 글이 수정 false이고 수정하면 403, 다른 카테고리로 옮기면 O` | 같은 테스트의 다른 카테고리로 옮기기 200 |
| 첨부 파일 추가·삭제 | `attachments.test.ts > FR-PERM-01 첨부 추가·삭제: 비회원 401 / 회원 자기 글 201·204 / 회원 남의 글 403 / 관리자 자기 글 201·204 / 관리자 남의 글 403`(한 테스트가 표의 다섯 칸을 순서대로 본다) · `FR-PERM-05 강등된 전 관리자는 관리자 쓰기 카테고리의 자기 글에 첨부를 올릴 수 없다(403)` — §4 단서 "첨부 파일 추가·삭제는 글 수정과 같은 규칙" | 같은 테스트의 회원·관리자(자기 글) 201·204, 스모크 10)(비회원 401 → 소유자 201 → 삭제 204) |
| 첨부 파일 내려받기 | — (모두 O) | `attachments.test.ts > FR-PERM-01 첨부 내려받기: 비회원·회원(자기/남의 글)·관리자(자기/남의 글) 다섯 칸 모두 200`, 화면 `attachments.spec.ts > FR-ATT-05 비회원이 상세의 파일 이름 링크를 누르면 이름과 내용이 그대로 내려받는다`, 스모크 10)(쿠키를 보내지 않는 내려받기 200) |

## 3. 비기능 요구사항 (NFR) — 요구사항 §5

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| NFR-SEC-01 | `server/src/lib/password.ts`(scrypt N=16384/r=8/p=1, 16바이트 salt, `scrypt$…` 형식), `routes/auth.ts`·`db/seed.ts` | 서버 `auth.test.ts > NFR-SEC-01 DB의 password_hash에 비밀번호 원문이 없다`, `db.test.ts > FR-ADM-05 … 시드는 ADMIN_*를 가입 규칙으로 검사하고 비밀번호 값은 출력하지 않는다`(해시에 원문 없음 포함) | 충족 |
| NFR-SEC-02 | `lib/session.ts`(쿠키는 `HttpOnly`·`SameSite=Lax`·운영에서 `Secure`, 값은 sha256 해시로 저장), `repositories/sessions.ts` | 서버 `auth.test.ts > NFR-SEC-02 sid 쿠키는 HttpOnly이고 DB에 저장된 세션 id가 쿠키 값과 다르다`(해시를 쿠키로 보내도 401), 스모크 3)(쿠키 파일의 `#HttpOnly_`), 화면(운영 모드 쿠키)은 사람 `운영 모드에서 변경 요청과 세션 쿠키` 행 — I-3.1 실측 `secure=true httpOnly=true sameSite=Lax` | 충족 |
| NFR-SEC-03 | `server/src/middleware/origin.ts`(`requireOrigin` — 변경 메서드의 `Origin`을 `config.appOrigin`과 비교), `config.ts`(`APP_ORIGIN` 규칙) | 서버 `auth.test.ts > NFR-SEC-03 변경 요청은 Origin이 없거나 다르면 403 FORBIDDEN, 같으면 통과한다`, `static.test.ts > NFR-SEC-03 운영 모드에서 /api 밖의 변경 요청은 화면으로 돌리지 않는다`, 스모크 2)(같음/없음/다름 3종), 첨부 — 서버 `attachments.test.ts > NFR-SEC-03 Origin 없는 올리기는 403이고 같은 요청에 Origin이 있으면 201` · 스모크 10)(첨부 올리기에도 `Origin`을 붙인다), 사람 `운영 모드에서 변경 요청과 세션 쿠키` 행 | 충족 |
| NFR-SEC-04 | `components/MarkdownViewer.vue`·`MarkdownEditor.vue`의 `customHTMLSanitizer: DOMPurify.sanitize`, `HighlightText.vue`(텍스트 노드), `client/src`에 `v-html` 없음 | 화면 `edit.spec.ts > NFR-SEC-04 편집기에서 본문에 넣은 <script>는 실행되지 않는다` · `NFR-SEC-04 상세에서 본문의 HTML 실행 코드(script·onerror·javascript:)는 작동하지 않는다`(`window` 표지 값과 DOM으로 판정), 첨부 — 화면 `attachments.spec.ts > NFR-SEC-04 첨부 파일 이름의 HTML 코드는 상세·수정 화면에서 글자로만 보이고 실행되지 않는다`, 검사 `grep -rn "v-html" client/src` 결과 없음(I-2.3 완료 조건) | 충족 |
| NFR-SEC-05 | 저장소 쿼리는 전부 `repositories/*.ts`에서 `$1…$n` 매개변수로 값 넣기(SQL에 잇는 조각은 `CATEGORY_COLUMNS`처럼 코드가 정한 이름뿐). `lib/search.ts`는 검색어를 `values` 배열에 넣고 `likePattern`이 LIKE 와일드카드(`%`·`_`)와 `\`를 이스케이프, 정규식은 쓰지 않는다. `repositories/users.ts`의 회원 검색도 같은 `likePattern`을 쓴다 | 서버 `admin.test.ts > NFR-SEC-05 검색어에 든 %·_는 전체를 찾는 문자가 아니라 그 문자 자체다`, `search.test.ts`의 두 줄 —「`"`, `*`, `(`, `\`가 든 검색어도 오류 없이 그 문자대로 찾는다」·「`%`, `_`는 LIKE 뜻으로 쓰이지 않아 전체를 찾지 않는다」, `categories.test.ts > FR-CAT-02 이름 1자·31자와 없는 쓰기 권한은 400 VALIDATION_ERROR(details에 항목)`(값이 문장이 아니라 데이터로만 간다) | 충족 |
| NFR-SEC-06 | zod 검사를 모든 라우트에(`routes/*.ts`), 400 `VALIDATION_ERROR` + `details[].path`(app.ts 에러 처리), `client/src/api/client.ts`(`ApiError`로 바꾸고 각 칸 아래에 표시) | 서버 `health.test.ts > NFR-SEC-06 잘못된 JSON 본문은 400 VALIDATION_ERROR 응답 형식을 주고 스택을 넣지 않는다`, `search.test.ts > GET /api/posts 쿼리 검증 > 범위를 벗어난 파라미터는 400 VALIDATION_ERROR와 details.path로 답한다`, `admin.test.ts > FR-ADM-01 회원 목록 쿼리 검증(NFR-SEC-06) …`(그 외 인증·카테고리·글 테스트의 400 확인), 화면 `auth.spec.ts > FR-AUTH-01·NFR-SEC-06 가입 규칙 오류는 각 칸 아래에 보인다`, 스모크 3)·6) | 충족 |
| NFR-SEC-07 | `MarkdownEditor.vue`·`MarkdownViewer.vue`의 `usageStatistics: false`(Toast UI 통계), 외부 서비스 없음(README 1·8절 — 필요한 확장은 `npm run migrate`가 DB에서 만든다) | 검사 `grep -rn "usageStatistics: false" client/src` → **두 곳**(I-2.3 완료 조건), 화면 `외부로 나가는 요청` 행(I-3.2): 운영 모드에서 목록→상세→로그인→작성 화면을 Chromium으로 둘러본 요청 96개 **전부 `localhost`**, 나간 대상 0개(관측 스크립트는 커밋하지 않았다) | 충족 |
| NFR-PERF-01 | `001_init.sql`의 trigram 인덱스 2개(`pg_trgm`)+ `title/body_text` 인덱스, `lib/search.ts`의 관련도 식 | 서버 `search.test.ts > NFR-PERF-01 글 1만 건에서 목록과 검색 응답이 300ms 안에 온다`(`generate_series`로 10,000건 INSERT 후 5종 검색을 데운 뒤 재측정). I-5.3 실행 값(글 10,030건): 목록 1.8ms / 모두에 들어 있는 단어 5.5ms / 한 글에만 들어 있는 단어 8.3ms / 관련도 순 18.1ms / 제목만 3.5ms — 상한 300ms. 첨부는 검색 대상이 아니므로 값이 같다 | 충족 |
| NFR-UX-01 | 모든 문구 한국어(`routes/*.ts`의 메시지, `client/src`의 화면 문구), `plugins/vuetify.ts` 로케일 `ko`, `client/src/utils/date.ts`(`Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul' })`) | 화면 `auth.spec.ts > NFR-UX-01 전역 알림은 하나이고 [닫기]로 사라진다` + 날짜·문구를 같이 확인하는 테스트들(`detail.spec.ts > FR-POST-02 …`, `admin.spec.ts > FR-ADM-01 …`의 가입일), 스모크 8)(응답 값), 사람 `앱 문구가 자연스러운지` · `발췌 모양` · `편집기 한국어` 행 | 충족 |
| NFR-UX-02 | 뷰포트 360×740 프로젝트(`playwright.config.ts`의 `@narrow`), `layouts/DefaultLayout.vue`(서랍 접힘), 화면별 반응형 배치 | 화면 `@narrow` 7건: `auth.spec.ts > 작은 화면 @narrow — 앱바 메뉴 버튼으로 카테고리 영역을 연다` · `로그인·회원가입 화면이 가로로 넘치지 않는다`, `list.spec.ts`·`detail.spec.ts`·`edit.spec.ts`·`admin.spec.ts`의 `작은 화면 @narrow — … 가로로 넘치지 않는다`(각 화면의 `scrollWidth` 판정), 첨부 — `attachments.spec.ts > 작은 화면 @narrow — 긴 파일 이름이 있는 상세·수정 화면이 가로로 넘치지 않는다` | 충족 |
| NFR-QA-01 | 테스트 이름에 요구사항 ID(`server/test`, `client/src`, `e2e`), 이 문서의 표, `scripts/smoke.sh` | 그 자체가 확인 대상: I-6.1 실행 기준 **서버 172건 · 클 16건 · 화면 88건**(총 276건)에 스모크 82개 확인. 1차 기준(I-3.2)은 서버 132 · 클 6 · 화면 72에 스모크 52개였고, 3차(I-5.3)에 첨부 서버 24건·클 10건·화면 15건·스모크 30개가, 4차(I-6.1)에 가입 금지 이름 서버 7건(시드 예외 1건 포함)·화면 1건이 더해졌다. 스모크는 이번에도 같은 82개다. 이 문서의 ID 65개 중 자동 테스트 이름이 없는 것은 C-01·C-02·C-03·C-05(라이브러리·환경 제약이라 확인 명령과 `docs/decisions.md`로 대체)뿐이다 | 충족 |
| NFR-OPS-01 | `README.md`(요구 환경·설치·`.env`·첫 관리자·개발/운영 실행·테스트), `server/src/app.ts`의 `registerStatic`, `server/src/index.ts`, `scripts/smoke.sh` | 서버 `health.test.ts > NFR-OPS-01 GET /api/health는 200과 {"ok":true}를 준다`(외 10건 — `static.test.ts`의 화면·자산·SPA 폴백·빌드 산출물 검사·`APP_ORIGIN` 규칙), 스모크 0)~11)(운영 모드에서 실제 흐름 — 10)은 첨부 파일), README 2~7절 | 충족 |

## 4. 제약 사항 (C) — 요구사항 §6

| ID | 구현 위치 | 테스트 이름 또는 수동 점검 항목 | 충족 |
|---|---|---|---|
| C-01 | `server/src`(TypeScript strict), Express 5.3.0(`server/package.json`), `.nvmrc` = 22 | 이 ID를 이름에 넣은 테스트는 없고 서버 테스트 172건이 전부 그 위에서 돈다. 확인 명령 `node -v` → `v22…`, `npm ls express` → `express 5.3.0`(README 1절 표), `npm run typecheck`가 strict 검사 | 충족 |
| C-02 | `client/src`(Vue 3.5.x SFC + Vuetify 3 + Pinia + Vue Router) | 화면 88건이 그 클라이언트를 Chromium으로 조작한다. 확인 명령 `npm ls vue` → `vue 3.5.47` | 충족 |
| C-03 | 외부 클라우드 서비스 없음(README 1·8절 — 이 PC의 PostgreSQL과 4000·5173 포트만 쓴다). 시드·마이그레이션·`pg_trgm` 확장도 전부 로컬에서 | 서버 172건은 외부로 나가는 요청 없이 통과(`createApp`에 풀만 넣는다), e2e는 `playwright.config.ts`가 띄우는 로트 개발 서버 두 개만 붙는다. 스모크·NFR-SEC-07 관측(96개 요청)도 `localhost`만 접근 | 충족 |
| C-04 | `server/src/db/migrations/001_init.sql`·`002_attachments.sql`(02-data-model §3·§3.1 DDL), `db/migrate.ts`, `pg` 8.23.1 | 서버 `db.test.ts > C-04 마이그레이션을 같은 스키마에 두 번 적용해도 오류가 없고 기록은 파일마다 한 행이다`(기대 목록을 `readMigrations()`로 센다) · `C-04 마이그레이션이 pg_trgm 확장과 trigram 인덱스를 만든다` · `C-04 같은 상위 안에서 카테고리 이름이 겹치면 unique 위반이고, 다른 상위는 허용된다` | 충족 |
| C-05 | `docs/decisions.md`(작업별 결정: `cookie-parser`, Toast UI Editor 3.2.3 + DOMPurify 3.5.1, `remove-markdown`, `pg` 직접 사용, Playwright 1.63.0 고정) | 각 라이브러리를 쓴 기능의 테스트로 대체 확인됨(예: 편집기 — `edit.spec.ts > FR-POST-04 …`, 강조 — `highlight.test.ts`). 선택 이유는 `docs/decisions.md`의 각 작업 절 | 충족 |

## 5. 남은 구석 (모두 자동 확인이 아니라 눈에 남는 것)

`docs/manual-test.md` 83행 중 **`확인` 칸이 비어 있는 행은 7개**(처음부터 끝까지 사람이 봐야 하는 행)이고, **자동과 사람이 섞인 행이 5개**(확인 칸에 `… 사람이 본다`가 적힌 행) 더 있다. 합계 12개가 코드로 판정하지 못하는 전부다(첨부 두 행은 I-5.3에서 더했다).

| manual-test 행 | 요구사항 | 왜 전부 자동이 아닌가 |
|---|---|---|
| `앱 문구가 자연스러운지` | NFR-UX-01 | 어색함의 기준을 코드로 못 만듦 |
| `전역 알림 저절로 사라짐` | NFR-UX-01 | 4초 뒤 사라짐은 타이밍이라 e2e에서 흔들림(자동은 [닫기]로 사라지는 것까지 확인) |
| `발췌 모양` | FR-SRCH-06, NFR-UX-01 | 바탕색·두 줄 잘림 |
| `편집기 한국어` | NFR-UX-01 | 툴팁 한국어(라이브러리 i18n이 한국어 주석을 갖고, `edit.spec.ts > FR-POST-04 …`가 편집기가 열리는 것까지 확인) |
| `관리 화면 모양` | FR-CAT-01, NFR-UX-01 | 여백·버튼 배치 |
| `본문 서식`(섞임) | FR-POST-02 | 표·코드 블록의 여백. 기호가 서식으로 적용되는 것은 자동(`edit.spec.ts > FR-POST-04 …`) |
| `작은 화면`(목록·상세) / `작은 화면`(관리) / `편집 화면 모양`(섞임) | NFR-UX-02 | 가로 넘침은 자동(`@narrow` 7건), 접히는 모양·표 안 스크롤이 손에 익는지는 사람 |
| `운영 모드 화면이 개발 화면과 같은 모양`(섞임) | NFR-OPS-01, NFR-UX-01 | 같은 화면인지하는 것은 I-3.1 실측으로 확인, 모양 자체는 사람 |
| `외부로 나가는 요청`(I-3.2 추가) | NFR-SEC-07 | 네트워크 관측. `usageStatistics: false`는 검사로, 화면에서 나가는 요청은 브라우저로 본다 |
| `첨부 파일 섹션 모양`(I-5.3 추가) | FR-ATT-05, NFR-UX-01 | 행이 있다는 것과 이름·크기는 자동(`attachments.spec.ts > FR-ATT-01 …`), 이름 링크와 크기가 놓이는 자리·여백은 눈 |
| `첨부 칸 모양과 안내 문구`(I-5.3 추가) | FR-ATT-03, FR-ATT-04, NFR-UX-01 | 안내문에 한도 값과 허용 형식이 담기는 것은 자동(같은 spec의 한도·`accept` 행), [파일 선택]과 대기 행의 배치·문구의 자연스러움은 눈 |
