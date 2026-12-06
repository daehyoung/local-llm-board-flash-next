# 완료 보고 — 게시판 구현 끝 (I-3.2)

- 작성일 2026-12-06 · WBS `docs/WBS-impl.md` **15 / 15 완료**
- 이 파일이 있으면 새 세션은 할 일을 찾지 않아도 된다. **남은 작업은 없다.**
- 요구사항 ID 57개의 확인 위치는 `docs/coverage.md`, 화면으로만 보는 항목은 `docs/manual-test.md`, 실행·설치는 `README.md`.

## 1. 한 일

| 영역 | 만든 것 |
|---|---|
| 서버 (I-1.1~I-1.8) | Express 5 + TypeScript 앱(`server/src/app.ts`의 앱 팩토리), `pg` 매개변수 쿼리 저장소, 마이그레이션(`pg_trgm`·trigram 인덱스)과 시드(첫 관리자·기본 카테고리 5개), 세션 쿠키 인증 + 시도 제한, 카테고리/글/검색/관리자 API, 권한 판정 순수 함수(`lib/permissions.ts`), Markdown 기호를 뺀 검색용 본문(`body_text`)과 발췌·강조 규칙(`lib/search.ts`), 운영 모드 정적 파일 + SPA 폴백 |
| 화면 (I-2.1~I-2.5) | Vue 3 + Vuetify 3 + Pinia + Router 클라이언트(`client/src`): 앱뼈대·인증 두 화면·목록/검색/상세·작성/수정(TipTap이 아니라 Toast UI Editor WYSIWYG)·두 관리자 화면. 조건을 URL에 남기는 목록, 서버가 준 `permissions`만 보는 버튼, 이탈 경고(FR-POST-08), 이미지 업로드 차단 문구(FR-POST-09), HTML을 화면에 넣지 않는 강조. 화면 e2e는 Playwright 1.63.0(`e2e/`, `board_e2e`를 매번 준비) |
| 통합 (I-3.1~I-3.2) | 운영 모드 한 프로세스(API + `client/dist`), `README.md`(설치·`.env`·첫 관리자·개발/운영 실행·테스트), `scripts/smoke.sh`(운영 모드에서 curl로 가입→로그인→작성→검색→삭제→사라짐 + 권한/Origin/검증), `docs/coverage.md`(요구사항 ID별 구현 위치·테스트·충족 여부) |

## 2. 테스트 결과 (2026-12-06 이 세션에서 실제로 실행)

| 명령 | 결과 |
|---|---|
| `npm run typecheck` | 통과 — 서버 `tsc --noEmit`, 클라이언트 `vue-tsc --noEmit`, e2e `tsc -p tsconfig.e2e.json --noEmit` |
| `npm test` | 통과 — 서버 **132 / 132**(`static` 12 · `search` 32 · `admin` 20 · `posts` 22 · `categories` 15 · `auth` 18 · `db` 8 · `health` 5), 클라이언트 **6 / 6**(`src/utils/highlight.test.ts`) |
| `npm run test:e2e` | 통과 — **72 / 72**(desktop 66 + `@narrow` 6, 1.0분). 끝나고 4000·5173 리스너 없음 확인 |
| `bash scripts/smoke.sh` | 통과 — **52개 확인**, 종료 코드 0. `PORT=4100 APP_ORIGIN=http://localhost:4100 npm start`로 띄운 운영 모드 서버에서 실행(`BASE_URL=http://localhost:4100 bash scripts/smoke.sh`). 실패 경로도 확인: `ORIGIN`을 틀리게 붙이면 403이라고 알리고 종료 코드 1 |
| `npm run build && npm start` | 통과 — `client/dist` 생성, `/`는 `text/html`, `/api/health`는 `{"ok":true}` |
| 검사 | `grep -rn "v-html" client/src` → 없음(종료 코드 1), `grep -rn "usageStatistics: false" client/src` → 두 곳. NFR-SEC-07 화면 관측(한 번용 Playwright, 커밋 안 함): 목록→상세→로그인→작성 요청 96개 전부 `localhost`, 나간 대상 0개 |
| 데이터 원상 | 이 작업이 만든 스모크 회원·글은 개발 DB(`board`)에서 삭제(회원 3 · 글 3 · 세션 0으로 되돌음). 띄운 서버는 모두 멈춤(4000·5173·4100 리스너 없음) |

