# local-llm-board-flash-next

로컬 LLM **Qwen3.8 Flash-Next (UD-IQ3_XXS, 3비트 양자화)** 이 코딩 에이전트로 처음부터 구현한 게시판 웹앱이다.
사람이 코드를 고치지 않았다. 아래 "이 저장소에 대하여" 는 공개할 때 덧붙인 설명이고, 그 아래 `# 게시판` 부터가 모델이 쓴 README 원문이다.

## 화면

| 글 목록 | 글 보기 (마크다운, 첨부) |
|---|---|
| ![글 목록](docs/screenshots/01-post-list.png) | ![글 보기](docs/screenshots/02-post-detail.png) |
| 검색 (강조 표시) | 글 수정 (WYSIWYG 마크다운 편집기) |
| ![검색](docs/screenshots/03-search.png) | ![글 수정](docs/screenshots/05-post-edit.png) |
| 관리자: 카테고리 | 관리자: 회원 |
| ![카테고리 관리](docs/screenshots/08-admin-categories.png) | ![회원 관리](docs/screenshots/09-admin-users.png) |

그 밖의 화면(카테고리 필터, 로그인, 가입, 모바일 폭)은 `docs/screenshots/` 에 있다.
스크린샷의 회원과 글은 화면을 보이려고 지어 넣은 예시 데이터다(회원은 모두 `@example.com`).

## 이 저장소에 대하여

| | |
|---|---|
| 모델 | Qwen3.8 Flash-Next, unsloth UD-IQ3_XXS GGUF + MTP 헤드, llama.cpp `llama-server` (Mac Studio M5 Ultra 96 GB, 컨텍스트 262,144) |
| 에이전트 하네스 | pi 1.4.0 (bash, read, write, edit 도구), Linux VM 안에서 실행 |
| 진행 방식 | 구현 작업 20개(I-1.1 ~ I-6.1)를 하나씩 맡기고, 작업마다 코디네이터가 typecheck, test, 커밋, 진행 기록을 검사해서 병합했다. 실패하면 같은 세션에 고침을 최대 6번 준다 |
| 기간 | 2026-12-05 20:38 ~ 2026-12-06 13:25 (KST), 작업 시간 합 16.8시간 |
| 문서 | 요구사항, 지시서, 구현 기술서는 Claude 가 써서 모델에게 준 입력이다. 유스케이스와 설계 문서는 같은 모델의 2비트 판(IQ2_XS)이 앞서 썼고, 코드와 테스트는 이 판(IQ3_XXS)이 썼다. 파일별로는 아래 "누가 무엇을 썼나" |

사람이 끼어든 것(2번): 모델이 띄운 명령이 끝나지 않아 두 번 멈췄고, 사람이 그 명령을 끊었다(watch 모드로 뜬 테스트, 커밋하지 않은 트랜잭션을 남긴 잠금 실험 스크립트). 두 번째에는 원인과 할 일(정리, 환경 확인, `lock_timeout`)을 적은 글을 도구 출력에 넣었다. 16.8시간 가운데 약 8.2시간이 이 기다린 시간이다. 하네스의 bash 도구에 시간 제한이 없었기 때문이다.

끝난 뒤 깨끗한 DB 에서 다시 평가한 결과:
- 설치, typecheck, 테스트, 빌드, migrate, seed, e2e, smoke 모두 통과. 권한 검사 79개 통과.
- 서버 테스트 172개, e2e 테스트 88개. 요구사항 60개 중 59개가 테스트에 나온다.
- 블랙박스 요청 153개 중 FAIL 12개. 남은 결함은 텍스트 칸의 NUL 바이트, 범위를 넘는 큰 숫자 id, 카테고리 삭제와 글 작성이 겹칠 때의 500, 보안 헤더 없음, 없는 이메일 로그인이 빨리 응답하는 것(가입 여부가 드러남) 등이다.

## 누가 무엇을 썼나

원래 저장소의 커밋 작성자로 가렸다(커밋 이력은 이 저장소에 싣지 않았다).

