# WBS-2.13 — 설치·운영 설계 (값 출처, 실행 명령, 설치 실행 형식)

**진행 기록**: `docs/WBS.md` WBS-2.13 행. **산출물**: 이 문서 + 실행 확인 `tools/check-operations.sh`(스크립트 §23과 함께 확인).

**입력**: 요구사항 §5 NFR-OPS-01(명령 몇 개), §3.5 FR-ADM-05(설정 파일·환경 변수, 코드에 비밀번호를 쓰지 않는다), §6 C-03(외부 클라우드 서비스 없이 이 PC에서 실행), §3.3 FR-CAT-07(기본 카테고리), §3.5 FR-ADM-01(회원 목록 다섯 항목); 유스케이스 UC-ADM-05(§0 1·4·11, §1 준비 단계, P1)와 UC-ADM-01-P5; 협업 문서 §1 S8 책임과 §3 준비 단계; 아키텍처 §2 P4 배치·포트(4000·5173), §4 S8 = ConfigService; WBS-2.4 §8(dotenv 없음, 로거 없음)·§10(NFR-OPS-01 의존성 표면)·§12(값 출처 파일 형식을 여기서 정한다); WBS-2.5 실행 파일(default `now()`)과 §1 규칙 2(잘라내기 없음); WBS-2.6 R14·R5; WBS-2.7 §3 실행 중단점 두 행과 순서(UC-ADM-01-P5 → UC-ADM-05-P1); WBS-2.9 §13(형식·길이 home)·§14(운영 기록 home 참조); work-order §5 실행 환경(포트 목록, PostgreSQL `127.0.0.1:5433`, 환경 변수 접속 값).

**여기서 정한다**: (1) 값 출처 판별 순서와 판정 단위, (2) 설정 파일 형식·이름·키와 '값이 코드에 있지 않다' 확인 기준, (3) NFR-OPS-01의 다섯 항목 ↔ 실행 명령 대응, (4) 실행 종료 상태와 운영 기록 형식(exit code와 stdout 한 줄), (5) 설치 실행 안에서 준비 단계(스키마 확인·적용)와 두 커밋의 순서, (6) 첫 관리자가 만드는 FR-ADM-01 다섯 항목의 값 기준(표시 이름 기본값과 실행 시각), (7) 초기 카테고리 값 5개와 자리 번호, (8) 재실행 멱등 판정, (9) 실행 전용 code 값.

**여기서 정하지 않는다**: 형식·길이 패턴 자체(WBS-2.9 §13 home), 비밀번호 처리 파라미터(WBS-2.9 §2 home), 저장 컬럼과 CHECK(WBS-2.5 home), 커밋 경계와 0건 규칙(WBS-2.6 home — 이 문서는 준비 단계와 실행 순서만 더한다), HTTP 응답과 code home(WBS-2.7), 권한 판정(WBS-2.8 home), 한국어 화면 문구와 표시(WBS-2.12 home — 설치 실행에는 화면이 없다), 포트 값(WBS-2.3 home — 이 문서는 work-order §5 목록과 재대조한다), 테스트 데이터베이스 이름과 픽스처(WBS-3.3 home), README의 명령 본문(WBS-4.1 home — 이 문서가 명령 대응의 기준을 준다), 테스트 파일과 케이스(WBS-3.1 home).

실행 확인은 `bash tools/check-operations.sh`(통과 exit 0)로 남긴다. 확인 값은 2026-10-24 이 PC에서 얻었다. 확인 전용 harness다(구현이 아니다 — work-order §2). 접속 값과 설치 값은 환경 변수에서 읽고, 이 문서와 harness에 비밀번호 값을 적지 않는다(AGENTS 규칙).

---

## 1. 값 출처 판별 순서와 판정 단위

FR-ADM-05가 요구한 출처는 설정 파일 또는 환경 변수다(요구사항 문구의 괄호는 대안이 아니라 허용된 두 출처다). 두 출처를 모두 허용하되 **판정 단위와 순서**를 여기서 정한다. 값 출처는 실행 사실의 일부다 — 어느 출처에서 읽었는지가 운영 기록에 남는다(항목 이름과 code로 남기고 값은 남기지 않는다).

