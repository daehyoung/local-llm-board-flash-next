# WBS-2.7 — API 설계(중단점 ↔ API 1:1)

**진행 기록**: `docs/WBS.md` WBS-2.7 행. **입력**: 목록 문서 `docs/usecase/README.md` §4의 API 후보 열(34개 = 기준), 유스케이스 §3 Payload 열(항 182개), 아키텍처 §3 요청 경로 R 계층(확인 결과를 응답으로 옮기는 책임), WBS-2.6 커밋 경계, WBS-2.5 저장 값 형태.

**여기서 정한다**: (1) 중단점 34개 ↔ API 행 1:1(기준 값 유지), (2) Payload 항 ↔ 요청 필드와 전달 위치, (3) 응답 규격(JSON)과 실패 본문, (4) 응답 구분 세 칸의 HTTP 코드(home), (5) 요청 본문 한도와 URL(조회 파라미터) 형식, (6) 실행 중단점(HTTP 경계가 없는 두 행)의 처리.

**여기서 정하지 않는다**: 권한 판정 순서(WBS-2.8 home — 여기서는 판정 값이 응답에서 어떤 자리인지만), 세션 저장 형태와 쿠키 속성·토큰 값(WBS-2.9 home — 전달 위치만), 검색 규칙과 관련도·발췌 계산(WBS-2.10 home), 처리 시간(WBS-2.11 home), 한국어 문구·화면 렌더링(WBS-2.12 home — API 본문에는 문구가 없다), 설치 실행 절차와 실행 종료 상태 형식(WBS-2.13 home), 테스트 이름과 파일(WBS-3.1 home).

## 1. 공통 규격

| 규칙 | 내용 | 근거 |
|---|---|---|
| 기준 열 | §2의 API 행 34개는 목록 문서 §4의 API 후보 열 값을 그대로 쓴다. 이 문서가 후보 값을 바꾸지 않는다(1:1 대조: 스크립트 §18) | work-order §2, 가이드 §4 |
| 기반 경로 | `/api` + 후보 경로. 버전 접두사를 두지 않는다 | FR-SRCH-07(주소 재현)은 하나의 규범을 요구한다. 접두사가 늘면 재현 주소와 테스트 경계가 두개가 된다 |
| 메서드 | GET = 조회 전용 중단점, POST = 만들기·확정, PUT = 바꾸기(요청 형식 기준이 '전체 항목'), DELETE = 삭제 확정 | UC-ADM-01 A6(빠진 값은 현재 값으로 유지되지 않는다), UC-POST-02 저장 요청은 세 항목 전체 → PATCH를 두지 않는다 |
| 미디어 형식 | 요청과 응답 `application/json; charset=utf-8`. 요청 본문에 파일 파트가 없다 → 파일 파트가 오면 처리하지 않고 거부(415) | FR-POST-09, 파서 없음(WBS-2.4 §8) |
| 본문 한도 | 512KB. 값 길이 기준(본문 100,000자)을 확인하는 층이 R-input이므로 한도는 길이 기준보다 크게 둔다 → 길이 밖은 400 항목별 이유, 한도 초과는 413 | NFR-SEC-06(항목별 이유), 값 잘라내기 없음(결정 기록) |
| 조회 파라미터 | percent-encoded로 읽고, 디코딩한 값을 문자로 읽는다. `%`와 `_`를 와일드카드로 해석하지 않는다. 값은 질의 문법으로 해석되지 않는다 | FR-SRCH-08, NFR-SEC-05, WBS-2.4 §2 4항 실행 확인 |
| 경로 값 | 식별값은 decimal 정수(0보다 큰 값). 형식 밖이면 처리하지 않고 400 항목별 이유 | NFR-SEC-06, WBS-2.5 `bigint` |
| 요청 필드 정의 | Payload 항 중 액터가 작성·선택해서 서버에 도달하는 값만 요청 필드다. 요청 필드의 전달 위치는 경로/조회/본문/헤더로 §3에 적는다. 헤더(출처 확인)와 쿠키(로그인 상태)는 요청 필드가 아니다 | 유스케이스 §3 비고 열, 아키텍처 §3 순서 1·2 |
| 출처 확인 자리 | 변경 요청(POST·PUT·DELETE)만 `Origin` 헤더로 확인한다. GET과 설치 실행에는 적용하지 않는다 | NFR-SEC-03, 결정 기록(조회 전용·설치 실행 적용 없음), 아키텍처 §3 순서 1 |
| 로그인 상태 자리 | 로그인 상태는 쿠키로만 전달한다(브라우저 스크립트가 읽을 수 없다). 요청 본문에 토큰 값을 두지 않는다 | NFR-SEC-02, WBS-2.9 home |
| 시각 값 | 응답 본문은 instants(ISO 8601 UTC)로 준다. 표시 기준(한국 시간)은 S7 실행 | NFR-UX-01, WBS-2.5 §1 7항 |
| 응답 규격 | 성공: `{"data": …}`. 거부: `{"error": {"partition": …, "code": …, "errors": [{"field": …, "code": …}]}}` | §4·§5 |
| 판정 값 자리 | 조회 응답에는 그 레코드에 할 수 있는 동작 값(`actions`)을 넣는다. 화면은 이 값을 표시만 하고 판정을 실행하지 않는다 | FR-PERM-06 첫 문장, 표시/실행 책임 분리(결정 기록) |

## 2. 중단점 ↔ API 행(34개)

열: `중단점 ID | API 후보(기준 값) | R 순서 적용 | 요청 필드 | 응답 data | HTTP(성공)`