## 3. 요구사항 충족

- `docs/requirements.md`의 ID **57개**(FR 40 · NFR 12 · 제약 5)를 `docs/coverage.md`에 전부 연결했다. 표의 `충족` 열은 57줄 전부 `충족`이다.
- 자동 확인 개수: 서버 132 + 클라이언트 6 + 화면 72 = **210건**, 스모크 52개 확인. §4 권한 규칙표 8행과 두 단서는 `coverage.md` §2에서 행별로 테스트에 연결했다.
- 코드로 판정하지 못하는 것은 `docs/manual-test.md`의 사람 항목 **10행**(확인 칸이 빈 것 5행 + 자동과 섞인 것 5행)뿐이다. 색·여백·문장의 자연스러움·표 안 스크롤 감각·네트워크 관측이다.

## 4. 남은 문제

1. **사람 확인 10행**(`docs/manual-test.md`): `앱 문구가 자연스러운지`, `전역 알림 저절로 사라짐`, `발췌 모양`, `편집기 한국어`, `관리 화면 모양`(빈 칸)과 `본문 서식`·`작은 화면` 세 행·`운영 모드 화면이 개발 화면과 같은 모양`(섞인 칸). OK 표기는 사람이 한다.
2. `npm audit` 경고 9건(5 moderate · 2 high · 2 critical). 원인은 기술서가 고정한 `vitest@3`(5는 breaking)·`zod@3`(4는 breaking)와 `vue-tsc` 경로다. 라이브러리 승격은 이 범위 밖이고 결정 근거는 `docs/decisions.md` I-1.1·I-2.1에 있다.
3. **운영 모드의 세션 쿠키는 `Secure`**라서 https로 서비스할 때만 저장된다(`http://localhost`는 예외). 공인 호스트에 붙이면 https가 필요하다(README 6절).
4. `npm run test:e2e`는 `board_e2e` 스키마를 초기화하고 4000·5173을 독점한다. **같은 PC에서 두 에이전트가 나란히 e2e를 돌리면 서로 흔들린다**(I-2.4에서 한 번 관찰). 개발 서버를 직접 띄울 때도 `PORT`를 덮는 편이 안전하다(이 작업은 4100을 썼다).
5. 개발 DB `board`에 **이전 세션 스모크가 만든 카테고리 3개**(`중복검사`, `다른상위`, `검색준비`)와 그 아래 글이 남아 있다. 이 작업이 만든 회원·글은 지웠고, 카테고리는 화면에서 쓰는 API에 삭제 대상이 여러 개라 남겼다. 관리자 화면(`/admin/categories`)에서 비운 뒤 삭제하거나 `psql`로 지우면 된다.
6. 요구사항 §1.2의 범위 밖 기능(이미지·첨부 업로드, 댓글, 좋아요, 비밀번호 재설정 메일, 소셜 로그인, 3단계 카테고리, 통계·감사 로그, 검색어 자동완성·형태소 분석)은 만들지 않았다. FR-POST-09는 그 대신 "이미지 업로드는 지원하지 않습니다"를 보이고, FR-SRCH-02는 trigram 부분 일치로 2글자·부분 일치를 충족한다. 관련도 식은 단순 가중치(제목 3점 + 본문 최대 10회)다.
7. `docs/WBS-impl.md`의 진척률·최종 갱신 줄은 조정자가 갱신한다(이 작업은 I-3.2 행과 작업 로그 행만 고쳤다).

## 5. 다시 확인하는 명령

```sh
npm ci && cp server/.env.example server/.env   # 값 채우기: README 3절
createdb board && npm run migrate && npm run seed   # README 2·4절
npm run typecheck && npm test && npm run test:e2e   # README 7절
npm run build && npm start                          # 다른 터미널에서
bash scripts/smoke.sh                               # 운영 모드 스모크
```