1. **판정 단위는 실행 단위 한 개다(항목별로 나누지 않는다).** 유스케이스 Payload에서 값 출처는 항목별 값이 아니라 실행 항 하나다(UC-ADM-05 §3). 두 작성 항목(email, password)이 서로 다른 출처에서 오면 "어느 출처로 실행했다"가 두 개로 갈라지고 운영 기록이 실행 단위를 설명할 수 없다.
2. **순서**: 환경 변수 → 설정 파일 → 값 없음. 환경 변수를 먼저 둔다(AGENTS 규칙: 비밀번호를 파일에 적지 않는다. 파일에 값이 있을 수 있다는 것과 파일에 값이 없어도 된다는 것은 같은 판정이 아니다 — 확인 기준은 '설정 값이 코드에 있지 않다').
3. **값이 코드·커밋에서 왔으면 판정이 실패한다**(UC-ADM-05 A2). 확인 기준: 설정 값이 코드에 있지 않다. 실행 확인: 저장소에서 `git check-ignore`(패턴)과 문자열 대조 — harness에서 실행했다.
4. 값 출처 판정 실패 code: `source`(이 문서 home. HTTP 응답이 없어 WBS-2.7 code 집합에 있지 않다).

5. **선택된 출처 안에서 항목이 빠지면 형식·누락 단계의 문제다(A1 `missing_field`)**, 출처 판정 문제(A2)가 아니다. 출처 판정은 '어디에서 읽었나'를 보고, 값이 없는 것은 그 출처 안에서 판정한다.

케이스(harness가 판정 순서를 구현해 재계산하고 문서 행과 대조한다):

| 케이스 | 환경 변수 | 설정 파일 | 판정 출처 | code | 대안 흐름 |
|---|---|---|---|---|---|
| C1 | email, password | email, password | 환경 변수 | — | 기본 흐름(순서 우선) |
| C2 | 없음 | email, password | 설정 파일 | — | 기본 흐름(차선) |
| C3 | email만 | password만 | 판정 실패(혼합) | `source` | A2 |
| C4 | 없음 | 없음 | 값 없음 | `missing_field` | A1 |
| C5 | 코드에 값 | 없음 | 인정하지 않는다 | `source` | A2 |
| C6 | email만 | 없음 | 환경 변수 | `missing_field` | A1(선택 출처 안에서 password 누락) |

C4는 형식·길이 확인 앞에 선다(값이 없으면 형식 판정의 기준 값이 성립하지 않는다 — UC-ADM-05 §0 4 순서와 같은 기준). C5는 저장소 확인으로 잡는다: 값이 소스 파일에 문자열로 적혀 있으면 A2.

## 2. 값 출처 항목과 형식 (환경 변수 이름, 설정 파일)

설정 파일은 우리 코드가 읽는다(dotenv를 두지 않는다 — WBS-2.4 §8 결정). 형식은 JSON 하나, 키는 작성 항목 두 개만 허용한다(선택 항목 없음 — UC-ADM-05 §6 체크리스트와 같은 유지).

| 항목 | 환경 변수 이름 | 설정 파일 키 | 형식·길이(home) | 운영 기록에 남기는 것 |
|---|---|---|---|---|
| email | `BOARD_INSTALL_EMAIL` | `email` | 패턴 확인 — WBS-2.9 §13 home. 요구에 길이 기준 없음 | 항목 이름만(값을 출력하지 않는다) |
| password | `BOARD_INSTALL_PASSWORD` | `password` | 8자 이상 — WBS-2.9 §13 home(FR-AUTH-01) | 항목 이름만(값을 출력하지 않는다) |

- **저장소 값(PG*)과 이름이 겹치지 않는다**: 저장소 연결 값은 work-order §5가 준 환경 변수 이름 그대로 쓴다(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE — pg가 process.env에서 읽는다). 설정 파일에는 설치 값 두 개만 둔다. 이유: pg의 읽기 기준을 그대로 유지하고, 설정 파일 내용을 FR-ADM-05가 요구한 작성 항목으로 한정한다(연결 값을 파일에 두면 값 출처 판정이 두 종류로 갈라진다).
- **파일 이름과 자리**: `install.settings.json`(저장소 جذ리). `.gitignore`에 같은 이름을 넣는다(이 세션에서 추가 — 확인: `git check-ignore -q install.settings.json` exit 0). 설정 파일이 저장소에 커밋되면 AGENTS 규칙 위반이고 A2 판정과 같은 사실로 확인된다.
- 대안: key=value 형식 파일(dotenv 스타일) → 우리가 파서를 만들어야 한다(라이브러리 없음 결정과 충돌). `config/` 폴더 → `.gitignore` 패턴이 파일 이름을보아야 판별이 추가된다.

