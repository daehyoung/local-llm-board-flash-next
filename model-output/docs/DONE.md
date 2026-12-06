# 완료 보고 — 4차: 회원가입 금지 이름 (I-6.1, 요구사항 1.2)

- 작성일 2026-12-06 · WBS `docs/WBS-impl.md`의 I-6.1 한 행 · 기준 문서 `docs/requirements.md` **1.2**
- 앞 보고: **1차는 `docs/DONE-round1.md`**(I-1.1~I-3.2 서버·화면·통합 15개 작업), **2차는 `docs/DONE-round2.md`**(I-4.1 동시 요청 결함 정정), **3차는 `docs/DONE-round3.md`**(I-5.1~I-5.3 글 첨부 파일). 세 보고서의 내용과 남은 문제는 그대로 유효하다. 이 파일은 요구사항 1.2(§3.1 FR-AUTH-06)로 추가된 것만 적는다.
- 설계 근거: `docs/requirements.md` §3.1 FR-AUTH-06, `docs/impl-spec/`의 00-overview §3·§6, 03-api §3, 05-plan §2 I-6과 §3의 2026-10-26 행.

## 1. 이번에 한 일

| 요구사항 | 서버 | 화면 | 문서 |
|---|---|---|---|
| FR-AUTH-06 비교 규칙 | `server/src/lib/reservedNames.ts` **신규** — `normalizeName(value)` = NFKC → 소문자 → 글자·숫자가 아닌 것(공백·기호) 제거 → 끝의 숫자 제거. `isReservedName(값, 목록)`, `emailIdPart(이메일)`(마지막 `@` 앞부분), `DEFAULT_RESERVED_ACCOUNT_NAMES` 8개, `parseReservedAccountNames(환경 변수 값)` | — (규칙은 서버에만 있다) | 03-api §3의 규칙을 그대로 옮겼다 |
| 표시 이름 검사 | `routes/auth.ts`의 `reservedNameDetails` → `details.path = displayName`, 문구 `사용할 수 없는 표시 이름입니다.` | `SignupView`는 서버 `details`를 그 칸 아래에 그대로 표시한다(`client/src`는 고치지 않았다) | `docs/coverage.md` §1.1에 FR-AUTH-06 행 |
| 이메일 아이디 검사 | 같은 함수가 이메일도 본다 → `details.path = email`, 문구 `사용할 수 없는 이메일 아이디입니다.`. **순서는 zod 형식(400) → 금지 이름(400) → 이메일 중복(409)** | 이미 가입된 이메일 문구와 같은 자리(칸 아래)에 나타난다 | README 3절 표 |
| 설정 | `config.ts`에 `RESERVED_ACCOUNT_NAMES` → `config.reservedAccountNames: string[]`(**환경 변수에 이름이 없으면** 기본 목록 8개, **빈 문자열이면** 빈 목록), `server/.env.example`에 그 줄 | — | README 3절·9절 |
| 시드 예외(FR-ADM-05의 단서) | 검사를 `signupSchema`가 아니라 **가입 라우트에만** 뒀다. `db/seed.ts`는 `ADMIN_EMAIL=admin@…`, `ADMIN_NAME=관리자`로도 첫 관리자를 만든다 | — | README 4절에 한 줄 |
| 화면 e2e | `playwright.config.ts`의 서버 env에 `RESERVED_ACCOUNT_NAMES`(기본 목록과 같은 값)를 넣어 **`server/.env`와 무관하게** 같은 판정을 보게 했다 | `e2e/auth.spec.ts > FR-AUTH-06 금지 이름이면 그 칸 아래에 이유가 보이고 가입되지 않는다` 신규 — 표시 이름 `admin`과 이메일 아이디 `admin@…`를 각각 보고, 안 걸린 칸에는 문구가 없는 것까지 확인한다 | `docs/decisions.md` I-6.1 |

그 밖: `docs/coverage.md`의 기준을 요구사항 **1.2**(ID **65개** = 기능 48 · 비기능 12 · 제약 5)로 바꾸고 §1.1에 FR-AUTH-06 한 행을 더했다. NFR-QA-01·C-01·C-02·C-03의 실행 값을 이번 값(서버 172 · 클 16 · 화면 88 · 스모크 82)으로 고쳤다. README는 3절 표 한 행, 4절 한 줄(시드 예외), 9절 한 행(`사용할 수 없는 표시 이름입니다.`가 떴을 때). `scripts/smoke.sh`와 `docs/manual-test.md`는 고치지 않았다(아래 §4-4).

## 2. 테스트 결과 (2026-12-06 이 세션에서 실제로 실행)