### Claude 가 써서 모델에게 준 것 (입력)

| 파일 | 언제 | 무엇 |
|---|---|---|
| `docs/requirements.md` | 2026-10-22 설계 시작 때. 구현 도중 12-06 에 두 번 고침(라운드 3, 4 입력) | 요구사항 (FR, NFR) |
| `docs/guide-usecase.md` | 10-22 | 유스케이스 작성 지침 |
| `docs/usecase/UC-MEM-01.md` | 10-22 | 예시 유스케이스 하나. 모델이 양식 제목과 오타를 고쳤다(`docs/decisions.md` 10-22 행) |
| `AGENTS.md`, `docs/work-order.md` | 10-22 처음 씀, 10-25 구현 단계용으로 다시 씀 | 에이전트 규칙과 작업 지시서. 설계 단계에 모델이 일부 고친 적이 있다 |
| `docs/work-order-design.md` | 10-25 | 설계 단계 지시서를 옮겨 둔 것 |
| `docs/impl-spec/00` ~ `05` | 10-25 처음 씀. 구현 도중 12-06 에 다섯 번 고치거나 더함(라운드 입력) | 구현 기술서: 구조, 권한, 데이터 모델, API, 화면, 작업 계획 |
| `docs/WBS-impl.md` 의 일부 | 12-06 라운드 입력 때 | 새 작업 행 몇 줄. 파일 자체와 나머지는 모델이 썼다 |
| 이 README 의 위쪽(첫 줄부터 `---` 까지), `docs/screenshots/` | 2026-12-07 공개할 때 | 설명과 스크린샷. 스크린샷의 회원과 글도 Claude 가 지어 넣은 예시다 |

스킬:
- `docs/guide-usecase.md` 는 Claude 의 스킬 **usecase-analysis**(유스케이스 분석) 를 Claude 가 요약해 문서로 옮긴 것이다. 파일 첫 줄에 그렇게 적혀 있다. 설계 단계 지시서(`docs/work-order-design.md`)가 유스케이스를 이 가이드의 방법과 양식으로 쓰라고 했다.
- 모델은 스킬을 직접 불러 쓰지 않았다. 구현 판의 에이전트(pi)가 돈 VM 에는 스킬이 설치되어 있지 않았고, pi 확장도 끈 채로 돌렸다. 모델이 스킬의 내용을 쓴 것은 위 가이드 문서를 읽은 것뿐이다.
- 그 밖의 입력 문서(요구사항, 지시서, 구현 기술서)에는 스킬 이름이 적혀 있지 않다. Claude 가 그것들을 쓸 때 어떤 스킬을 썼는지는 기록을 찾지 못해 적지 않는다.

"라운드 입력" 은 구현 도중에 요구사항이 바뀌는 상황을 흉내 낸 것이다. 미리 써 둔 변경을 코디네이터가 정해진 작업이 끝난 뒤 저장소에 넣었다.

### 모델이 쓴 것

| 단계 | 모델 | 파일 |
|---|---|---|
| 설계 (2026-10-22 ~ 10-24) | Qwen3.8 Flash-Next UD-IQ2_XS (2비트), Strata 엔진 | `docs/usecase/` (UC-MEM-01 을 뺀 유스케이스 12개와 목록 `README.md`, 협업 문서 `collaboration.md`), `docs/design/` 13개, `docs/WBS.md`, `docs/DESIGN-DONE.md`, `tools/` 검사 스크립트 12개, `docs/decisions.md` 의 10월 행 |
| 구현 (2026-12-05 ~ 12-06) | Qwen3.8 Flash-Next UD-IQ3_XXS (3비트), llama.cpp | `server/`, `client/`, `e2e/` 전부, `scripts/smoke.sh`, `package.json`, `package-lock.json`, `playwright.config.ts`, `tsconfig.e2e.json`, `.nvmrc`, `.gitignore`(설계 단계 판에 더함), `docs/WBS-impl.md`, `docs/decisions.md` 의 12월 행, `docs/coverage.md`, `docs/manual-test.md`, `docs/DONE*.md`(작업 완료 보고), 아래 `# 게시판` 부터의 README |