## 3. NFR-OPS-01의 다섯 항목 ↔ 실행 명령

NFR-OPS-01의 수용 기준은 README의 명령 몇 개다. README 본문(home WBS-4.1)에 옮길 대응은 아래 다섯 행이고, 명령 수는 7개다(항목 하나가 명령 두 개를 가질 수 있다).

| NFR-OPS-01 항목 | 명령 | 실행 위치 | 실행 종료 상태 | 확인 |
|---|---|---|---|---|
| 설치 | `npm ci` | 준비 | 성공 종료(exit 0) | 의존성 런타임 5 + 개발 4(WBS-2.4 §10). lockfile 기준. 대안 `npm install`(lockfile과 다른 그래프를 만든다 → 재실행 확인이 흔들린다) |
| 첫 관리자 생성 | `node src/server/install.ts` | P4 설치 실행 | 두 실행 단위가 모두 성공 종료 → exit 0 | §5 순서. 확인 DB에서 실행 값 |
| 개발 실행 | `npm run dev`(P2 서버) + `npm run dev:client`(P1 vite dev) | P1 + P2 | 실행 중 종료 → exit 0(work-order §5: 띄운 서버는 스스로 종료) | 포트 4000·5173 재대조(§6) |
| 운영 실행 | `npm run build` + `npm run start` | P1 정적 파일 + P2 | 실행 중 종료 → exit 0 | vite build + typescript 컴파일(WBS-2.4 §10). 정적 파일 자리: `dist/static`, 컴파일 자리: `dist/server` |
| 테스트 | `npm test` | P2 + supertest | exit 0/1 | supertest는 포트 0(임시 포트) — WBS-2.4 §4. 테스트 데이터베이스 이름과 픽스처는 WBS-3.3 home |

명령 두 개를 하나로 합치지 않는다: `npm run dev` 안에서 두 프로세스를 background로 띄우면 종료 책임이 npm script 안에 들어와 work-order §5 기준(띄운 서버를 직접 종료)이 설명되지 않는다. `npm run build`를 `npm run start`에 합치지 않는다: 개발 실행은 타입 스트리핑(WBS-2.4 §10)이고 운영 실행은 컴파일된 파일이라 두 실행 형식이 갈린다.

## 4. 실행 종료 상태와 운영 기록 형식

로거를 두지 않는다(WBS-2.4 §8). 운영 기록은 stdout 한 줄이고 형식을 여기서 정한다:

```
install <유스케이스 코드> <실행 사실 code> [<field> <code>]
```

- 실행 사실 code(이 문서 home): `created`(만들었다) / `already`(이미 실행되어 있었다) / `refused`(만들 수 없었다). UC-ADM-05 §3 Payload의 실행 사실 값 세 개와 1:1이다.
- field와 code: 형식·길이 code는 WBS-2.9 §13 home(`form`, `length`, `empty`, `missing_field`)과 WBS-2.7 §5 home(`storage`, `duplicate_email`)을 그대로 쓴다. 실행 전용 code 세 개를 여기서 정한다: `source`(값 출처), `connection`(연결 실패), `processing`(비밀번호 처리 실패). 실행 실패는 HTTP 응답이 없다(WBS-2.7 §3) → code 값이 화면 code 표(WBS-2.12 §5.1)와 대조될 필요 없다.
- **값을 출력하지 않는다**: 운영 기록에는 field 이름과 code만 넣는다. 비밀번호 값은 어떤 경로로도 stdout에 나오지 않는다(AGENTS 규칙, NFR-SEC-01 원문 없음 결정과 같은 기준). email 값도 넣지 않는다: 값이 로그에 남으면 저장 값 유출과 같은 형태가 된다(NFR-SEC-02 결정 적용).

exit code 기준: 실행 단위가 두 개(§5)이므로 **두 실행 단위가 모두 성공 종료여야 exit 0**. 하나라도 실패 종료면 exit 1이고 운영 기록 행 두 개를 남긴다(실행 사실 code로 어느 단위가 틀렸는지 알 수 있다 — 대안: exit code에 실패 원인을 넣는다 → 실행 사실 code와 exit code가 같은 판정을 두 번 표현한다).

