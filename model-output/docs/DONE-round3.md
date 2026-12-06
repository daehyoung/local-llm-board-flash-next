# 완료 보고 — 3차: 글 첨부 파일 (I-5.1 · I-5.2 · I-5.3, 요구사항 1.1)

- 작성일 2026-12-06 · WBS `docs/WBS-impl.md`의 I-5.1~I-5.3 행 · 기준 문서 `docs/requirements.md` **1.1**
- 앞 보고: **1차는 `docs/DONE-round1.md`**(I-1.1~I-3.2 서버·화면·통합 15개 작업), **2차는 `docs/DONE-round2.md`**(I-4.1 동시 요청 결함 정정). 두 보고서의 내용과 남은 문제는 그대로 유효하다. 이 파일은 요구사항 1.1(§3.7 FR-ATT-01~07, §4 두 행)로 추가된 것만 적는다.
- 설계 근거: `docs/impl-spec/`의 02-data-model §3.1·§4·§5, 03-api §1·§2·§9, 04-screens §1·§4·§5, 01-permissions §3, 05-plan §2 I-5와 §3의 2026-10-26 행.

## 1. 이번에 한 일

| 요구사항 | 서버(I-5.1) | 화면(I-5.2) | 통합·점검(I-5.3) |
|---|---|---|---|
| FR-ATT-01 첨부 | `002_attachments.sql`(`attachments.data bytea`, `post_id` `ON DELETE CASCADE`), `routes/attachments.ts`의 올리기(`express.raw` 본문 → `withTx`에서 **글 행 잠금 → 권한 → 개수 → 저장**), 글의 `updated_at`를 바꾸지 않는다 | 작성 화면의 대기 목록([빼기]) → [저장] 때 함께 올리기, 수정 화면은 바로 올리기 | 상세 응답 `attachments` 개수·글 수정일 불변을 스모크 10)이 실측으로 확인 |
| FR-ATT-02 첨부 삭제 | DELETE는 첨부 id가 **그 글의 것이 아니면 404** | [삭제] → `window.confirm` → 행 제거 | 삭제 204 → 상세 0개 → 같은 id 내려받기 404 |
| FR-ATT-03 크기·개수 | `ATTACHMENT_MAX_BYTES`·`ATTACHMENT_MAX_COUNT`(기본 10485760·5, 빈 값은 없는 값), `express.raw`의 `limit` → `file` 항목 400, 0바이트 400, **잠금 뒤** 개수 세기 → 409 | `utils/files.ts`의 `checkFile`·`checkCount`(서버와 같은 기준·문구), `GET /api/attachments/policy`로 안내 문구 | README 3절에 두 환경 변수, 스모크 10)이 정책 값·0바이트 400 확인 |
| FR-ATT-04 허용 형식 | `lib/attachments.ts`(`ATTACHMENT_EXTENSIONS` 19개 = 요구사항 목록, `checkFilename` — 1~255자, `/`·`\`·제어문자·`.`만 있는 이름 거부) | `extensionOf`·`acceptAttribute`(숨긴 선택 칸의 `accept`) | 스모크 10)의 `도구.exe` 400 + `details.path=filename` |
| FR-ATT-05 내려받기 | `res.attachment(filename)` → `Content-Disposition: … filename*=UTF-8''<한글 이름>` | 상세의 `첨부 파일 (N)` 섹션(이름 링크 + `formatSize`), `attachmentUrl` | 스모크 10)가 **쿠키 없이** 내려받아 `filename*`를 디코딩해 이름 비교 + `cmp`로 바이트 동일 |
| FR-ATT-06 내려받기만 | 세 헤더를 항상 덮어쓴다(`attachment` + `application/octet-stream` + `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`) | 첨부는 링크로만 주고 `<img>`로 그리지 않는다. `MarkdownEditor`는 capture `drop`·`paste`로 파일을 본문에 넣지 않는다(이미지는 FR-POST-09 문구) | 스모크 10)가 본문 형식·`nosniff` 헤더를 확인 |
| FR-ATT-07 삭제된 글의 첨부 | 내려받기가 `findPost`(삭제 제외)로 글을 먼저 보고 404. 첨부 행은 지우지 않는다 | — (글이 사라지면 상세 자체가 404) | 스모크 10)가 첨부를 남긴 채 글을 삭제한 뒤 내려받기 404 확인 |
| FR-PERM-01 §4의 두 행 | 추가·삭제는 글 수정과 같은 규칙(`postPermissions().canEdit`), 내려받기는 글 보기와 같다(누구나) | 상세에 첨부 삭제 단추를 안 그린다 | 스모크 10)의 비회원 401·소유자 201·내려받기 200, `coverage.md` §2에 두 행 추가 |

그 밖: `docs/coverage.md`에 §1.7 첨부 파일 7행과 §2의 권한 규칙표 두 행을 더하고 문서 기준을 요구사항 1.1(ID 64개)과 이번 실행 값으로 고쳤다. README는 도입 문장·환경 변수 표 두 행·7절 스모크 설명·9절 두 행. `docs/manual-test.md`에는 첨부 영역의 모양 행 두 개와 스모크 첨부 단계 한 개. 스모크 단계 번호가 하나 늘었다(마무리 로그아웃 10) → **11)**, 첨부 파일이 **10)**) — 1·2차 보고서에 적힌 10)는 로그아웃을 가리킨다.

## 2. 테스트 결과 (2026-12-06 이 세션에서 실제로 실행)

| 명령 | 결과 |
|---|---|
| `npm run typecheck` | 통과 — 서버 `tsc --noEmit`, 클라이언트 `vue-tsc --noEmit`, e2e `tsc -p tsconfig.e2e.json --noEmit` |
| `npm test` | 통과 — 서버 **165 / 165**(`attachments` 24 · `search` 32 · `posts` 29 · `auth` 20 · `admin` 20 · `categories` 15 · `db` 8 · `static` 12 · `health` 5), 클라이언트 **16 / 16**(`files` 10 · `highlight` 6) |
| `npm run build` | 통과 — `client/dist` 생성(500KB 넘는 청크 경고는 I-2.x부터 같은 그대로) |
| `npm run test:e2e` | 통과 — **87 / 87**(desktop 80 + `@narrow` 7, 1.2분. `attachments` 15 신규 포함). 끝나고 `ss -ltn`에 4000·5173 리스너 없음. **한 번 고쳐서 다시 돈다**: 처음 실행에서 `admin.spec.ts > FR-ADM-01 페이지가 넘어가면 나머지 회원이 보인다`가 실패했고(§3-나), 그 테스트를 고친 뒤 같은 명령으로 **87개 통과**를 확인했다 |
| `bash scripts/smoke.sh` | 통과 — **82개 확인, 종료 코드 0**. `PORT=4103 APP_ORIGIN=http://localhost:4103 npm start`(다른 에이전트와 4000을 비켜간다)로 띄운 운영 모드 서버에서 `BASE_URL=http://localhost:4103`로 실행. 0)~9)는 2차와 같은 52개, 10) 첨부 30개, 11) 마무리 로그아웃 |
| 스모크 뒤 정리 | 스모크가 만든 회원·글·첨부를 개발 DB에서 삭제(원상 **회원 3 · 글 3 · 첨부 0 · 세션 0**, 카테고리 10개 그대로). 4103 서버와 e2e가 띄운 4000·5173는 모두 끈다 |

새 확인 장치: 서버 `attachments.test.ts` 24건(I-5.1) · 클라이언트 `files.test.ts` 10건(I-5.2) · 화면 `attachments.spec.ts` 15건(I-5.2) · 스모크 10) 단계 30개 확인(I-5.3). 요구사항 ID 64개의 대응은 `docs/coverage.md`(§1.7이 첨부 7행).

