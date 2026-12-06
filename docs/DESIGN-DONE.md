# 설계 종결 확인 (WBS-2.14)

work-order §2 산출물 요약: 설계 문서 목록, 주요 결정, 남은 의문. work-order §3 4단계의 확인 결과도 이 문서에 적는다.

기준은 `docs/WBS.md`(진행 기록)이고 `docs/design/README.md` §3 표는 그 뷰다. 이 문서의 §2·§3·§5 표는 ** 뷰에서 재계산한 값**이다(복사한 값이 아니라 문서에서 읽어 계산한 값). 확인: `bash tools/check-design-done.sh`(A~J 재계산)와 `bash tools/verify-trace.sh` §24(이 문서의 섹션·표 행 수와 §1 실행 값).

열린 의문 기준: 의문 행이 **아직 시작하지 않은 단계(3·4·5단계)의 WBS 행**을 가리키는 경우. 그 외 행은 닫힌다 — 후속 설계 문서에서 확정했거나 그 문서가 판단으로 확정한 것.

## 1. 확인 방법과 실행 결과 (2026-10-24 실행 값)

```bash
bash tools/check-design-done.sh          # A~J 재계산 대조(통과 exit 0)
bash tools/verify-trace.sh               # §1~§24(설계 인덱스 57/57 + 이 문서 구조)
python3 tools/build-index.py | diff - <(grep -E '^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \| ' docs/design/README.md)   # 인덱스 = WBS 파생 값
```

실행 결과(이 세션에서 실제로 실행한 값):

| 확인 | 실행 값 |
|---|---|
| A) 2단계 행과 산출물 | 행 14개 / 완료 14개 / 산출물 파일 14개 존재(설계 문서 11 + 인덱스 + WBS.md + 이 문서) |
| B) 설계 home | 요구사항 ID 57개마다 인덱스 §3 열의 첫 WBS 행(주된 책임)의 문서에서 그 ID가 ID별 책임 행 또는 ID 섹션 제목으로 있다 |
| C) §2 표 | 행 12개 재계산과 같음. 합계 home 57 의문 60 열린 23, 닫힌 37개 |
| D) 문서 ID 집합 ↔ 인덱스 | 대조 11개 문서(인덱스 자기 자신 제외) 차이 없음. 첫 실패 1건: WBS-2.5 문서가 실제로 정한 ID(FR-POST-07 길이·빈 값 CHECK, FR-POST-09 첨부 테이블 없음)가 WBS 관련 ID 열에 없었다 → WBS 열에 추가하고 인덱스를 재생성했다. FR-POST-08은 저장 책임이 없다는 문장이라 표 행에서 문장으로 옮겼다(표는 실제 책임만 행으로 둔다) |
| E) 문서 사이 참조 | `WBS-2.x §N` 116개 + 별명 참조(API §5, 협업 문서 §1, 요구사항 §4 …) 96개 = 212개. 대상 문서에 해당 섹션이 실제로 있다 |
| F) §3·§5 | §3 home ID 목록 12행 재계산과 같음. §5 열린 의문 23행 pairs 대조 통과 |
| G) 테스트 열 | ID마다 테스트 이름 `ID.test.ts` 50개. 예외 7개: NFR-QA-01(추적표 자체가 기준), NFR-OPS-01(README 확인), C-01~05(설계 문서). 테스트 열 예외는 work-order §2의 추적 기준(테스트에서 다뤄짐)과 겹치지 않는다 |
| H) 비밀값 | 설계 문서·진행 기록·이 문서에 비밀번호 값 없음. `PGPASSWORD`는 환경 변수 이름으로만 나온다(5개 문서). `install.settings.json`는 .gitignore 패턴 |
| I) 확인 명령 | 설계 문서 11개마다 확인 명령 섹션이 있고 harness 8개 파일 존재(이 harness 포함) |
| J) work-order §2 항목 | 아키텍처(01)·데이터(03)·API(05)·화면(10)·라이브러리 선택과 이유(C-05, 02)가 DESIGN-DONE에 다뤄진다 |

## 2. 설계 문서 목록

열: `파일 | 설계 home ID 수 | 남은 의문 행 | 열린 의문 행` (home 수 합계 57 = 11개 문서 + 인덱스 1)