| 중단점 ID | API 후보 | R 순서 | 요청 필드 | 응답 data | HTTP |
|---|---|---|---|---|---|
| UC-MEM-01-P1 | GET /api/signup | R-input | 없음 | data.rules = 필드별 형식·길이 기준(email, password, display_name) | 200 |
| UC-MEM-01-P2 | POST /api/signup | R-origin + R-input + S3 + S1·S2 커밋 | email, password, display_name | data{member_id} + Set-Cookie(가입 사실) | 201 |
| UC-AUT-01-P1 | GET /api/login | R-input | 없음 | data.rules = 형식 기준(email, password) | 200 |
| UC-AUT-01-P2 | POST /api/login(실패 경로) | R-origin + R-input + S2 판정·커밋 + S1 | email, password | error.code = credentials(또는 inactive_account) / rate_limited + data.retry_after | 401(또는 429) |
| UC-AUT-01-P3 | POST /api/login | R-origin + R-input + S2 커밋 + S3 | email, password | Set-Cookie(로그인 사실). data는 없다(상태 코드로 알린다) | 200 |
| UC-AUT-02-P1 | POST /api/logout | R-origin + S2 커밋(S3 비참여) | 없음(본문 없음) | data{invalidated: true}. Set-Cookie 제거 | 200 |
| UC-READ-01-P1 | GET /api/categories | R-input + S3(제시 범위) | 없음 | data.rows = 트리 행(id, name, parent_id, sort_order, min_role, actions) | 200 |
| UC-READ-01-P2 | GET /api/posts | R-input + S3 | category, page | data.rows + data.counts(전체 글 수·전체 페이지 수) | 200 |
| UC-READ-01-P3 | GET /api/posts/{id} | R-input + S3 | id | data = 글 상세(FR-POST-02 항목 + actions) | 200 |
| UC-SEARCH-01-P1 | GET /api/search | R-input + S4·S3(조건 제시) | q, target, category, from, to, sort, page | data.options = 선택 값 집합(검색 대상 세 값, 정렬 두 값) + 조건 값 | 200 |
| UC-SEARCH-01-P2 | GET /api/search | R-input + R-param + S6·S5·S4·S3 | 같은 조회 파라미터 | data.rows(발췌·강조 범위) + data.counts | 200 |
| UC-SEARCH-01-P3 | GET /api/search | R-input + S3 | 같은 조회 파라미터(같은 주소 재현) | 같은 data shape. 조건 값은 저장되지 않는다 | 200 |
| UC-SEARCH-01-P4 | GET /api/posts/{id} | R-input + S3 | id | data = UC-READ-01-P3과 같은 shape | 200 |
| UC-POST-01-P1 | GET /api/categories?writable=1 | R-input + S3(쓰기 권한) | 없음. `writable=1`은 Payload 항이 아니라 제시 모드 값 | data.rows = 선택 가능한 카테고리 | 200 |
| UC-POST-01-P2 | API 경계 없음(입력 중단점) | — | 없음. 편집 값이 P3 요청 필드가 된다 | — | — |
| UC-POST-01-P3 | POST /api/posts | R-origin + R-input + S3(저장 시점) + S5 커밋 | category, title, body | data{id} + 저장 사실(알린 값 두 개) | 201 |
| UC-POST-02-P1 | GET /api/posts/{id} | R-input + S3 | id | data = 현재 값 + actions(FR-PERM-06) | 200 |
| UC-POST-02-P2 | API 경계 없음(입력 중단점) | — | 없음. 세 항목 값이 P3 요청 필드가 된다 | — | — |
| UC-POST-02-P3 | PUT /api/posts/{id} | R-origin + R-input + S3(수정 후 카테고리) + S5 커밋 | id + category, title, body(전체 포함) | data{id, changed: true} | 200 |
| UC-POST-03-P1 | API 경계 없음(확인 선택) | — | 없음. 확인 선택값이 P2 요청 필드가 된다 | — | — |
| UC-POST-03-P2 | DELETE /api/posts/{id} | R-origin + R-input + S3(확정 시점) + S5 커밋 | id + confirm | data{id, deleted: true} | 200 |
| UC-ADM-01-P1 | GET /api/admin/categories | R-input + S3 | 없음 | data.rows = 관리 제시(현재 트리 + 이름·쓰기 권한) | 200 |
| UC-ADM-01-P2 | POST /api/admin/categories | R-origin + R-input + S3 + S4 커밋 | parent, name, min_role | data{id} | 201 |
| UC-ADM-01-P3 | PUT /api/admin/categories/{id} | R-origin + R-input + S3 + S4 커밋 | id + name, min_role, sort_order(전체 포함) | data{id, sort_order}(새 자리 번호) | 200 |
| UC-ADM-01-P4 | DELETE /api/admin/categories/{id} | R-origin + R-input + S3 + S4 조건 판정 + S4/S5 참조 + 커밋 | id | data{id, deleted: true} | 200 |
| UC-ADM-01-P5 | 설치 시 스크립트 | R 없음(R14) | HTTP 요청 필드 없음. 실행 값 | 실행 사실(5개 확정). HTTP 응답이 없다 | 실행 종료 상태 |
| UC-ADM-02-P1 | GET /api/admin/categories/{id}/posts-move | R-input + S3 + S4/S5 집계 | id | data{id, count}(선택 범위 + 레코드 수. 개별 글 행 없음) | 200 |
| UC-ADM-02-P2 | POST /api/admin/categories/{id}/move | R-origin + R-input + S3 + S5 커밋 | id + target | data{moved_count}(FR-CAT-06 알린 수) | 200 |
| UC-ADM-03-P1 | GET /api/posts/{id} | R-input + S3 | id | data = 글 상세 + actions(재분류 동작) + 현재 카테고리 | 200 |
| UC-ADM-03-P2 | PUT /api/admin/posts/{id}/category | R-origin + R-input + S3 + S5 커밋 | id + target | data{id, category}(바뀐 카테고리) | 200 |
| UC-ADM-04-P1 | GET /api/admin/members | R-input + S3 + S1 | q, field | data.rows = FR-ADM-01 다섯 항목 + actions | 200 |
| UC-ADM-04-P2 | PUT /api/admin/members/{id}/role | R-origin + R-input + S3 + S1 판정 + S1 커밋 | id + role | data{id, role, applied_from}(바뀐 역할과 적용 시점) | 200 |
| UC-ADM-04-P3 | PUT /api/admin/members/{id}/status | R-origin + R-input + S3 + S1 판정 + S1·S2 커밋 | id + status | data{id, status, invalidated_count}(무효 처리 사실) | 200 |
| UC-ADM-05-P1 | 설치 시 스크립트(환경 변수) | R 없음(R14) | HTTP 요청 필드 없음. 설정 값(email, password, 값 출처) | 실행 사실 + 실행 종료 상태. HTTP 응답이 없다 | 실행 종료 상태 |

실행 중단점 두 행: HTTP 경계가 없다. 알린 값은 실행 종료 상태와 운영 기록으로 나간다(home WBS-2.13). 두 실행 단위를 합치지 않는다(WBS-2.6 R14) → 실행 안에서 각 중단점의 트랜잭션 하나가 그대로 남는다(순서: UC-ADM-01-P5 → UC-ADM-05-P1. 두 유스케이스 사이에 의존 값이 없고 순서는 출력 기준만 정한다).