## 3. 스모크 첨부 단계의 변형 확인 (I-5.3에서 새로 한 것)

첨부 흐름을 **운영 모드 서버에 실제 HTTP로** 뒤흔들어 스모크가 잡는지 확인했다(한 번용 지시문, 커밋하지 않는다. 각 변형은 `server/src/routes/attachments.ts` 한 줄만 고치고 서버를 다시 띄워 `scripts/smoke.sh`를 돌린 뒤 되돌렸다).

| 변형 | 스모크 결과 |
|---|---|
| M1 내려받기에서 `X-Content-Type-Options: nosniff` 제거 | **실패** — `FR-ATT-06: MIME을 밀어넣지 않는다(nosniff)` |
| M2 내려받기에서 `res.attachment(filename)` 제거(Content-Disposition 없음) | **실패** — `내려받는 파일 이름이 올린 이름과 같다(FR-ATT-05의 filename*) — Content-Disposition에 attachment가 없다` |
| M3 내려받기가 글(`findPost`)을 먼저 보지 않는다(FR-ATT-07의 404 제거) | **실패** — `삭제한 글의 첨부는 내려받을 수 없다(FR-ATT-07) (기대한 상태 코드 404)` 받은 값 200 |
| 원복 | 세 건 모두 되돌린 뒤 82개 확인 통과 |

서버 단위 테스트의 변형 확인(M1~M9)은 I-5.1 행, 화면 변형 14종은 I-5.2 행에 각각 적었다.

### 3-나. 조정자 확인에서 나온 화면 테스트 결함(I-5.3에서 고쳤다)

조정자가 `npm run test:e2e`를 실행했을 때 **첨부와 무관한** 화면 테스트가 실패했다(I-5.3 완료 조건은 화면 e2e 전체이므로 여기서 함께 고친다).