| 실행 종료 상태 | exit code | field | code | 운영 기록(harness 재계산) |
|---|---|---|---|---|
| 성공 종료(만들었다) | 0 | — | — | install UC-ADM-05-P1 created |
| 성공 종료(이미 실행되어 있었다) | 0 | — | — | install UC-ADM-05-P1 already |
| 실패 종료(형식·길이) | 1 | password | length | install UC-ADM-05-P1 refused password length |
| 실패 종료(값 출처) | 1 | email | source | install UC-ADM-05-P1 refused email source |
| 실패 종료(연결) | 1 | — | connection | install UC-ADM-05-P1 refused connection |
| 실패 종료(이메일 레코드 존재) | 1 | email | duplicate_email | install UC-ADM-05-P1 refused email duplicate_email |
| 실패 종료(처리 실패) | 1 | password | processing | install UC-ADM-05-P1 refused password processing |
| 실패 종료(커밋 실패) | 1 | — | storage | install UC-ADM-05-P1 refused storage |

exit code 산수는 위 표에서 재계산된다(규칙: 실행 종료 상태가 성공 종료 → 0, 실패 종료 → 1). 실행 사실 code와 field·code 값은 열로 두고 운영 기록 행은 템플릿으로 재계산한다(대안: 운영 기록 예시를 문장으로만 둔다 → 재계산할 값이 없어 확인이 '문서에 그 문장이 있다'는 grep이 된다).

`install UC-ADM-01-P5 created` / `already`는 카테고리 단위의 실행 사실이다(FR-CAT-07은 '이미 있다'를 보장한다 — UC-ADM-01 A13).

## 5. 설치 실행의 준비 단계와 두 커밋 (순서)

준비 단계에는 커밋이 없다(UC-ADM-05 §1 준비, WBS-2.6 R14). 설치 실행 안에서 순서를 고정한다(WBS-2.7 §3이 이미 순서를 적었다 — 여기서 확인으로 남긴다).

1. **준비(커밋 없음)**: 값 출처 판정(§1) → 형식·길이(WBS-2.9 §13 home) → 스키마 확인·적용. 스키마 적용을 준비 단계에 둔다: NFR-OPS-01의 '명령 몇 개' 기준에 README에 스키마 명령을 따로 두지 않는다. DDL 한 문이 자체 실행(autocommit)으로 끝난다 → 커밋 경계와 섞이지 않는다(WBS-2.6 §1 열거는 중단점 커밋 기준이고 DDL은 중단점이 아니다). 재실행에서는 테이블이 이미 있으면 적용하지 않는다. 확인: harness에서 fresh DB에 실행 파일 적용 + 재실행 시 적용 없음.
2. **커밋 1 = UC-ADM-01-P5**(카테고리 §7). 저장될 값 0건이면 커밋하지 않는다(R5).
3. **커밋 2 = UC-ADM-05-P1**(회원 레코드 한 개 — §6). 판단 순서는 UC-ADM-05 §0 4(형식 → 판정 ① → 판정 ② → 처리 → 커밋).
4. **실행 종료 상태와 운영 기록**(§4) — 두 단위의 실행 사실을 각각 남긴다. 합치지 않는다(저장 대상·요구사항 ID·테스트 경계가 다르다 — 결정 기록 2026-10-22).

준비 단계가 실패하면 두 커밋이 실행되지 않는다(형식 실패가 커밋 앞 판단이다 — WBS-2.6 R2). 스키마 적용이 준비 단계에 있으므로 값이 저장되지 않은 상태에서 DDL만 남는다: DDL은 유스케이스의 저장 값이 아니고 실행 종료 상태와 무관하다(실패 종료도 exit 1).

## 6. 첫 관리자가 만드는 FR-ADM-01 다섯 항목

FR-ADM-01은 role, status, 가입일을 함께 표시하고 email·display_name으로 검색한다고 요구한다. UC-ADM-05 §0 11은 표시 이름 값과 실행 시각 값을 유스케이스가 정하지 않는다고 한다 — 그 기준은 표시 책임이 필요해지는 시점(FR-ADM-01)에서 이 문서가 정한다.