한 endpoint가 여러 중단점을 받는 자리: `POST /api/login`(P2 실패 경로·P3 성공 경로), `GET /api/search`(P1·P2·P3), `GET /api/posts/{id}`(UC-READ-01-P3·UC-SEARCH-01-P4·UC-POST-02-P1·UC-ADM-03-P1). 행 34개에서 서로 다른 후보 값은 28개다(경계 없음 3개 + 설치 실행 2개 + HTTP 경로 값 23개). HTTP endpoint(method+path)로 읽으면 21개다 — POST /api/login 두 행이 같은 endpoint이고 `?writable=1`은 GET /api/categories의 제시 모드 flag다. 행을 합치지 않는 이유는 테스트 경계와 판단 순서가 중단점 단위(NFR-QA-01, WBS-2.6)이기 때문이다 — endpoint는 실행 자리이고 중단점은 확인 자리다.

## 3. Payload ↔ 요청 필드

규칙: Payload 항 열(유스케이스 §3)에서 **요청 필드**는 액터가 작성·선택해서 서버에 도달하는 값만이다. 값 잘라내기가 없고 변환이 없다(결정 기록) → 요청 필드는 요청 값 그대로 R-input에 도달한다. 서버가 정하는 값(자격, 판정, 저장 값, 확인 기준)은 요청 필드가 아니라 판정 값이나 저장 값이다. 요청 필드 개수 = 확인 대상.

열: `UC | Payload 항 | 요청 필드 | 전달 위치 | 대응`. `없음`은 요청 필드가 아니라는 뜻이다.

정리(§18로 표 행에서 파생된 값과 대조한다):

| UC | Payload 항 | 요청 필드 |
|---|---|---|
| UC-MEM-01 | 5 | 3 |
| UC-AUT-01 | 8 | 2 |
| UC-AUT-02 | 5 | 0 |
| UC-READ-01 | 12 | 3 |
| UC-SEARCH-01 | 17 | 7 |
| UC-POST-01 | 15 | 3 |
| UC-POST-02 | 16 | 4 |
| UC-POST-03 | 13 | 2 |
| UC-ADM-01 | 17 | 5 |
| UC-ADM-02 | 16 | 2 |
| UC-ADM-03 | 18 | 2 |
| UC-ADM-04 | 23 | 5 |
| UC-ADM-05 | 17 | 0 |
| 합계 | 182 | 38 |

UC-ADM-01의 `작업 종류 선택값`은 요청 필드가 아니라 메서드 자리에서 값이 된다(만들기·바꾸기·삭제를 같은 endpoint의 본문 필드로 합치지 않는다). UC-ADM-05는 HTTP 요청 필드가 0개다(실행 값).