| 파일 | home ID 수 | 남은 의문 행 | 열린 의문 행 |
|---|---|---|---|
| docs/design/README.md | 1 | 0 | 0 |
| docs/design/01-architecture.md | 3 | 5 | 0 |
| docs/design/02-libraries.md | 9 | 5 | 3 |
| docs/design/03-data-model.md | 24 | 5 | 1 |
| docs/design/04-transactions.md | 1 | 5 | 1 |
| docs/design/05-api.md | 6 | 7 | 1 |
| docs/design/06-permission.md | 5 | 3 | 2 |
| docs/design/07-security.md | 5 | 6 | 0 |
| docs/design/08-search.md | 2 | 8 | 2 |
| docs/design/09-performance.md | 0 | 6 | 4 |
| docs/design/10-frontend.md | 1 | 5 | 5 |
| docs/design/11-operations.md | 0 | 5 | 4 |

## 3. 문서별 home ID 목록

열: `파일 | home ID 목록(정렬)` — 인덱스 §3 설계 책임 열의 첫 행에서 파생했다.

| 파일 | home ID 목록 |
|---|---|
| docs/design/README.md | C-05 |
| docs/design/01-architecture.md | C-01,C-02,C-04 |
| docs/design/02-libraries.md | C-03,FR-ADM-05,FR-POST-04,FR-POST-07,FR-POST-08,FR-POST-09,FR-SRCH-03,NFR-OPS-01,NFR-SEC-07 |
| docs/design/03-data-model.md | FR-ADM-01,FR-ADM-02,FR-ADM-03,FR-ADM-04,FR-AUTH-01,FR-AUTH-05,FR-CAT-01,FR-CAT-02,FR-CAT-03,FR-CAT-04,FR-CAT-05,FR-CAT-06,FR-CAT-07,FR-POST-01,FR-POST-02,FR-POST-03,FR-POST-05,FR-POST-06,FR-SRCH-02,FR-SRCH-04,FR-SRCH-08,NFR-PERF-01,NFR-SEC-01,NFR-SEC-02 |
| docs/design/04-transactions.md | NFR-QA-01 |
| docs/design/05-api.md | FR-PERM-06,FR-SRCH-01,FR-SRCH-07,NFR-SEC-03,NFR-SEC-06,NFR-UX-01 |
| docs/design/06-permission.md | FR-PERM-01,FR-PERM-02,FR-PERM-03,FR-PERM-04,FR-PERM-05 |
| docs/design/07-security.md | FR-AUTH-02,FR-AUTH-03,FR-AUTH-04,NFR-SEC-04,NFR-SEC-05 |
| docs/design/08-search.md | FR-SRCH-05,FR-SRCH-06 |
| docs/design/09-performance.md |  |
| docs/design/10-frontend.md | NFR-UX-02 |
| docs/design/11-operations.md |  |

## 4. 주요 결정

전체 결정은 `docs/decisions.md`(형식: 날짜 | 결정 | 고른 것 | 대안 | 이유)에 있다 — 행 356개(2026-10-22 174행 + 2026-10-24 182행, 이 세션 6행 포함). 설계 단계에서 갈린 주요 결정만 요약한다.