| FR-ADM-01 항목 | 값이 만들어지는 자리 | 이 문서의 기준 | home |
|---|---|---|---|
| email | 설치자 값(§2) | 저장 값 원문. `lower(email)` 유니키는 WBS-2.5 | WBS-2.5 |
| display_name | 시스템 기본값 | 이메일 `@` 앞 부분 원문 그대로(잘라내기가 없다 — WBS-2.5 §1 규칙 2). 길이 기준 2~30자(WBS-2.9 §13 home, FR-AUTH-01)에 맞지 않으면 형식·길이 단계에서 실패 종료(exit 1) | 이 문서 |
| role | 요구가 정한 값 | `admin`(값 선택 수단 없음) | WBS-2.5 CHECK |
| status | 요구 용어 정의(활성 관리자) | `active` | WBS-2.5 CHECK |
| 가입일 | 컬럼 default `now()`(created_at) | 설치 실행이 값을 정하지 않는다. `now()`는 트랜잭션 시각이다(트랜잭션 안에서 statement 시각과 갈린다 — harness 실행 값) | WBS-2.5 |

표시 이름 기본값 케이스(harness가 규칙을 구현해 재계산하고 psql CHECK로 경계를 실행 확인):

| 케이스 | email | display_name 기본값 | 판정 | code | 비고 |
|---|---|---|---|---|---|
| D1 | Admin@Example.com | Admin | 통과 | — | 대소문자를 유지한다(잘라내기가 없다) |
| D2 | kang@example.com | kang | 통과 | — | 기본 형태 |
| D3 | a@example.com | a | 거부 | length | 2자 미만(FR-AUTH-01 표시 이름) |
| D4 | abcdefghijklmnoprstuvwxyz01234@example.com | abcdefghijklmnoprstuvwxyz01234 | 통과 | — | 30자 경계 |
| D5 | abcdefghijklmnoprstuvwxyz012345@example.com | abcdefghijklmnoprstuvwxyz012345 | 거부 | length | 31자 → 형식·길이 단계에서 실패 종료(exit 1) |


대안: 설정 값 세 번째 항목(display_name)을 둔다 → UC-ADM-05 Payload 작성 항목 두 개와 체크리스트("선택 항목 없음")가 어긋난다. 고정 한국어 문구를 기본값으로 둔다 → 요구가 정하지 않은 값이 저장되고 FR-ADM-01 검색 대상이 '문구'가 된다. 둘 다 채택하지 않는다.

## 7. 초기 카테고리 확정 실행 (FR-CAT-07)

FR-CAT-07이 이름 다섯 개를 정한다(상위 3 + 하위 2). 목록 문서 §4·UC-ADM-01·WBS-2.6·WBS-2.7에 적힌 개수 값은 요구사항 이름 다섯 개와 어긋났고 이 세션에서 5개로 교정했다(결정 기록). 자리 번호는 UC-ADM-01 §1 18의 기준(상위 1~3, 하위 1~2)을 그대로 쓴다.

| 순서 | name | parent | sort_order | min_role | 근거 |
|---|---|---|---|---|---|
| 1 | 공지사항 | 없음(최상위) | 1 | admin | FR-CAT-07(쓰기 권한 관리자 예) |
| 2 | 자유게시판 | 없음(최상위) | 2 | member | FR-CAT-07 · 기본값(WBS-2.5 CHECK default 'member') |
| 3 | 질문답변 | 없음(최상위) | 3 | member | FR-CAT-07 |
| 4 | 프론트엔드 | 질문답변 | 1 | member | FR-CAT-07(하위) · UC-ADM-01 §1 18 자리 번호 |
| 5 | 백엔드 | 질문답변 | 2 | member | FR-CAT-07(하위) · UC-ADM-01 §1 18 자리 번호 |

harness 실행: fresh 확인 DB(`board_wbs213_check`)에 WBS-2.5 실행 파일을 적용하고 위 표대로 INSERT 한 커밋 → 저장 값이 표와 같은지 대조. 재실행: 저장될 값 0건 → 커밋 실행이 없고 행 수와 값이 그대로 남는다(R5, UC-ADM-01 A13).

## 8. 재실행 멱등과 확인 가능

- 재실행 판정은 **저장 상태**로 한다(실행 사실 code가 바뀐다: `created` → `already`). 각 실행 단위가 독립적으로 멱등이다(커밋이 없거나 행이 이미 있다). 값 출처 판별과 형식 확인은 재실행에서도 실행된다(형식 실패는 저장 상태 판정보다 앞이다 — UC-ADM-05 §0 4, A6).
- 확인 기준 두 개를 합치지 않는다: 저장 값(레코드·카테고리)과 실행 종료 상태(§4 exit code). UC-ADM-05 §4 8이 같은 기준으로 나눈다.
- harness는 확인 전용 DB에서 실행한다(이 문서 산출물이 아니다 — work-order §2). 이름 `board_wbs213_check`(WBS-3.3 home이 테스트 DB 이름을 정한다).