| UC | Payload 항 | 요청 필드 | 위치 | 대응 |
|---|---|---|---|---|
| UC-MEM-01 | 이메일 | email | 본문 | P2. 필드 필수 |
| UC-MEM-01 | 비밀번호(입력값) | password | 본문 | P2. 처리 전 값 |
| UC-MEM-01 | 표시 이름 | display_name | 본문 | P2. 필드 필수 |
| UC-MEM-01 | 요청 출처 증명값 | 없음 | 헤더 Origin | 확인 값(브라우저가 보낸다) |
| UC-MEM-01 | 로그인 상태 식별값 | 없음 | 응답 쿠키 | P2 커밋 값. 요청 필드가 아니다 |
| UC-AUT-01 | 이메일 | email | 본문 | P2·P3. 필드 필수 |
| UC-AUT-01 | 비밀번호(입력값) | password | 본문 | P2·P3. 필드 필수 |
| UC-AUT-01 | 접속지 | 없음 | 서버 계산(연결 값) | FR-AUTH-05 열쇠 값. 액터가 작성하지 않는다 |
| UC-AUT-01 | 시도 결과 | 없음 | 저장 값 | P2 커밋 값 |
| UC-AUT-01 | 요청 출처 증명값 | 없음 | 헤더 Origin | P3 확인 값(P2는 적용 아님 — 결정 기록) |
| UC-AUT-01 | 로그인 상태 식별값 | 없음 | 응답 쿠키 | P3 커밋 값 |
| UC-AUT-01 | 로그인 상태 유지 기간 | 없음 | 고정 값(7일) | 요청 필드가 아니다 |
| UC-AUT-01 | 거부 남은 시각 | 없음 | 응답 data.retry_after | 확인 기준 값 |
| UC-AUT-02 | 로그인 상태 식별값 | 없음 | 요청 쿠키 | 무효 기준 값. 쿠키 값은 요청 필드로 세지 않는다 |
| UC-AUT-02 | 요청 주체 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-AUT-02 | 요청 출처 증명값 | 없음 | 헤더 Origin | 확인 값 |
| UC-AUT-02 | 무효 시각 | 없음 | 저장 시각(표시 S7) | 요청 필드가 아니다 |
| UC-AUT-02 | 처리 결과 | 없음 | 응답 data | 알린 값 |
| UC-READ-01 | 카테고리 선택값 | category | 조회(P2) | P1은 선택(메뉴) → P1 요청 필드 없음 |
| UC-READ-01 | 상위 포함 범위 | 없음 | 서버 판정 | 선택 값에서 계산 |
| UC-READ-01 | 페이지 번호 | page | 조회(P2) | 선택 필드. 기본 1 |
| UC-READ-01 | 페이지 크기 | 없음 | 고정 20 | 요구사항 고정 값(FR-POST-01). 액터가 고르지 않는다 |
| UC-READ-01 | 정렬 | 없음 | 고정 최신순 | 선택 수단이 없다 |
| UC-READ-01 | 글 식별값 | id | 경로(P3) | 필드 |
| UC-READ-01 | 요청 주체 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-READ-01 | 글 소유권 | 없음 | 서버 판정 | actions 값 |
| UC-READ-01 | 삭제 표시 | 없음 | 저장 값·판정 기준 | actions에서 '없음' |
| UC-READ-01 | 표시 시각 기준 | 없음 | 응답 형식(instants) | 표시는 S7 |
| UC-READ-01 | 결과 계보(전체 글 수·전체 페이지 수) | 없음 | 응답 data.counts | 알린 값 |
| UC-READ-01 | 응답 확인 기준(300ms) | 없음 | 확인 기준 | WBS-2.11 home |
| UC-SEARCH-01 | 검색어 | q | 조회 | 필드 필수 |
| UC-SEARCH-01 | 단어 목록 | 없음 | 서버 계산 | q에서 나눈다 |
| UC-SEARCH-01 | 검색 대상 | target | 조회 | 선택 필드. 값 집합 title_body, title, author |
| UC-SEARCH-01 | 카테고리 선택값 | category | 조회 | 선택 필드. 비우면 필터 없음 |
| UC-SEARCH-01 | 기간 시작일 | from | 조회 | 선택 필드. KST 날짜 값(YYYY-MM-DD) |
| UC-SEARCH-01 | 기간 종료일 | to | 조회 | 선택 필드. KST 날짜 값 |
| UC-SEARCH-01 | 정렬 | sort | 조회 | 선택 필드. 값 집합 recent, relevance |
| UC-SEARCH-01 | 관련도 | 없음 | 커밋 밖 계산 | 응답 data.rows.relevance |
| UC-SEARCH-01 | 페이지 번호 | page | 조회 | 선택 필드. 주소 값(FR-SRCH-07) |
| UC-SEARCH-01 | 페이지 크기 | 없음 | 고정 20 | 목록 기준과 같다 |
| UC-SEARCH-01 | 발췌 기준 | 없음 | 응답 data.rows.excerpt | S6 계산(WBS-2.10) |
| UC-SEARCH-01 | 강조 표시 기준 | 없음 | 응답 data.rows.match_ranges | ranges로 준다(HTML로 만들지 않는다 — NFR-SEC-04) |
| UC-SEARCH-01 | 요청 주체 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-SEARCH-01 | 글 소유권 | 없음 | 서버 판정 | actions 값 |
| UC-SEARCH-01 | 결과 계보(전체 결과 수·전체 페이지 수) | 없음 | 응답 data.counts | 알린 값 |
| UC-SEARCH-01 | 주소 조건 집합 | 없음 | 조회 파라미터 전체 | 같은 값 집합이 주소다(FR-SRCH-07) |
| UC-SEARCH-01 | 응답 확인 기준(300ms) | 없음 | 확인 기준 | WBS-2.11 home |
| UC-POST-01 | 카테고리 선택값 | category | 본문(P3) | P1은 선택 → P1 필드 없음 |
| UC-POST-01 | 제목 | title | 본문(P3) | 필드 |
| UC-POST-01 | 본문 | body | 본문(P3) | 필드. Markdown 원문 |
| UC-POST-01 | 편집 모드 | 없음 | 편집 상태 | 요청 필드가 아니다(저장 값 기준에 영향 없음) |
| UC-POST-01 | 빈 값 판정 | 없음 | 서버 판정 | R-input |
| UC-POST-01 | 이미지 값 처리 | 없음 | 서버 처리 | 파일 파트가 오면 415(FR-POST-09) |
| UC-POST-01 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-POST-01 | 카테고리 쓰기 권한 | 없음 | 서버 판정 | 제시와 저장 시점 분리 |
| UC-POST-01 | 요청 출처 | 없음 | 헤더 Origin | P3만 적용 |
| UC-POST-01 | 저장 트랜잭션 단위 | 없음 | 커밋 경계 | P3 |
| UC-POST-01 | 글 식별값 | 없음 | 응답 data.id | 커밋으로 만들어지는 값 |
| UC-POST-01 | 작성자(소유자) | 없음 | 저장 값 | 권한 전이의 결과. 표시는 UC-READ-01-P3 |
| UC-POST-01 | 작성일 | 없음 | 저장 값 | 표시 책임 분리 |
| UC-POST-01 | 수정일 | 없음 | 만들지 않음 | UC-POST-02 책임 |
| UC-POST-01 | 저장 사실 알림 기준 | 없음 | 응답 error 규격 | 항목별 이유(NFR-SEC-06) |
| UC-POST-02 | 글 식별값 | id | 경로 | P1·P3 같은 값 |
| UC-POST-02 | 카테고리 선택값 | category | 본문(P3) | 필드 |
| UC-POST-02 | 제목 | title | 본문(P3) | 필드 |
| UC-POST-02 | 본문 | body | 본문(P3) | 필드 |
| UC-POST-02 | 세 항목 전체 포함 | 없음 | 요청 형식 기준 | 빠진 항목은 현재 값으로 유지되지 않는다 → PATCH 없음 |
| UC-POST-02 | 편집 모드 | 없음 | 편집 상태 | 요청 필드가 아니다 |
| UC-POST-02 | 빈 값 판정 | 없음 | 서버 판정 | 값 잘라내기 없음 |
| UC-POST-02 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-POST-02 | 소유자 값(작성자) | 없음 | 서버 판정 | 비교 기준으로 읽는다 |
| UC-POST-02 | 카테고리 쓰기 권한 | 없음 | 서버 판정 | 기준은 수정 후 카테고리 |
| UC-POST-02 | 삭제 표시 | 없음 | 판정 기준 | '없음' 구분 |
| UC-POST-02 | 요청 출처 | 없음 | 헤더 Origin | P3만 적용 |
| UC-POST-02 | 저장 트랜잭션 단위 | 없음 | 커밋 경계 | P3 |
| UC-POST-02 | 수정일 | 없음 | 저장 값 | 같은 커밋에서 갱신. 표시는 UC-READ-01-P3 |
| UC-POST-02 | 작성자·작성일 | 없음 | 바꾸지 않음 | FR-PERM-04 |
| UC-POST-02 | 고친 사실 알림 기준 | 없음 | 응답 규격 | data{id, changed} + 항목별 이유 |
| UC-POST-03 | 글 식별값 | id | 경로 | P2. 필드 |
| UC-POST-03 | 확인 선택값 | confirm | 본문(P2) | 필드. 확인 값이 도달해야 커밋이 실행된다(T12) |
| UC-POST-03 | 삭제 판정 기준 | 없음 | 서버 판정 | 자격과 작성자 값 |
| UC-POST-03 | 소유자 값(작성자) | 없음 | 바꾸지 않음 | 비교 기준으로 읽는다 |
| UC-POST-03 | 카테고리 값 | 없음 | 판정 기준이 아니다 | 그대로 남는다 |
| UC-POST-03 | 삭제 표시 | 없음 | 저장 값 | 커밋 값 하나 |
| UC-POST-03 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 판정 값 |
| UC-POST-03 | 요청 출처 | 없음 | 헤더 Origin | P2만 적용 |
| UC-POST-03 | 저장 트랜잭션 단위 | 없음 | 커밋 경계 | P2 |
| UC-POST-03 | 서버 검사 기준 | 없음 | 응답 error 규격 | 확인 값과 식별값 형식 |
| UC-POST-03 | 값 해석 금지 | 없음 | 확인 기준 | 파라미터 전달(NFR-SEC-05) |
| UC-POST-03 | 확인 창 표시 기준 | 없음 | S7 책임 | 서버로 확인할 수 없는 기준 |
| UC-POST-03 | 삭제자·삭제 시각 | 없음 | 포함하지 않는다 | 요청 필드가 아니다(결정 기록) |
| UC-ADM-01 | 작업 종류 선택값 | 없음 | 메서드 | POST=만들기, PUT=바꾸기, DELETE=삭제. 값이 메서드 자리다 |
| UC-ADM-01 | 상위 카테고리 선택값 | parent | 본문(P2) | 필드. 최상위는 값 null. P3에는 요청에 없는 값(A7) |
| UC-ADM-01 | 카테고리 이름 | name | 본문(P2·P3) | 필드 |
| UC-ADM-01 | 쓰기 권한 선택값 | min_role | 본문(P2·P3) | 필드. 값 집합 member, admin |
| UC-ADM-01 | 순서(자리 번호) 선택값 | sort_order | 본문(P3) | 필드. 만들기는 시스템이 정한다 |
| UC-ADM-01 | 바꿀·삭제할 카테고리 선택값 | id | 경로(P3·P4) | 필드 |
| UC-ADM-01 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 활성 관리자 |
| UC-ADM-01 | 값 검사 기준 | 없음 | 응답 error 규격 | 항목별 이유 |
| UC-ADM-01 | 이름 중복 판정 | 없음 | 서버·저장소 판정 | 같은 상위 범위 |
| UC-ADM-01 | 순서 마지막 자리 | 없음 | 시스템 값 | 요청 필드가 아니다 |
| UC-ADM-01 | 삭제 조건 판정 | 없음 | 서버 판정 | 이유 code |
| UC-ADM-01 | 순서 재번호 | 없음 | 하지 않는다 | — |
| UC-ADM-01 | 요청 출처 | 없음 | 헤더 Origin | P2·P3·P4. P5 적용 없음 |
| UC-ADM-01 | 커밋 단위 | 없음 | 커밋 경계 | P2·P3·P4·P5 |
| UC-ADM-01 | 카테고리 식별값 | 없음 | 응답 data.id | 커밋으로 만들어지는 값 |
| UC-ADM-01 | 초기 확정 값 | 없음 | 요구 기준 | 실행 값(WBS-2.13 home) |
| UC-ADM-01 | 표시 기준 | 없음 | S7 책임 | API 본문에 문구가 없다 |
| UC-ADM-02 | 옮길 카테고리 선택값 | id | 경로(P1·P2) | 필드. API 경로 값과 1:1 |
| UC-ADM-02 | 대상 카테고리 선택값 | target | 본문(P2) | 필드. 같으면 거부 |
| UC-ADM-02 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 활성 관리자 |
| UC-ADM-02 | 선택 범위 판정 | 없음 | 서버 판정 | 제시 범위 |
| UC-ADM-02 | 옮길 레코드 집합 | 없음 | 확정 시점 계산 | 커밋 값이 아니다 |
| UC-ADM-02 | 옮긴 글 수 | 없음 | 응답 data.moved_count | 알린 수 = 바뀐 행 수 |
| UC-ADM-02 | 조회 시점 집계 수 | 없음 | 응답 data.count | 저장되지 않는다 |
| UC-ADM-02 | 카테고리 값 외 필드 | 없음 | 확인 기준 | 그대로 |
| UC-ADM-02 | 값 검사 기준 | 없음 | 응답 error 규격 | 두 값 |
| UC-ADM-02 | 확인 선택값 | 없음 | 없음 | 요구되지 않았다 |
| UC-ADM-02 | 요청 출처 | 없음 | 헤더 Origin | P2만 적용 |
| UC-ADM-02 | 커밋 단위 | 없음 | 커밋 경계 | P2(N건) |
| UC-ADM-02 | 테스트 경계 | 없음 | WBS-3.1 | P1 제시·P2 저장 |
| UC-ADM-02 | 쓰기 권한 값 | 없음 | 참조 | 판정 기준이 아니다 |
| UC-ADM-02 | 처리 시간 경계 | 없음 | 확인 기준 | P1 집계만 |
| UC-ADM-02 | 표시 기준 | 없음 | S7 책임 | — |
| UC-ADM-03 | 글 레코드 식별값 | id | 경로(P1·P2) | 필드. API 경로 값과 1:1 |
| UC-ADM-03 | 대상 카테고리 선택값 | target | 본문(P2) | 필드. 같으면 거부 |
| UC-ADM-03 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 활성 관리자 |
| UC-ADM-03 | 선택 범위 판정(글) | 없음 | 서버 판정 | 삭제 표시 제외 |
| UC-ADM-03 | 선택 범위 판정(카테고리) | 없음 | 서버 판정 | 현재 카테고리 제외 |
| UC-ADM-03 | 현재 카테고리 값(조회 시점) | 없음 | 응답 data | 확정 시점과 맞추지 않는다 |
| UC-ADM-03 | 확정 시점 판정 | 없음 | 확인 기준 | 커밋 직전 값 |
| UC-ADM-03 | 바뀐 저장 값 | 없음 | 저장 값 + 응답 data.category | 한 열 |
| UC-ADM-03 | 불변 필드 | 없음 | 확인 기준 | 트리거 마지막 층 |
| UC-ADM-03 | 값 검사 기준 | 없음 | 응답 error 규격 | 값 두 개 |
| UC-ADM-03 | 확인 선택값 | 없음 | 없음 | 요구되지 않았다 |
| UC-ADM-03 | 요청 출처 | 없음 | 헤더 Origin | P2만 적용 |
| UC-ADM-03 | 커밋 단위 | 없음 | 커밋 경계 | P2 |
| UC-ADM-03 | 테스트 경계 | 없음 | WBS-3.1 | P1 제시·P2 저장 |
| UC-ADM-03 | 쓰기 권한 값 | 없음 | 참조 | 판정 기준이 아니다 |
| UC-ADM-03 | 표시 책임 | 없음 | UC-READ-01·UC-SEARCH-01 | API data는 저장 값 |
| UC-ADM-03 | 처리 시간 경계 | 없음 | 적용하지 않는다 | — |
| UC-ADM-03 | 표시 기준 | 없음 | S7 책임 | — |
| UC-ADM-04 | 검색어 | q | 조회(P1) | 선택 필드. 비우면 필터 없음 |
| UC-ADM-04 | 검색 대상 필드 선택값 | field | 조회(P1) | 필드. 값 집합 all, email, display_name |
| UC-ADM-04 | 결과 행 표시 항목 | 없음 | 응답 data.rows | FR-ADM-01 다섯 항목 |
| UC-ADM-04 | 가입일 표시 기준 | 없음 | 응답 형식(instants) | 표시는 S7 |
| UC-ADM-04 | 대상 회원 레코드 식별값 | id | 경로(P2·P3) | 필드. API 경로 값과 1:1 |
| UC-ADM-04 | 새 역할 선택값 | role | 본문(P2) | 필드. 같으면 거부 |
| UC-ADM-04 | 새 상태 선택값 | status | 본문(P3) | 필드. 같으면 거부 |
| UC-ADM-04 | 요청 주체 자격 | 없음 | 쿠키에서 해석 | 역할·상태 두 값 |
| UC-ADM-04 | 요청 주체와 대상의 동일 여부 | 없음 | 서버 판정 | 자기 계정 규칙 |
| UC-ADM-04 | 활성 관리자 수(확정 시점) | 없음 | 커밋 안 판정 | 확인 기준 |
| UC-ADM-04 | 같은 값 판정 | 없음 | 커밋 앞 판정 | 거부 |
| UC-ADM-04 | 판단 순서 | 없음 | WBS-2.8 home | 응답 code 순서 |
| UC-ADM-04 | 적용 시점 | 없음 | 응답 data.applied_from | FR-ADM-02 |
| UC-ADM-04 | 무효 처리 범위 | 없음 | 응답 data.invalidated_count | 0건일 수 있다 |
| UC-ADM-04 | 그 회원의 글 | 없음 | 바꾸지 않는다 | S5 비참여 |
| UC-ADM-04 | 불변 필드(P2) | 없음 | 확인 기준 | — |
| UC-ADM-04 | 값 검사 기준 | 없음 | 응답 error 규격 | — |
| UC-ADM-04 | 확인 선택값 | 없음 | 없음 | 요구되지 않았다 |
| UC-ADM-04 | 요청 출처 | 없음 | 헤더 Origin | P2·P3. P1 적용 없음 |
| UC-ADM-04 | 커밋 단위 | 없음 | 커밋 경계 | P2, P3 분리 |
| UC-ADM-04 | 테스트 경계 | 없음 | WBS-3.1 | P1·P2·P3 |
| UC-ADM-04 | 처리 시간 경계 | 없음 | 적용하지 않는다 | NFR-PERF-01 확인 대상은 목록·검색(UC-SEARCH-01·UC-READ-01). 회원 검색과 값 두 개 변경은 적용 대상이 아니다 |
| UC-ADM-04 | 표시 기준 | 없음 | S7 책임 | — |
| UC-ADM-05 | 이메일 값 | 없음 | 설정 값(실행) | HTTP 요청 필드가 없다 |
| UC-ADM-05 | 비밀번호 값 | 없음 | 설정 값(실행) | 파일에 적지 않는다(AGENTS 규칙) |
| UC-ADM-05 | 값 출처 | 없음 | 설정 파일 또는 환경 변수 | 형식 home WBS-2.13 |
| UC-ADM-05 | 솔트 값 | 없음 | 시스템 생성 | NFR-SEC-01 |
| UC-ADM-05 | 처리한 비밀번호 값 | 없음 | 저장 값 | 커밋 값 |
| UC-ADM-05 | 역할 값 | 없음 | 요구사항 값 | 선택 수단이 없다 |
| UC-ADM-05 | 상태 값 | 없음 | 요구사항 값 | — |
| UC-ADM-05 | 판정 기준 값 ① | 없음 | 서버 판정 | FR-ADM-04 |
| UC-ADM-05 | 판정 기준 값 ② | 없음 | 서버 판정 | FR-AUTH-01 저장 기준 |
| UC-ADM-05 | 저장 질의 해석 금지 | 없음 | 확인 기준 | 파라미터만 |
| UC-ADM-05 | 커밋 단위 | 없음 | 커밋 경계 | P1 |
| UC-ADM-05 | 요청 출처 | 없음 | 적용하지 않는다 | 화면 요청이 아니다(R14) |
| UC-ADM-05 | 실행 사실 | 없음 | 실행 출력 | HTTP 응답이 없다 |
| UC-ADM-05 | 실행 종료 상태 | 없음 | 실행 출력 | home WBS-2.13 |
| UC-ADM-05 | 포함하지 않는 항목 | 없음 | 포함하지 않는다 | 표시 이름·실행 시각·로그인 상태 |
| UC-ADM-05 | 외부 전송 | 없음 | 없다 | NFR-SEC-07 |
| UC-ADM-05 | 테스트 경계 | 없음 | WBS-3.1 | P1 저장 상태 |