1. **진행 기록은 WBS 하나가 기준이고 인덱스는 뷰다** — 갈리면 WBS가 맞고 인덱스가 틀린 것이다. 파생 규칙을 `tools/build-index.py`와 스크립트 §15로 고정했다.
2. **문서 ID별 책임 표에는 실제로 정한 책임만 행으로 둔다** — 책임이 없다는 사실은 문장으로 적는다(데이터 모델 §7의 FR-POST-08). 표와 인덱스 매핑이 같은 집합이어야 한다(이 harness §D).
3. **표시 책임과 실행 책임 분리** — 화면(S7)은 actions 값만 읽고 판정·검사·저장을 실행하지 않는다. 저장·판정 home과 표시 home를 같은 문서로 합치지 않는다.
4. **확인 기준이 라이브러리 안에 들어가지 않는다** — 로거, 날짜 라이브러리, 검증 라이브러리, 멀티파트 파서, dotenv, 세션·CSRF 라이브러리를 두지 않는다. 값 잘라내기가 없다는 결정과 같은 기준(WBS-2.4 §8).
5. **확정 시점 판정을 SQL 경계에 둔다** — READ COMMITTED 기본 + 커밋 직전 행 잠금. REPEATABLE READ는 확정 시점을 조회 시점 스냅샷에 묶어 UC-ADM-04 첫 커밋 통과 결정을 무산시킨다.
6. **0건 규칙은 '영향받은 행 수'가 아니라 '저장될 값'** — FR-CAT-06과 FR-ADM-03의 겹침을 이 정의로 풀었다.
7. **준비 값 캐시는 S6 규칙의 산출물이다** — 저장 형태는 대소문자 무시(소문자) 형태. 입력 값 정규화 컬럼을 두지 않는 원칙과 충돌하지 않는다(실행 값 79.653ms vs 252.779ms).
8. **시간 규칙을 액터로 만들지 않는다** — FR-AUTH-04(7일)와 FR-AUTH-05(15분)는 요청 시점 판정이고 패턴 D(비동기·트리거)를 쓰지 않는다.
9. **판단 순서는 문서 사이에 두지 않는다** — 인증·세션 판정과 권한 판정(규칙표 40칸)은 각 home 문서에 순서로 두고, 순서가 갈린 지점(UC-ADM-04 두 조건, UC-ADM-05 형식→판정①→판정②)을 결정으로 확정했다.
10. **값 출처는 실행 단위 하나의 판정이다** — 환경 변수 → 설정 파일 → 값 없음. 비밀번호 값은 파일에 적지 않는다(AGENTS 규칙).

## 5. 열린 의문 (다음 단계 작업에서 답한다)

열린 의문 23개. 열: `문서 | 열린 의문(요약) | 응답할 작업`. 각 행은 그 문서의 남은 의문 섹션에서 읽은 행과 1:1이다(harness §F pairs 대조).

| 문서 | 열린 의문(요약) | 응답할 작업 |
|---|---|---|
| docs/design/02-libraries.md | 파서 두 개(직렬화 vs 렌더링) 왕복 케이스 목록 — 스키마 서브셋 경계는 WBS-2.12에서 확정했다 | WBS-3.1 |
| docs/design/02-libraries.md | 테스트 실행 명령과 포트·테스트 데이터베이스 이름 | WBS-3.3 |
| docs/design/02-libraries.md | typescript 7.x 컴파일 CLI 동작 확인(이 문서에서 실행으로 확인하지 않았다) | WBS-5.1 |
| docs/design/03-data-model.md | 테스트 데이터베이스 이름과 1만 건 픽스처 준비 명령 | WBS-3.3 |
| docs/design/04-transactions.md | 중단점 34개 → 테스트 파일 대응(이 문서가 경계 목록을 준다) | WBS-3.1 |
| docs/design/05-api.md | HTTP 경계에서 실행하는 테스트 배분(중단점 34개 → tests/) | WBS-3.1 |
| docs/design/06-permission.md | 규칙표 40칸(비대칭 두 개)을 케이스 표에서 같은 기준으로 대조한다 | WBS-3.2 |
| docs/design/06-permission.md | 구분③('없음')과 X 칸이 겹치는 경우의 우선 순위를 케이스로 만들지 않는다(조건 하나만 틀린 상태) | WBS-3.1 |
| docs/design/08-search.md | 관련도 가중치 3/1/3이 기준 값으로 남는지(가중치가 같으면 동률 케이스) | WBS-3.1 |
| docs/design/08-search.md | 발췌 단위 경계 케이스(줄바꿈만 있는 단위, 느낌표 다음 공백) | WBS-3.1 |
| docs/design/09-performance.md | 층 예산 배분(300ms 합만 요구)을 서버 경계에서 실행으로 확인한다 | WBS-3.3 |
| docs/design/09-performance.md | 반복 횟수·중앙값 기준(15회 중앙값)과 p95 기준 | WBS-3.3 |
| docs/design/09-performance.md | 깊은 페이지 정렬: 실행 형식이 바뀌면 순주사 케이스를 다시 본다 | WBS-3.3 |
| docs/design/09-performance.md | 집합계(경보)를 window 형태로 유지할지 두 형태로 둘지 | WBS-3.1 |
| docs/design/10-frontend.md | 탭 닫기 경고 문구: 브라우저 자기 문구를 확인할 수 없다 — 경로를 나누고 measured 값 확인은 화면 테스트 | WBS-3.1 |
| docs/design/10-frontend.md | 글자 advance 16/8 산수 기준과 브라우저 measured 값 갈림 | WBS-5.7 |
| docs/design/10-frontend.md | 강조와 DOM 노형 확인(node에는 document가 없다) | WBS-5.7 |
| docs/design/10-frontend.md | 이미지 노드 왕복: 스키마 예외와 라이브러리 목록이 갈리는 케이스 | WBS-3.1 |
| docs/design/10-frontend.md | 화면 객체 12개와 route 13개 대응, 라우터 guard 자리 | WBS-5.7 |
| docs/design/11-operations.md | README 명령 본문과 예시 형식, 명령을 순서대로 실행해 확인하는 기준 | WBS-4.1 |
| docs/design/11-operations.md | 테스트 데이터베이스 이름과 1만 건 픽스처 준비 명령 | WBS-3.3 |
| docs/design/11-operations.md | 실행 형식 확인(typescript 컴파일, vite build 산출물 자리) | WBS-5.1 |
| docs/design/11-operations.md | 이메일 형식 패턴 값(§13에는 패턴 참조만 있고 패턴 값이 없다) | WBS-3.1 |