## 9. 프로세스·포트·실행 위치

| 실행 | 자리 | 포트 | work-order §5 목록과 대조 |
|---|---|---|---|
| P2 서버(개발·운영) | WBS-2.3 home | 4000 | 목록에 없다. 실행 확인: bind ok |
| P1 클라이언트 개발 서버 | WBS-2.3 home | 5173 | 목록에 없다. 실행 확인: bind ok |
| 테스트 실행(supertest) | WBS-2.4 §4 home | 포트 0(임시 포트) | 목록에 없다. 실행 확인: bind ok(값은 실행마다 바뀐다 — 문서에 값으로 적지 않는다) |

C-03: 외부 서비스 의존이 없다 — 실행은 로컬 PostgreSQL(`127.0.0.1:5433`, work-order §5)과 node 내부 기능으로 끝난다. npm 레지스트리는 설치 시에만 쓴다(NFR-SEC-07 적용 범위 home WBS-2.4 §9: 런타임 실행의 외부 전송).

## 10. 요구사항 ID별 이 문서의 책임

| ID | 이 문서가 정하는 것 |
|---|---|
| NFR-OPS-01 | §3 다섯 항목 ↔ 명령 대응(§10의 README home을 받는다), §4 exit code와 운영 기록 형식, §5 준비 단계(스키마)로 명령 수를 줄이는 기준 |
| FR-ADM-05 | §1 값 출처 판별 순서와 판정 단위, §2 환경 변수 이름과 설정 파일 형식·이름, §6 값이 만들어지는 자리, §8 재실행 멱등 |
| C-03 | §9 외부 서비스 의존 없음(로컬 저장소와 node 내부 기능), §10 실행 전용 code가 네트워크로 전송되지 않는다(로컬 stdout 한 줄) |
| FR-CAT-07 | §7 값 5개와 자리 번호(저장 형태 home WBS-2.5, 커밋 home WBS-2.6) |
| FR-ADM-01 | §6 다섯 항목 중 설치 실행이 만드는 값 — 표시 이름 기본값과 실행 시각. 표시 home은 WBS-2.12 |

## 11. 확인 명령

```bash
bash tools/check-operations.sh        # 실행 재계산: §1 판정 단위·순서, §6 기본값과 경계(psql CHECK), §7 값 INSERT와 재실행, §4 exit code 산수, §9 포트 bind, §2 git check-ignore, 값 없음 확인
bash tools/verify-trace.sh            # §10(ID 5개 존재) + §23(§1~§9 표 행과 home 대조)
grep -qE 'BOARD_INSTALL_(EMAIL|PASSWORD)' docs/design/11-operations.md   # 환경 변수 이름(값이 아니다)
grep -qE 'PGPASSWORD=[A-Za-z0-9]' docs/design/11-operations.md tools/check-operations.sh   # 없어야 한다(AGENTS 규칙)
git check-ignore -q install.settings.json                                # 설정 파일이 커밋되지 않는다
```

실행 결과(2026-10-24): `bash tools/check-operations.sh` exit 0. harness는 문서 표를 읽어 재계산 값과 대조한다(문서가 기준).

## 12. 남은 의문 (다음 작업으로 정한다)

- README 명령 본문과 예시 형식: WBS-4.1 home(이 문서가 대응과 exit code 기준을 준다). 명령을 순서대로 실행해 확인하는 기준도 WBS-4.1에 남는다.
- 테스트 데이터베이스 이름과 1만 건 픽스처 준비 명령: WBS-3.3 home.
- 테스트 실행과 코드 실행 형식(typescript 컴파일 확인, vite build 산출물 자리 실행) — WBS-5.1에서 실행으로 확인한다(이 문서에서는 포트와 환경 변수 읽기, §7의 INSERT만 실행으로 확인했다).
- 이메일 형식 패턴(WBS-2.9 §13 home에 패턴 참조만 있고 패턴 값이 없다) — WBS-3.1 케이스에서 확정한다.
- `duplicate_email` code: WBS-2.9 §13이 API §5 home으로 참조했지만 API §5 표에 행이 없었다 → 이 세션에서 API §5와 WBS-2.12 §5.1 code 표에 행을 추가했다(집합 대조 재실행 통과).