## 4. 응답 본문 규격

1. **성공**: `{"data": …}`. **거부**: `{"error": {"partition": …, "code": …, "errors": [{"field": …, "code": …}]}}`.
2. 응답 본문에는 **문구가 없다**. 값과 code만 준다. 한국어 문구와 한국 시간 표시는 화면(S7)이 만든다(NFR-UX-01 home WBS-2.12). 근거: 표시 책임과 실행 책임 분리(결정 기록) — 서버 본문을 한국어 문구로 주면 같은 문구를 두 곳에서 만들게 되고, 확인 기준(NFR-SEC-06의 '어느 항목 왜 틀렸는지')이 항목 값이 아니라 문자열로 흔들린다.
3. `error.errors[].field`는 §3의 요청 필드 이름과 같은 이름이어야 한다(항목별 이유의 기준 값).
4. `error.partition`은 구분 값만 담는다: `login_required`, `forbidden`, `not_found`. 구분 아닌 실패(형식·범위·중복·같은 값·조건·출처)는 `partition`이 null이고 `code`로 구분한다(§5).
5. 시각 값은 instants(ISO 8601 UTC). `null`은 값이 없는 상태다(예: 수정하지 않은 글).
6. 강조는 HTML로 주지 않는다. `match_ranges`(발췌 안에서 같은 부분의 시작·길이)로 준다 → NFR-SEC-04 확인 기준이 응답 생성에 기대지 않는다.