코디네이터(사람이 아닌 실행 스크립트)가 한 것: 작업이 병합될 때마다 `docs/WBS-impl.md` 의 진척률 줄을 고치고, 라운드가 바뀔 때 `docs/DONE.md` 를 `docs/DONE-round<N>.md` 로 이름만 바꿨다.

공개하면서 바꾼 것: 커밋 이력은 싣지 않고 마지막 상태만 올렸다. `docs/decisions.md` 한 줄의 개인 홈 경로를 `/home/<user>` 로 바꿨다. 이 README 위쪽과 `docs/screenshots/` 를 더했다. 나머지 파일은 모델이 쓴 그대로다.

---

# 게시판

Markdown 글을 WYSIWYG로 쓰고, 2단계 카테고리로 분류하고, 키워드로 검색하고, 글에 파일을 첨부하는 게시판이다.
권한(비회원·회원·관리자)과 글 소유 판정은 서버가 한다. 첨부 파일은 DB에 두고 내려받기로만 준다(이미지도 브라우저에서 열리지 않는다).

- 요구사항: `docs/requirements.md` · 구현 설계: `docs/impl-spec/` · 구현 진행: `docs/WBS-impl.md`
- 화면 확인: `npm run test:e2e`(Playwright)로 판정하는 것을 기본으로 하고, 색·여백처럼 눈으로만 보는 것만 `docs/manual-test.md`에 남긴다.

## 1. 요구 환경

| 무엇 | 값 | 확인 명령 |
|---|---|---|
| Node.js | 22 (`.nvmrc`에 `22`) | `node -v` → `v22…` |
| npm | 10 이상 | `npm -v` |
| PostgreSQL | 17, `pg_trgm` 확장 | `psql -c "select name from pg_available_extensions where name='pg_trgm'"` |
| 화면 확인(e2e) | Chromium | `npm run test:e2e`가 처음일 때 `npx playwright install chromium` |

검색에 필요한 `pg_trgm` 확장은 `npm run migrate`가 `CREATE EXTENSION IF NOT EXISTS pg_trgm`을 실행한다.
DB 계정에 확장 생성 권한이 없으면 DB 관리자가 그 문장을 한 번 실행해 두면 된다.

## 2. 설치

```sh
npm ci                              # 서버·클라이언트 의존성 한 번에 (npm workspaces)
cp server/.env.example server/.env  # 값 채우기는 3절
createdb board                      # PGDATABASE와 같은 DB가 없을 때만 (아래 참고)
npm run migrate                     # 테이블·인덱스·pg_trgm 생성. 두 번 실행해도 같다
```

DB가 이미 있으면 `createdb`는 건너뛴다. `createdb` 명령이 없으면 `psql -d postgres -c 'create database board'`와 같고,
다른 이름으로 쓰는 경우(예: `PGDATABASE=board_dev`)도 같은 순서다.

## 3. `server/.env`

`server/.env`는 커밋하지 않는다(`.gitignore`에 `.env`). 비밀값은 이 파일에만 둔다.