| 무엇 | 내용 |
|---|---|
| 실패한 테스트 | `e2e/admin.spec.ts > 사용자 관리 > FR-ADM-01 페이지가 넘어가면 나머지 회원이 보인다` |
| 원인 | 이 테스트는 회원 18명을 만들고 **화면 전체의 회원 수(`회원 N명`)**를 세서 두 번째 쪽의 행 수를 `total - 20`으로 계산했다. 전체를 세는 판정은 ① 다른 화면 테스트가 남긴 회원, ② 같은 기계에서 `board_e2e`를 공유하는 다른 실행(e2e 준비가 매 실행 스키마를 초기화한다 — 00-overview §8)이 끼어드는 순간 갈린다. 회원이 41명 이상이면 세 번째 쪽이 생겨서 두 번째 쪽이 20개뿐이다 |
| 재현 | e2e DB에 회원 40명을 섞고(총 44명) **이전 코드로** 돌리자 실패 — `toHaveCount` 기대 42 / 실제 20행(5.9초). **고친 코드**는 같은 오염 상태에서 통과(726ms) |
| 고친 것 | 이 테스트가 만든 회원 22명에 **걸러진 회원으로만** 쪽을 판정한다 — 회원 22명의 이메일 접두어를 검색어(`q`)로 넣어 `회원 22명` → 첫 쪽 20개 → 두 번째 쪽 2개. 글 쪽 나누기가 이미 쓰는 방법(`list.spec.ts > FR-POST-01 …`가 21개인 접두어로 검색)과 같고, 쪽을 넘어가도 검색 조건이 유지되는 것을 같이 본다. 여기에 초기 목록 요청과 [검색]의 경합을 막았다(`page.goto` 직후 검색 → 걸러지지 않은 목록을 읽음: 22명 기대 / 26명 실측 → 첫 행이 뜬 뒤 검색, `회원 N명` 문자열이 화면에 잡힌 뒤 읽음) |
| 반영 | `docs/decisions.md` I-5.3 세째 행(화면 테스트 판정). 화면 코드·서버 코드는 고치지 않았다(결함은 테스트에만 있었다) |

## 4. 남은 문제

1. **1차(`docs/DONE-round1.md` §4)의 남은 문제 7개와 2차(`docs/DONE-round2.md` §4)의 4개는 그대로 유효하다.** 사람이 봐야 하는 항목은 이번 두 행이 늘어 `docs/manual-test.md` 83행 중 **7행(확인 칸이 빈 행) + 5행(자동과 사람이 섞인 행) = 12행**이 됐다.
2. **첨부 한도는 서버 설정 하나이며 화면은 그 값을 읽는다.** `ATTACHMENT_MAX_*`를 운영 중에 바꾸려면 서버를 다시 띄워야 하고(재시작 필요), 이미 올라간 파일을 대상으로 값을 낮추면 그 파일은 내려받기만 되고 새 첨부는 거부된다. 콘텐츠(바이러스·MIME) 검사는 없다 — 요구사항 FR-ATT-04가 정한 것은 이름·확장자·크기까지다.
3. **첨부 바이트가 DB에 있다.** 글 1만 건 환경에서 첨부 행을 늘리면 `posts` 조회에는 영향이 없지만(목록·검색은 `attachments`를 읽지 않는다 — 서버 테스트로 고정) `pg_dump`·복구 규모가 커진다. 파일시스템 저장으로 옮기려면 `attachments.data`를 뺀 마이그레이션이 필요하다(05-plan §3의 2026-10-26 행에서 고른 선택의 대가).
4. **스모크는 첨부 한도 넘는 파일을 넣지 않는다**(기본 10MB를 만들 필요 없이 서버 테스트가 한도 경계·0바이트·개수·동시를 판정한다). 그래서 스모크 10)의 크기는 573B다. 스모크가 만드는 회원·글·첨부는 스크립트가 스스로 지우지 않고 끝에 `psql` 명령을 띄워 준다(1차부터 같은 규칙).
5. e2e(4000·5173·`board_e2e`)와 스모크(운영 모드 서버)는 **포트·DB를 독점한다.** 여러 에이전트가 한 저장소에서 작업하는 동안 스모크는 `PORT=4103 APP_ORIGIN=… npm start` + `BASE_URL=… bash scripts/smoke.sh`처럼 겹치지 않는 포트로 돌렸다(2차의 4101과 같은 방법). **e2e는 포트·DB 둘 다 기본값을 쓰므로 두 에이전트가 동시에 `npm run test:e2e`를 돌리면 한쪽이 깨진다** — §3-나의 실패도 이런 겹침에 약한 판정을 했다. 화면 테스트는 자기 데이터로 판정하는 쪽으로 더 바꿔야 한다(이번에 고친 쪽 나누기가 그 첫 번째).
6. 첨부를 다루는 **화면 e2e는 브라우저 강제로 파일을 고르게 하는 경로**(실제 OS 대화상자)를 확인하지 않는다. Playwright의 `setInputFiles`로 같은 `File`을 만들고, 실제 [파일 선택] 단추가 숨긴 선택 칸을 여는 것과 그 칸의 `accept`까지는 확인한다(`attachments.spec.ts > FR-ATT-04 …`).

## 5. 다시 확인하는 명령

```sh
npm run typecheck && npm test          # 서버 165 · 클라이언트 16
npm run build                          # 운영 모드 화면
npm run test:e2e                       # 87개 (board_e2e·4000·5173를 독점한다)
PORT=4103 APP_ORIGIN=http://localhost:4103 npm start   # 다른 터미널
BASE_URL=http://localhost:4103 bash scripts/smoke.sh   # 82개 확인 (0)~11))
```