| data 자리 | 형태 | 요구사항 ID | 확인 유스케이스 |
|---|---|---|---|
| form 기준 | rules[{field, required, min, max, blank_rule}] | NFR-SEC-06, FR-POST-07, FR-AUTH-01 | UC-MEM-01-P1, UC-AUT-01-P1 |
| 카테고리 트리 | 행(id, name, parent_id, sort_order, min_role, actions). 같은 상위 안에서 순서대로 | FR-CAT-01 | UC-READ-01-P1, UC-POST-01-P1 |
| 글 목록 | 행(id, title, category, author, created_at, actions) + counts | FR-POST-01 | UC-READ-01-P2 |
| 글 상세 | id, title, category, author, created_at, updated_at(null), body(원문), actions | FR-POST-02 | UC-READ-01-P3, UC-SEARCH-01-P4, UC-POST-02-P1 |
| 검색 결과 | 행(id, title, excerpt, match_ranges, author, category, created_at, relevance, actions) + counts | FR-SRCH-02·03·05·06·08 | UC-SEARCH-01-P2 |
| 검색 옵션 제시 | options(검색 대상 세 값, 정렬 두 값) | FR-SRCH-01, FR-SRCH-05 | UC-SEARCH-01-P1 |
| 회원 목록 | 행(id, email, display_name, role, status, created_at, actions) | FR-ADM-01 | UC-ADM-04-P1 |
| 알린 값 자리 | count(FR-CAT-06 조회 시점), moved_count(확정 시점), invalidated_count, category, role, status | FR-CAT-06, FR-ADM-02, FR-ADM-03 | UC-ADM-02, UC-ADM-03, UC-ADM-04 |
| 계보 | counts(total_rows, total_pages, page). 0건은 0 | FR-POST-01, FR-SRCH-07 | UC-READ-01-P2, UC-SEARCH-01-P3 |
| 실행 사실 | HTTP 응답이 없다. 실행 출력으로 알린다 | FR-ADM-05 | UC-ADM-05-P1, UC-ADM-01-P5 |