| 이름 | 예시 | 설명 |
|---|---|---|
| `PORT` | `4000` | 서버가 듣는 포트 |
| `PGHOST` `PGPORT` `PGUSER` `PGPASSWORD` `PGDATABASE` | `127.0.0.1` `5432` `postgres` `(비밀)` `board` | `pg`가 환경 변수를 그대로 읽는다. 실행 환경에 이미 있으면 `.env`에서는 비운 채로 둔다 |
| `TEST_PGDATABASE` | `board_test` | `npm test`가 쓰는 DB. 없으면 테스트가 만든다 |
| `E2E_PGDATABASE` | `board_e2e` | `npm run test:e2e`가 쓰는 DB. 없으면 e2e 준비 단계가 만든다 |
| `APP_ORIGIN` | 개발 `http://localhost:5173` / 운영 `http://localhost:4000` | 변경 요청(POST·PUT·PATCH·DELETE)의 `Origin` 검사 기준(NFR-SEC-03). **화면 주소와 같아야** 한다. 비워 두면 6절처럼 NODE_ENV로 고른다 |
| `SESSION_TTL_DAYS` | `7` | 로그인 상태가 유지되는 일수(FR-AUTH-04) |
| `ATTACHMENT_MAX_BYTES` | `10485760` | 첨부 파일 하나의 최대 바이트(FR-ATT-03). 이 줄을 지우거나 비우면 기본 10MB |
| `ATTACHMENT_MAX_COUNT` | `5` | 글 하나의 첨부 개수 한도(FR-ATT-03). 지우거나 비우면 기본 5개. 화면은 `GET /api/attachments/policy`로 같은 값을 받아 안내 문구와 미리 검사에 쓴다 |
| `RESERVED_ACCOUNT_NAMES` | `root,admin,administrator,system,dba,관리자,운영자,시스템` | 회원가입에서 막는 표시 이름·이메일 아이디(FR-AUTH-06). 쉼표로 구분한다. 이 줄을 지우면 위 **기본 목록 8개**, 값을 빈 문자열로 두면 아무도 막지 않는다. 비교는 대소문자·공백·기호와 끝 숫자를 뺀 뒤 하므로 `Admin`·`ad-min`·`admin01`은 같고 `badminton`은 다르다 |
| `ADMIN_EMAIL` `ADMIN_PASSWORD` `ADMIN_NAME` | `admin@example.com` `(8자 이상)` `관리자` | `npm run seed`가 **활성 관리자가 없을 때만** 쓴다(FR-ADM-05) |

값이 없거나 형식이 틀리면 서버는 메시지를 내고 시작을 멈춘다.

## 4. 첫 관리자 만들기

```sh
npm run seed
```

- 활성 관리자가 이미 있으면 이 단계는 건너뛴다(`시드: 활성 관리자가 이미 있어 건너뜀, …`).
- 카테고리가 없으면 기본 카테고리 5개(공지사항·자유게시판·질문답변·하위 두 개)를 만든다(FR-CAT-07).
- 관리자 값은 **회원가입과 같은 규칙**(이메일 형식, 비밀번호 8자 이상, 표시 이름 2~30자)으로 검사한다.
  규칙에 맞지 않으면 `설정 값이 가입 규칙에 맞지 않습니다: ADMIN_PASSWORD - …`처럼 **설정 이름과 이유만** 출력하고 종료 코드 1로 끝난다. 비밀번호 값은 어디에도 출력하지 않는다.
- 다만 **가입 금지 이름(FR-AUTH-06)은 시드에 적용하지 않는다.** `ADMIN_NAME=관리자`, `ADMIN_EMAIL=admin@…`으로도 첫 관리자를 만든다. 금지 목록은 회원가입에만 쓴다(3절).

## 5. 개발 실행

터미널을 두 개 쓴다.

```sh
npm run dev:server   # 서버 4000 (tsx watch)
npm run dev:client   # 클라이언트 5173 → http://localhost:5173
```

클라이언트 개발 서버가 `/api`를 4000으로 프록시하므로 화면에서는 `http://localhost:5173`만 열면 된다.

## 6. 운영 실행

```sh
npm run build && npm start   # http://localhost:4000
```

한 프로세스가 API(`/api/*`)와 화면(`client/dist`)을 같이 서비스한다. 화면 경로를 새로고침해도 화면이 뜬다.