| 명령 | 결과 |
|---|---|
| `npm run typecheck` | 통과 — 서버 `tsc --noEmit`, 클라이언트 `vue-tsc --noEmit`, e2e `tsc -p tsconfig.e2e.json --noEmit` |
| `npm test` | 통과 — 서버 **172 / 172**(`auth` **26**(20→26) · `search` 32 · `posts` 29 · `admin` 20 · `attachments` 24 · `categories` 15 · `db` **9**(8→9) · `static` 12 · `health` 5), 클라이언트 **16 / 16**(`files` 10 · `highlight` 6) |
| `npm run build` | 통과 — `client/dist` 생성(500KB 넘는 청크 경고는 3차와 같은 그대로) |
| `npm run test:e2e` | 통과 — **88 / 88**(desktop 81 + `@narrow` 7, 1.3분 — `auth` **23**(22→23) + admin 12·attachments 15·detail 7·edit 14·list 17). 끝나고 `ss -ltn`에 4000·5173 리스너 없음 |
| `bash scripts/smoke.sh` | 통과 — **82개 확인, 종료 코드 0**. `PORT=4104 APP_ORIGIN=http://localhost:4104 npm start`(다른 에이전트와 4000을 비켜간다)로 띄운 운영 모드 서버에서 `BASE_URL=http://localhost:4104`로 실행. **이번에 스모크는 고치지 않았다**(0)~11)의 82개 = 3차와 같음). 금지 이름 검사가 켜진 상태에서 스모크 회원 `스모크회원-<접미>`·`smoke-<접미>@smoke.invalid`는 정규화 후에도 목록 낱말과 달라서 가입 201이 그대로다 |
| 스모크 뒤 정리 | 스모크가 만든 회원과 글(44·45)와 그 첨부를 개발 DB에서 삭제(원상 **회원 3 · 글 3 · 첨부 0 · 세션 0**, 카테고리 10개 그대로). 4104 서버와 e2e가 띄운 4000·5173는 모두 끈다(`ss -ltn`에 리스너 없음 확인) |

새 확인 장치: 서버 `auth.test.ts > FR-AUTH-06 가입 금지 이름` 6건(규칙 단위 1 · 표시 이름 400 · 이메일 아이디 400과 중복보다 먼저 · 둘 다 걸리면 두 항목 · 허용 201 · 설정 3종) · 서버 `db.test.ts > FR-AUTH-06 FR-ADM-05 시드는 금지 이름으로도 첫 관리자를 만든다` 1건 · 화면 `auth.spec.ts > FR-AUTH-06 …` 1건. 요구사항 ID 65개의 대응은 `docs/coverage.md`.

## 3. 변형 확인 (I-6.1에서 새로 한 것)

코드를 한 군데만 고쳐 관련 테스트를 다시 돌리고 되돌렸다(한 번용 지시문은 `/tmp`에 두었고 커밋하지 않는다).

| 변형 | 결과 |
|---|---|
| M1 `normalizeName`에서 `normalize('NFKC')` 빼기 | **실패 2건** — `FR-AUTH-06 비교 모양…`, `FR-AUTH-06 표시 이름과 이메일 아이디가 둘 다 걸리면…`(ＡＤＭＩＮＩＳＴＲＡＴＯＲ가 안 걸림) |
| M2 `normalizeName`에서 공백·기호 제거 빼기 | **실패 2건** — `비교 모양…`(ad-min·관리자 2), `FR-AUTH-06 설정…`(` 관리자` 항목이 안 걸림) |
| M3 `normalizeName`에서 끝 숫자 제거 빼기 | **실패 2건** — `비교 모양…`(admin01), `FR-AUTH-06 설정…`(`FOO 1`이 안 걸림) |
| M4 가입 라우트가 금지 이름 검사 자체를 하지 않는다 | **실패 4건** — 표시 이름 400 · 이메일 아이디 400 · 둘 다 걸리면 · `설정…`(201이 나와야 할 자리가 갈린다) |
| M5 이메일 아이디는 보지 않고 표시 이름만 본다 | **실패 3건** — 이메일 아이디 400 · 둘 다 걸리면 · `설정…` |
| M6 이메일은 아이디가 아니라 주소 전체를 비교한다 | **실패 3건** — 같은 세 행(`admin@…`이 `adminx…`가 되어 안 걸린다) |
| M7 환경 변수 **빈 문자열**을 없는 값처럼 기본 목록으로 되돌린다 | **실패 1건** — `FR-AUTH-06 설정…`(빈 목록 기대, admin 201 기대) |
| M8 시드에도 금지 이름 검사를 적용한다 | **실패 1건** — `db.test.ts > FR-AUTH-06 FR-ADM-05 시드는 금지 이름(admin@…, 관리자)으로도 첫 관리자를 만든다` |
| M9 가입 라우트 검사를 없애고 **화면 e2e**만 돌려서 | **실패 1건** — `auth.spec.ts > FR-AUTH-06 금지 이름이면 그 칸 아래에 이유가 보이고 가입되지 않는다` |
| 원복 | 아홉 건을 모두 되돌린 뒤 서버 172건·화면 88건·스모크 82개 통과(§2) |