`actions` 값 집합(권한 규칙표의 동작 행과 1:1): `view`, `write`, `update`, `delete`, `reclassify`, `move`, `category_manage`, `member_manage`. 값이 어디에서 결정되는가는 WBS-2.8 home이고, 이 문서가 정하는 것은 응답 자리와 값 이름이다. 화면은 이 값을 표시만 한다(FR-PERM-06).

## 5. 응답 구분 세 칸 ↔ HTTP 코드(home)

권한 규칙표 아래 설명의 세 구분은 S3 판단 값이다. HTTP 대응:

| 구분 | 의미 | HTTP | partition 값 | code |
|---|---|---|---|---|
| 로그인 필요 | 비회원, 비활성 계정, 로그인 상태 없음·만료 | 401 | `login_required` | `credentials`(FR-AUTH-02: 이메일이 없을 때와 비밀번호가 틀렸을 때 같은 code. 확인 기준이 응답에서 구분 가능성을 늘리지 않는다), `inactive_account`(FR-AUTH-02가 별도로 알릴 것을 요구한다), `expired` |
| 권한 없음 | 로그인했지만 규칙표 칸이 X. FR-ADM-04의 자기 계정 조건도 이 구분(UC-ADM-04 A13의 판단 값) | 403 | `forbidden` | `rule`, `self_account` |
| 없음 | 없거나 삭제된 레코드(글·카테고리·회원) | 404 | `not_found` | `record` |

구분은 판정 결과에만 쓴다. R 확인 실패와 저장 상태 충돌은 구분이 아니다:

| 실패 유형 | HTTP | code | 근거 |
|---|---|---|---|
| 형식·길이·빈 값·빠진 값·요청에 없는 값 | 400 | `form`, `length`, `empty`, `missing_field`, `unexpected_field` | NFR-SEC-06, FR-POST-07, UC-ADM-01 A6·A7, UC-ADM-02 A5·A6 |
| 선택 범위 밖(페이지 번호, 자리 번호) | 400 | `out_of_range` | UC-READ-01 A2(권한 판정이 아니다), UC-ADM-01 A8 |
| 확인 선택값 없음·허용값 밖 | 400 | `confirm_required` | FR-POST-06, UC-POST-03 A5 |
| 검색어 없음·기호로만 | 400 | `no_term`, `no_content_text` | UC-SEARCH-01 A1·A2(0건과 다른 결과) |
| 계층 2단계 밖(하위의 하위) | 400 | `parent_depth` | FR-CAT-02, UC-ADM-01 A5 |
| 다른 출처의 변경 요청 | 403 | `origin`(partition은 null) | NFR-SEC-03, 대안: 400 → 이유를 형식 오류로 오해한다 |
| 같은 값(변경 없음)·같은 카테고리 | 409 | `no_change` | R5. 형식과 길이는 맞는다 → 형식 오류가 아니다. 저장 상태 충돌 |
| 이름 중복(deferrable 확인은 커밋 끝) | 409 | `duplicate_name` | FR-CAT-02·03, R3 |
| 이메일 레코드 존재(저장 기준) | 409 | `duplicate_email` | FR-AUTH-01, UC-MEM-01 A2·A3. 설치 실행에서 같은 code로 나간다(WBS-2.13 §4 — HTTP 응답이 없으면 code 값이 화면 표와 표시되지 않는다) |
| 삭제 조건 불충족 | 409 | `condition_not_met`(code 상세 `has_children`, `has_posts`) | FR-CAT-05, UC-ADM-01 A11 |
| 마지막 활성 관리자 방어(수 판정) | 409 | `last_admin` | FR-ADM-04, UC-ADM-04 A7·A12. 자기 계정 조건은 구분 '권한 없음'이므로 403 |
| 로그인 시도 제한 도달 | 429 | `rate_limited` + data.retry_after | FR-AUTH-05. 거부는 기록하지 않는다(T8) |
| 요청 미디어 형식(파일 파트) | 415 | `media_type` | FR-POST-09, 파서 없음(WBS-2.4) |
| 요청 본문 한도 초과 | 413 | `too_large` | §1. 값 길이 기준(400)보다 한도를 크게 두어 항목별 이유 확인이 먼저 실행된다 |
| 저장소·질의 실패(커밋 앞 확인 통과 후) | 500 | `storage` | A9 계열. 원인은 운영 기록. '글이 없다'로 알리지 않는다(R13) |