닫힌 의문 37개는 두 종류다: 후속 설계 문서에서 확정된 것(예: 아키텍처 §15의 HTTP 코드 → WBS-2.7 API §5, 값 출처 파일 형식 → WBS-2.13)과 그 문서가 판단으로 확정한 것(예: 보안 §18의 반닫힌 경계, Origin 값 없음 기본 거부, 처리 함수 강도 값). 판단으로 확정한 행은 확인 기준이 문서 안에 있으므로 harness 재계산이나 실행 값으로 확인할 수 있다.

## 6. 요구사항 ID 추적 확인

work-order §2의 추적 기준(요구사항 ID마다 유스케이스·WBS·테스트·설계가 한 행으로 만난다)은 목록 문서 §6 추적표와 설계 인덱스 §3 표가 받는다. 확인 결과(실행 값):

- ID 57개마다 추적표 행이 있고 유스케이스·WBS·테스트 열이 비지 않았다(스크립트 §1). 인덱스 §3은 WBS 관련 ID 열에서 파생된 것과 같은 집합이다(스크립트 §15).
- 유스케이스 열에 유스케이스가 없는 ID는 work-order §2의 '설계에서 다뤄진다'로만 받는다: C-01·C-02·C-04·C-05는 유스케이스 밖(기술 제약)이고 목록 문서 §6 열이 그것을 그대로 적는다.
- 테스트 열 예외 7개는 확인 기준이 테스트 이름으로 쓸 수 없는 경우다(NFR-QA-01은 표 자체가 기준, NFR-OPS-01은 README 명령 확인, C-01~05는 설계 문서 확인). 나머지 50개는 `ID.test.ts` 이름 규칙으로 3단계(WBS-3.1~3.3)에서 계획된다.
- 전체 주장으로 적힌 행(전체 57개 ID, 전체 중단점 34개)은 ID별 행에 나타나지 않는다. 인덱스 §5에 선언했고 스크립트 §5가 파일 이름으로 대조한다.

## 7. 다음 작업

설계 작업(2단계)이 끝났다. work-order §3 4단계에 따라 설계 단계를 여기서 끝낸다. 시작하지 않은 계획은 WBS에 그대로 둔다:

- 3단계 테스트 계획 3개(WBS-3.1 전략 — 중단점 34개 = 테스트 경계, WBS-3.2 권한 규칙표 40칸 케이스, WBS-3.3 테스트 데이터·실행 계획). §5의 열린 의문 17개가 여기 걸린다(WBS-3.1 10 + WBS-3.2 1 + WBS-3.3 6).
- 4단계 문서 2개(WBS-4.1 README 명령, WBS-4.2 최종 일관성 확인 — 스크립트 §1~§24 전체 통과가 기준). 열린 의문 1개(WBS-4.1).
- 5단계 구현 9개(시작하지 않는다 — 이번 지시 범위 밖). 열린 의문 5개가 구현 단계에서 실행으로 확인된다(WBS-5.1 실행 형식 2 + WBS-5.7 measured 값·DOM·라우터 3). 합계: 17 + 1 + 5 = 23(§5 표 행 수와 같다).

설계 단계에서 닫히지 않은 상태로 남은 확인 기준은 위 §5의 23개가 다다. 이 문서가 끝나면 진행 기록(WBS-2.14 행)의 검증 결과에 실행 값을 적는다.