- `client/dist`가 없으면 서버는 `npm run build`를 안내하는 한 줄 메시지로 시작을 멈춘다.
- `server/.env`의 `APP_ORIGIN`을 **화면 주소**로 맞춘다. 개발 값(`http://localhost:5173`)을 그대로 두면 화면에서 하는 로그인·글쓰기가 전부 `다른 사이트에서 보낸 요청은 처리하지 않습니다.`(403)가 된다.
  `.env`에서 값을 비워 두거나 이 줄을 지우면 `npm start`는 `PORT`와 같은 `http://localhost:4000`를 기본으로 쓴다. 다른 호스트로 서비스할 때는 그 주소로 적는다(예: `APP_ORIGIN=https://board.example.com`).
  서버가 시작할 때 띄는 한 줄에 `origin=…`이 보이니 화면 주소와 같은지 확인한다(NFR-SEC-03). `.env`를 고치지 않고 확인할 때는 `APP_ORIGIN=http://localhost:4000 npm start`처럼 환경 변수로 덮을 수 있다.
- 세션 쿠키는 운영 모드에서 `Secure`이므로 **https로 서비스할 때만** 저장된다(`http://localhost`는 예외로 저장된다). 공인 호스트에 붙일 때는 https로 연결해야 로그인이 유지된다.

## 7. 테스트

| 명령 | 무엇을 | 쓰는 DB |
|---|---|---|
| `npm run typecheck` | 서버·클라이언트·e2e 타입 검사 | — |
| `npm test` | 서버 API·저장소·검색·시드, 클라이언트 유틸 (vitest) | `board_test` (없으면 만든다) |
| `npm run test:e2e` | 화면 e2e (Playwright/Chromium, 1280×800과 360×740). 개발 서버 두 개를 직접 띄우고 테스트 끝에 끈다 | `board_e2e` (없으면 만든다) |
| `bash scripts/smoke.sh` | **운영 모드 서버가 떠 있는 동안** curl로 가입 → 로그인 → 글 작성 → 첨부 파일(올리기·내려받기·삭제) → 검색 → 삭제 → 검색에서 사라짐을 확인하고, 그 사이에 권한·`Origin`·입력 검증도 같이 본다 (I-3.2·I-5.3) | 서버가 쓰는 DB (운영 모드는 `board`) |

자동 테스트 세 개는 요구사항 ID를 이름에 넣고(NFR-QA-01), 스모크는 단계 설명에 그 ID를 적는다. `npm run build`는 운영 실행 전에 한 번, 화면이 바뀔 때마다 실행한다.

### 7.1 스모크 스크립트

```sh
npm run build && npm start   # 터미널 하나에서 실행 유지
bash scripts/smoke.sh        # 다른 터미널에서 (PORT를 바꿨으면 BASE_URL=http://localhost:<PORT> …)
```

서버가 떠 있는지부터 확인하고(`GET /api/health`, `/`가 HTML), 화면에서 쓰는 API만 순서대로 부르며 기대와 다르면 그 자리에서 종료 코드 1로 끝난다. 화면 4개는 스크립트가 아니라 `npm run test:e2e`가 판정한다.

10) 단계는 첨부 파일이다(`FR-ATT-01~07`): 정책 값 → 목록 밖 확장자 400 → 0바이트 400 → 비회원 올리기 401 → 소유자 올리기 201 → 상세 `attachments` 1개(글 수정일 불변) → **쿠키 없이** 내려받기 200 + `application/octet-stream`·`nosniff`·`filename*=UTF-8''<한글 이름>` + `cmp`로 원본과 바이트 동일 → 첨부 삭제 204 → 내려받기 404 → 글 삭제 후 내려받기 404. 첨부 한도는 서버의 `ATTACHMENT_MAX_*`를 그대로 쓰므로 한도를 바꾼 서버에서 돌릴 때는 그 값에 맞게 통과한다.

- `BASE_URL`(기본 `http://localhost:4000`)와 `ORIGIN`(기본 `BASE_URL`)으로 주소를 바꾼다. `ORIGIN`은 서버의 `APP_ORIGIN`과 같아야 한다 — 다르면 스크립트가 403이라고 알려 준다.
- 화면 API에 회원 삭제가 없으므로 스모크가 만든 회원(`…@smoke.invalid`)과 그 회원의 글·첨부 행은 개발 DB에 남는다. 스크립트가 끝에 그 회원과 그의 글·첨부를 지우는 `psql` 명령을 띄워 준다(글을 먼저 지우면 `002_attachments.sql`의 `ON DELETE CASCADE`로 첨부가 같이 지워진다).