커밋 성공 코드: INSERT로 값이 만들어지는 중단점 = 201(UC-MEM-01-P2, UC-POST-01-P3, UC-ADM-01-P2). 값을 바꾸는 커밋과 알린 값이 있는 커밋 = 200. 구분이나 code로 끝난 요청은 커밋 실행이 없다(R2·R5) → 저장 상태가 변하지 않는다(T13a, T12).

## 6. 요구사항 ID별 이 문서의 책임

| ID | 이 문서가 정한 것 |
|---|---|
| NFR-SEC-06 | 요청 필드 정의(§3)와 항목별 이유 자리(`error.errors[]`). field 이름은 요청 필드 이름과 같다. 값 잘라내기 없음 → 확인이 값 변환을 만들지 않는다 |
| NFR-SEC-03 | 변경 요청만 Origin으로 확인한다. GET과 설치 실행에는 적용하지 않는다. code `origin` |
| NFR-UX-01 | API 본문에는 문구가 없다(§4 2항). 한국어 문구와 한국 시간 표시는 WBS-2.12 home. instants으로 준다 |
| FR-PERM-06 | 세 응답 구분의 HTTP 코드(home)와 `actions` 자리. 화면이 표시만 하는 값과 서버가 따로 검사하는 값이 같은 응답 규격에서 분리된다 |
| FR-CAT-01 | 트리 제시 자리(FR-CAT-01)와 같은 상위 순서. UC-READ-01-P1과 UC-ADM-01-P1은 제시 범위가 달라 행을 합치지 않는다 |
| FR-CAT-02 | POST /api/admin/categories. 계층 밖과 이름 중복 code |
| FR-CAT-03 | PUT은 세 값 전체(name, min_role, sort_order). 빠진 값은 현재 값으로 유지되지 않는다 |
| FR-CAT-04 | 순서는 요청 필드 `sort_order`. 범위 n은 요청 시점 값 |
| FR-CAT-05 | DELETE와 조건 판정 code. 삭제된 카테고리를 선택 값으로 쓸 수 없다(구분 없음) |
| FR-CAT-06 | 옮기기 두 자리(집계 제시 + 확정 수). 선택 값 두 개만 요청 필드다(글 개별 선택은 처리하지 않는다) |
| FR-POST-01 | 목록 자리: 페이지 필드 `page`, 페이지 크기는 고정(요청 필드가 아니다), 정렬 고정, 계보 자리 |
| FR-POST-02 | 글 상세 자리. '없음' 구분의 HTTP 코드 |
| FR-POST-03 | POST /api/posts 요청 필드 세 개. 쓰기 권한이 없는 카테고리 값은 직접 요청에서 거부된다 |
| FR-POST-05 | PUT 전체 항목 기준. PATCH를 두지 않는다(빠진 항목이 현재 값으로 유지되지 않는다) |
| FR-POST-06 | DELETE와 확인 값 자리. 확인 값은 본문으로 준다(조회 파라미터에 두면 뒤로 가기와 공유 주소로 삭제 요청이 재현된다 — 대안 거부) |
| FR-POST-07 | 길이·빈 값 code. 본문 한도는 길이 기준보다 크게 두어 R-input 확인이 먼저 실행된다 |
| FR-SRCH-01 | `q`와 `target`(세 값)과 옵션 제시 자리 |
| FR-SRCH-07 | 조회 파라미터 key 이름 집합(q, target, category, from, to, sort, page)이 주소 규범이다. 같은 키로 같은 결과를 다시 읽는다 |
| FR-ADM-01 | 회원 목록 자리 다섯 항목과 조회 필드(q, field) |
| FR-ADM-02 | PUT role + data.applied_from(다음 요청부터 적용 — 다른 트랜잭션) |
| FR-ADM-03 | PUT status + data.invalidated_count. 무효 0건이어도 커밋은 실행된다 |
| FR-ADM-04 | 방어 판정 code(409)와 자기 계정 구분(403)을 나누어 적는다 |
| FR-ADM-05 | HTTP 경계가 없다. 실행 값과 실행 출력으로 처리한다(home WBS-2.13) |

## 7. 확인

```bash
bash tools/verify-trace.sh            # §10(관련 ID) + §18(API 행 34개 + Payload 항 182개)
for id in $(grep -oE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' docs/usecase/README.md | sed 's/^| //'); do
  cand=$(grep "^\| $id |" docs/usecase/README.md | head -1 | awk -F"|" '{gsub(/ /,"",$6); print $6}')
  cand=${cand%%(*}
  row=$(grep "^\| $id |" docs/design/05-api.md | head -1)
  [ -z "$row" ] && { echo "API 행 없음: $id"; continue; }
  if [ "$cand" = "—" ]; then grep -q 'API 경계 없음' <<< "$row" || echo "대조 실패: $id ($cand)";
  else grep -qF "$cand" <<< "$row" || echo "대조 실패: $id ($cand)"; fi
done
grep -cE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+ \|' docs/design/05-api.md   # 34
```

실행 결과는 진행 기록(WBS-2.7 행)에 적는다. 스크립트 §18은 같은 대조를 Payload 항(요청 필드와 요청 필드가 아닌 항)까지 확장한다.

## 8. 남은 의문(다음 작업에서 정한다)

- `actions` 판정 순서와 규칙표 40칸 대응: WBS-2.8 home. 이 문서는 값 이름과 자리만 정한다.
- 쿠키 이름·속성(HttpOnly, SameSite, 만료), 토큰 값과 저장소 요약 값 대응: WBS-2.9 home. 여기서 정한 것은 전달 위치(쿠키, Origin 헤더)뿐.
- 관련도 계산과 발췌·match_ranges 규칙, 기간 경계 계산: WBS-2.10 home.
- 300ms 확인 실행: WBS-2.11 home. API 응답에는 처리 시간 값을 넣지 않는다(확인 기준이 응답 shape에 들어오지 않는다).
- 한국어 문구, code 값과 문구 대응 표, 360px 기준: WBS-2.12 home.
- 설치 실행 명령과 실행 종료 상태 형식, 설정 파일 형식과 값 이름: WBS-2.13 home.
- HTTP 경계에서 실행하는 테스트 배분(중단점 34개 → tests/): WBS-3.1 home. 이 문서가 API 경계 목록을 제공한다.