서버 코드를 건드리지 않고 화면 검사만 하는 변형(화면이 서버 `details`를 무시하게 하기)은 넣지 않았다 — 화면은 FR-AUTH-06 규칙을 다시 두지 않고 `details`를 그릴 뿐이다(`client/src`를 고치지 않았다).

## 4. 남은 문제

1. **1차(`DONE-round1.md` §4)의 7개, 2차(`DONE-round2.md` §4)의 4개, 3차(`DONE-round3.md` §4)의 6개는 그대로 유효하다.** 사람이 봐야 하는 항목은 이번에도 바뀌지 않았다(`docs/manual-test.md` 83행 중 확인 칸이 빈 행 7 + 섞인 행 5 = 12행).
2. **비교는 요구사항이 적은 규칙(대소문자·공백·기호·끝 숫자)만 본다.** `аdmin`(키릴 `а`)이나 `adm1n`(중간 숫자)처럼 그 규칙으로 같아지지 않는 이름은 통과한다. homoglyph·leet 매핑을 더하면 `admin`을 우회하기는 쉽지만, 요구사항이 정한 비교 범위를 넘어서는 임의 규칙이라 넣지 않았다(`lib/reservedNames.ts`의 `normalizeName` 하나만 고치면 되는 자리다).
3. **금지는 회원가입에만 있다.** 표시 이름은 가입 때 고정되고(화면·API에 표시 이름 수정 기능 없음) 관리자 사용자 관리(03-api §7)는 역할·상태만 바꾸므로, 금지 이름을 가진 회원이 뒤 생길 경로는 시드뿐이다. 표시 이름 수정 기능이 생기면 그 라우트에도 같은 검사가 필요하다.
4. **스모크에는 금지 이름 단계를 넣지 않았다.** 82개 확인은 3차와 같고, 스모크의 자기 회원(`스모크회원-…`)은 기본 목록과 정규화 후에도 다르다. 거부 경로는 서버 테스트 6건과 화면 e2e 1건이 판정하고, 스모크의 가입 201·400 단계는 이미 NFR-SEC-06(`details.path`)을 확인한다.
5. **화면은 금지 목록을 미리 알지 못한다.** 가입 요청이 한 번 400으로 돌아온 뒤에야 칸 아래에 이유가 뜬다(정책 API가 없고 04-screens §4의 가입 화면에는 미리 검사 항목이 없다). 목록을 노출하는 이득이 작다고 봤다.
6. `RESERVED_ACCOUNT_NAMES`는 **재시작해야** 반영된다(3차 §4-2의 `ATTACHMENT_MAX_*`와 같은 성질). 시드는 이 검사를 하지 않으므로 `npm run seed`는 목록과 무관하게 항상 같은 동작이다(FR-AUTH-06의 단서).
7. 화면 e2e는 설정 목록을 `playwright.config.ts`에 **직접** 적었다. 기본 목록을 바꾸면 그 값도 같이 고쳐야 한다(기본 목록 자체는 `auth.test.ts > FR-AUTH-06 설정…`이 고정한다).
8. e2e(4000·5173·`board_e2e`)와 스모크(운영 모드 서버)의 **포트·DB 독점** 문제는 3차 그대로다. 스모크는 이번에도 겹치지 않는 4104로 돌렸다.

## 5. 다시 확인하는 명령

```sh
npm run typecheck && npm test          # 서버 172 · 클라이언트 16
npm run build                          # 운영 모드 화면
npm run test:e2e                       # 88개 (board_e2e·4000·5173를 독점한다)
PORT=4104 APP_ORIGIN=http://localhost:4104 npm start   # 다른 터미널
BASE_URL=http://localhost:4104 bash scripts/smoke.sh   # 82개 확인 (0)~11))
```

FR-AUTH-06만 다시 보고 싶으면:

```sh
npm run test -w server -- test/auth.test.ts -t FR-AUTH-06        # 6건
npm run test -w server -- test/db.test.ts -t FR-AUTH-06          # 시드 예외 1건
npx playwright test e2e/auth.spec.ts -g FR-AUTH-06               # 화면 1건
```