## 8. 포트와 DB

| 포트 | 용도 |
|---|---|
| 4000 | 서버 (API, 운영 모드에서는 화면까지) |
| 5173 | 클라이언트 개발 서버 |

DB는 `board`(개발·운영), `board_test`(단위 테스트), `board_e2e`(화면 e2e)를 쓴다. 테스트 둘은 개발 DB(`board`)를 건드리지 않는다.

## 9. 잘 있는 문제

| 증상 | 원인 → 할 일 |
|---|---|
| `npm run migrate`가 연결 실패 | DB 자체가 없거나 `PG*` 값이 틀림 → 2절의 `createdb`, 3절의 `.env` 확인 |
| `npm run seed` → `ADMIN_EMAIL과 ADMIN_PASSWORD를 server/.env에 설정하세요` | `.env`에 값 채우기(4절) |
| `npm run seed` → `설정 값이 가입 규칙에 맞지 않습니다: …` | 비밀번호 8자 이상, 표시 이름 2~30자, 이메일 형식으로 고친 뒤 다시 실행 |
| `npm run seed` → `시드 실패: 테이블이 없습니다. npm run migrate를 먼저 실행하세요.` | 순서대로: `npm run migrate` → `npm run seed` |
| `npm start` → `운영 모드 화면을 찾을 수 없습니다: … npm run build를 먼저 실행하세요.` | `npm run build` 실행(의존성이 새로 설치된 것 같으면 `npm ci` 먼저) |
| `npm run test:e2e`가 포트 충돌로 실패 | 4000·5173에 남은 서버가 있는지 확인(`ss -ltn`) → 끈다 |
| `bash scripts/smoke.sh`가 첫 단계에서 실패 | 서버가 안 떠 있음(또는 `BASE_URL`가 다른 포트) → 6절의 `npm run build && npm start`를 다른 터미널에서 실행 유지 |
| 스모크가 중간에 403으로 멈춤 | 스크립트가 보내는 `Origin`과 서버의 `APP_ORIGIN`이 다름(위 7.1절) |
| 화면이 뜨는데 가입·로그인이 `다른 사이트에서 보낸 요청은 처리하지 않습니다.` | `APP_ORIGIN`이 화면 주소와 다름(6절) → `.env`를 고치거나 `APP_ORIGIN=화면주소 npm start` | 15분 안에 5번 실패한 시도 제한(FR-AUTH-05) → 15분 뒤에 다시 |
| 가입할 때 `사용할 수 없는 표시 이름입니다.` · `사용할 수 없는 이메일 아이디입니다.` | FR-AUTH-06 금지 이름 목록에 걸림 → 다른 표시 이름·이메일 아이디로 고쳐서 다시 가입하거나, `server/.env`의 `RESERVED_ACCOUNT_NAMES`를 고치고 서버를 다시 띄운다(3절) |
| 글에 파일을 올리는데 `첨부 파일은 글당 5개까지입니다.` 또는 `파일이 너무 큽니다.` | FR-ATT-03 한도 → `server/.env`의 `ATTACHMENT_MAX_COUNT`·`ATTACHMENT_MAX_BYTES`를 고치고 서버를 다시 띄운다(화면은 `GET /api/attachments/policy`로 새 값을 읽는다) |
| 이미지 첨부 링크를 누르면 브라우저에서 열리지 않고 저장만 된다 | FR-ATT-06 정상 동작이다. 내려받기는 항상 `attachment` + `application/octet-stream` + `nosniff`다(본문에 넣는 기능이 아니다) |
| 새로 고침했는데 로그인이 풀렸다 | 세션 만료(`SESSION_TTL_DAYS`, 기본 7일) 또는 운영 모드를 https/`localhost`가 아닌 곳에서 보는 것(6절) |
