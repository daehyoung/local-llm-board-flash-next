# 유스케이스 목록 — 게시판 (Level 0)

진행 기록은 `docs/WBS.md`다(이 문서가 WBS를 대신하던 기간의 기록은 WBS 1단계로 옮겼다).
유스케이스마다 파일 하나가 있고, 이 문서에 도메인 판정 · 액터 · 유스케이스 목록표 · 중단점 목록표 · 요구사항 ID 추적표 · 작성 체크리스트 결과를 적는다.
방법과 양식은 `docs/guide-usecase.md`를 따른다.

## 1. 도메인 판정

- **판정: 업무 엔티티형** → 고전적 유스케이스 + 액터 단일 책임(가이드 §0).
- **이유**: 요구사항이 명사(회원, 카테고리, 게시글)와 이해관계자(비회원, 회원, 관리자, 설치자)로 주어진다. 파이프라인·엔진처럼 동사에서 객체가 나오는 흐름이 없고, 실패 책임도 "누가 고치나"로 나눌 수 있다.
- **시간 액터를 유스케이스로 만들지 않는다**: 7일 유지(FR-AUTH-04)와 15분 시도 제한(FR-AUTH-05)은 액터의 최종 가치가 없다. 해당 유스케이스의 사후 조건과 대안 흐름으로 넣는다.

## 2. 액터 (단일 책임)

| 액터 | 이 액터의 목표(단일 책임) | 이 액터가 하지 않는 일 |
|---|---|---|
| 방문자(비회원) | 글을 찾아 읽는다. 회원 자격을 얻는다. 로그인 상태를 얻는다 | 카테고리·회원 관리. 남의 글 변경 |
| 회원 | 글을 읽고, 쓰기 권한이 있는 카테고리에 글을 쓴다. 자기 글을 고치고 없앤다. 로그인 상태를 종료한다 | 남의 글 고치기. 카테고리 관리. 회원 자격 관리 |
| 소유자(회원의 하위 역할, 글마다 한 명) | 자기 글의 내용과 존재를 결정한다 | 남의 글 내용 결정 — 관리자도 할 수 없다(FR-PERM-02) |
| 관리자 | 카테고리 규칙과 순서를 정한다. 회원의 역할·상태를 관리한다. 남의 글을 재분류·삭제한다 | 남의 글의 제목·본문 수정(FR-PERM-02로 금지) |
| 설치자(시스템 액터) | 환경 변수로 첫 관리자 자격을 확보한다 | 화면 사용 |

**시스템 경계와 실패 책임**: 저장 실패·질의 오류·외부 라이브러리 오류는 개발자·운영자가 고친다(내부 책임). 형식 오류, 중복, 권한 거부는 액터가 고쳐야 한다(재시도). 이 구분은 각 유스케이스의 대안 흐름과 사후 조건에 적는다.

## 3. 유스케이스 목록

| UC ID | 이름(액터의 목표) | 주 액터 | 우선순위 | 최종 가치 | 파일 | 관련 요구사항 ID |
|---|---|---|---|---|---|---|
| UC-MEM-01 | 회원으로 가입해서 회원 자격을 얻는다 | 방문자 | 높음 | 자기가 만든 계정으로 로그인된 상태 | UC-MEM-01.md | FR-AUTH-01, NFR-SEC-01, NFR-SEC-03, NFR-SEC-06 |
| UC-AUT-01 | 로그인해서 로그인 상태를 얻는다 | 방문자 | 높음 | 7일간 유지되는 로그인 상태(실패 기록 포함) | UC-AUT-01.md | FR-AUTH-02, FR-AUTH-04, FR-AUTH-05, NFR-SEC-01, NFR-SEC-02, NFR-SEC-06 |
| UC-AUT-02 | 로그아웃해서 로그인 상태를 종료한다 | 회원 | 중간 | 이 기기에서의 로그인 상태가 서버에서도 없어진 상태 | UC-AUT-02.md | FR-AUTH-03, NFR-SEC-02 |
| UC-READ-01 | 카테고리 목록으로 글을 찾아 읽는다 | 방문자·회원·관리자 | 높음 | 고른 글의 내용(제목·카테고리·작성자·날짜)을 파악한 상태 | UC-READ-01.md | FR-POST-01, FR-POST-02, FR-CAT-01, FR-PERM-01, FR-PERM-06, NFR-PERF-01, NFR-UX-01, NFR-UX-02 |
| UC-SEARCH-01 | 검색어로 글을 찾아 읽고 결과를 주소로 남긴다 | 방문자·회원·관리자 | 높음 | 조건에 맞는 글 목록 + 발췌·강조 + 재현 가능한 주소 | UC-SEARCH-01.md | FR-SRCH-01~08, FR-PERM-01, FR-PERM-06, NFR-PERF-01, NFR-SEC-04, NFR-SEC-05, NFR-UX-01, NFR-UX-02 |
| UC-POST-01 | 권한 있는 카테고리에 글을 쓴다 | 회원·관리자 | 높음 | 저장된 Markdown 원문과 그 글에 대한 소유자 자격 | UC-POST-01.md | FR-POST-03, FR-POST-04, FR-POST-07, FR-POST-08, FR-POST-09, FR-PERM-05, FR-PERM-06, NFR-SEC-04, NFR-SEC-06, NFR-SEC-07 |
| UC-POST-02 | 자기 글을 고친다 | 소유자(회원·관리자) | 높음 | 고쳐진 제목·본문·카테고리와 수정일 | UC-POST-02.md | FR-POST-05, FR-PERM-02, FR-PERM-05, FR-POST-07, FR-POST-08, FR-PERM-06 |
| UC-POST-03 | 글을 삭제해서 목록에서 없앤다 | 소유자·관리자 | 높음 | 글이 모든 목록·검색·상세에서 보이지 않는 상태(기록은 남음) | UC-POST-03.md | FR-POST-06, FR-PERM-03, FR-PERM-06 |
| UC-ADM-01 | 카테고리 트리를 고쳐 규칙을 정한다 | 관리자 | 높음 | 이름·순서·쓰기 권한이 의도대로 정해진 2단계 트리 | UC-ADM-01.md | FR-CAT-01, FR-CAT-02, FR-CAT-03, FR-CAT-04, FR-CAT-05, FR-CAT-07, FR-PERM-06, NFR-SEC-06 |
| UC-ADM-02 | 한 카테고리의 글을 다른 카테고리로 한꺼번에 옮긴다 | 관리자 | 중간 | 옮긴 글 수와 새 카테고리가 알려진 상태 | UC-ADM-02.md | FR-CAT-06 |
| UC-ADM-03 | 남의 글을 올바른 카테고리로 재분류한다 | 관리자 | 중간 | 제목·본문·소유자·수정일이 그대로인 채 카테고리가 바뀐 글 | UC-ADM-03.md | FR-PERM-04, FR-PERM-06 |
| UC-ADM-04 | 회원의 역할과 상태를 바꿔 자격을 관리한다 | 관리자 | 높음 | 대상 회원의 역할·상태가 바뀌고 그 회원의 로그인 상태가 새로 정해진 상태 | UC-ADM-04.md | FR-ADM-01, FR-ADM-02, FR-ADM-03, FR-ADM-04, NFR-UX-01, NFR-UX-02 |
| UC-ADM-05 | 설치할 때 첫 관리자를 만들어 운영 권한을 확보한다 | 설치자 | 높음 | 관리자가 한 명 존재하는 상태 | UC-ADM-05.md | FR-ADM-05, NFR-OPS-01, NFR-SEC-01, C-03 |

## 4. 중단점 목록표

설계(API·DB 트랜잭션·테스트)의 입력. 중단점마다 통합 테스트 하나(NFR-QA-01).

| 중단점 ID | 이름 | 커밋되는 데이터(없으면 조회 전용) | 권한 전이 | API 후보 | 관련 요구사항 ID | 테스트 이름 |
|---|---|---|---|---|---|---|
| UC-MEM-01-P1 | 가입 정보 받기 | 입력(커밋 없음) | — | GET /api/signup | FR-AUTH-01 | UC-MEM-01-P1 |
| UC-MEM-01-P2 | 가입 확정 | 회원 레코드 + 로그인 상태 | 비회원 → 회원 | POST /api/signup | FR-AUTH-01, NFR-SEC-01, NFR-SEC-06 | UC-MEM-01-P2 |
| UC-AUT-01-P1 | 로그인 정보 받기 | 입력 | — | GET /api/login | FR-AUTH-02 | UC-AUT-01-P1 |
| UC-AUT-01-P2 | 실패 판정·기록 | 시도 기록(접속지·이메일·시각), 제한 도달 표시 | — | POST /api/login(실패 경로) | FR-AUTH-02, FR-AUTH-05 | UC-AUT-01-P2 |
| UC-AUT-01-P3 | 로그인 확정 | 로그인 상태(세션) | 비회원 → 회원 | POST /api/login | FR-AUTH-02, FR-AUTH-04, NFR-SEC-02 | UC-AUT-01-P3 |
| UC-AUT-02-P1 | 로그아웃 확정 | 세션 무효 | 회원 → 비회원 | POST /api/logout | FR-AUTH-03, NFR-SEC-02 | UC-AUT-02-P1 |
| UC-READ-01-P1 | 카테고리와 페이지 고르기 | 조회 전용 | — | GET /api/categories | FR-CAT-01, FR-POST-01, NFR-UX-01 | UC-READ-01-P1 |
| UC-READ-01-P2 | 글 목록 확정 | 조회 전용 | — | GET /api/posts | FR-POST-01, NFR-PERF-01, NFR-SEC-04 | UC-READ-01-P2 |
| UC-READ-01-P3 | 글 상세 열람 | 조회 전용 | — | GET /api/posts/{id} | FR-POST-02, FR-PERM-06 | UC-READ-01-P3 |
| UC-SEARCH-01-P1 | 검색 조건 작성·선택 | 입력 | — | GET /api/search | FR-SRCH-01, FR-SRCH-04, FR-SRCH-05, FR-SRCH-07 | UC-SEARCH-01-P1 |
| UC-SEARCH-01-P2 | 검색 실행 | 조회 전용 | — | GET /api/search | FR-SRCH-02, FR-SRCH-03, FR-SRCH-08, NFR-SEC-05, NFR-PERF-01 | UC-SEARCH-01-P2 |
| UC-SEARCH-01-P3 | 결과 열람과 주소 공유 | 조회 전용 | — | GET /api/search | FR-SRCH-06, FR-SRCH-07, NFR-SEC-04 | UC-SEARCH-01-P3 |
| UC-SEARCH-01-P4 | 검색된 글 상세 열람 | 조회 전용 | — | GET /api/posts/{id} | FR-POST-02, FR-PERM-06 | UC-SEARCH-01-P4 |
| UC-POST-01-P1 | 카테고리 고르기 | 조회 전용(선택 가능한 카테고리) | — | GET /api/categories?writable=1 | FR-POST-03, FR-PERM-05, FR-PERM-06 | UC-POST-01-P1 |
| UC-POST-01-P2 | 글 정보 작성 | 입력(WYSIWYG/Markdown 편집) | — | — | FR-POST-04, FR-POST-07, FR-POST-08, FR-POST-09 | UC-POST-01-P2 |
| UC-POST-01-P3 | 글 저장 | 게시글 레코드 | 회원 → 소유자 | POST /api/posts | FR-POST-03, FR-PERM-05, NFR-SEC-06 | UC-POST-01-P3 |
| UC-POST-02-P1 | 글과 소유권 확인 | 조회 전용 | — | GET /api/posts/{id} | FR-PERM-02, FR-PERM-06 | UC-POST-02-P1 |
| UC-POST-02-P2 | 고칠 값 작성 | 입력 | — | — | FR-POST-05, FR-POST-07, FR-POST-08 | UC-POST-02-P2 |
| UC-POST-02-P3 | 글 수정 확정 | 제목·본문·카테고리·수정일 | — | PUT /api/posts/{id} | FR-POST-05, FR-PERM-02, FR-PERM-05 | UC-POST-02-P3 |
| UC-POST-03-P1 | 삭제 확인 | 입력(확인 선택) | — | — | FR-POST-06 | UC-POST-03-P1 |
| UC-POST-03-P2 | 글 삭제 확정 | 삭제 표시(기록은 남긴다) | — | DELETE /api/posts/{id} | FR-POST-06, FR-PERM-03 | UC-POST-03-P2 |
| UC-ADM-01-P1 | 카테고리 정의 작성·선택 | 입력·선택(상위 카테고리, 쓰기 권한) | — | GET /api/admin/categories | FR-CAT-02, FR-PERM-06 | UC-ADM-01-P1 |
| UC-ADM-01-P2 | 카테고리 만들기 확정 | 카테고리 레코드 | — | POST /api/admin/categories | FR-CAT-02, NFR-SEC-06 | UC-ADM-01-P2 |
| UC-ADM-01-P3 | 이름·권한·순서 변경 확정 | 카테고리 속성 | — | PUT /api/admin/categories/{id} | FR-CAT-03, FR-CAT-04 | UC-ADM-01-P3 |
| UC-ADM-01-P4 | 카테고리 삭제 확정 | 카테고리 삭제(조건 충족 시에만) | — | DELETE /api/admin/categories/{id} | FR-CAT-05 | UC-ADM-01-P4 |
| UC-ADM-01-P5 | 초기 카테고리 확정 | 기본 카테고리 5개 | 설치자 → 관리자 | 설치 시 스크립트 | FR-CAT-07 | UC-ADM-01-P5 |
| UC-ADM-02-P1 | 옮길 글과 대상 카테고리 고르기 | 조회 전용·선택 | — | GET /api/admin/categories/{id}/posts-move(선택 범위 + 레코드 수 집계. 개별 글 행은 제시하지 않는다 — FR-POST-06, 결정 기록) | FR-CAT-06 | UC-ADM-02-P1 |
| UC-ADM-02-P2 | 글 한꺼번에 옮기기 확정 | 카테고리 변경 N건 + 옮긴 글 수 | — | POST /api/admin/categories/{id}/move | FR-CAT-06 | UC-ADM-02-P2 |
| UC-ADM-03-P1 | 재분류할 글과 대상 카테고리 고르기(선택 두 개. 카테고리 메뉴 제시에는 새 API 후보를 두지 않는다 — UC-READ-01-P1 참조) | 조회 전용·선택 | — | GET /api/posts/{id}(글 상세·동작 제시) | FR-PERM-04, FR-PERM-06, FR-POST-06(선택 범위 제외) | UC-ADM-03-P1 |
| UC-ADM-03-P2 | 재분류 확정 | 카테고리 1건(다른 필드 그대로) | — | PUT /api/admin/posts/{id}/category | FR-PERM-04 | UC-ADM-03-P2 |
| UC-ADM-04-P1 | 회원 검색 | 조회 전용 | — | GET /api/admin/members | FR-ADM-01, NFR-UX-01 | UC-ADM-04-P1 |
| UC-ADM-04-P2 | 역할 변경 확정 | 역할(최후의 활성 관리자 방어) | 회원 ↔ 관리자 | PUT /api/admin/members/{id}/role | FR-ADM-02, FR-ADM-04 | UC-ADM-04-P2 |
| UC-ADM-04-P3 | 계정 상태 변경 확정 | 상태 + 그 회원의 모든 로그인 상태 무효 | 회원 → 비활성(비회원으로 취급) | PUT /api/admin/members/{id}/status | FR-ADM-03, FR-ADM-04, NFR-SEC-02 | UC-ADM-04-P3 |
| UC-ADM-05-P1 | 첫 관리자 확정 | 관리자 회원 레코드 | 설치자 → 관리자 | 설치 시 스크립트(환경 변수) | FR-ADM-05 | UC-ADM-05-P1 |

## 5. 서브시스템과 협업 패턴

Level 0 경계(블랙박스) 안에서 일하는 서브시스템. Level 1 협업 문서(docs/usecase/collaboration.md)에서 순서·책임 분담·데이터 흐름·비참여 패턴과 격리 검증표를 펼쳤다. 패턴은 참여 서브시스템 수로 계산한다(결정 기록 2026-10-22). 격리 검증의 조합은 이 표의 참여 조합과 그 조합에서 하나를 뺀 조합, 단독 조합을 검사한다.

| 서브시스템 | 책임 |
|---|---|
| S1 회원 | 회원 기록(이메일, 표시 이름, 처리한 비밀번호, 역할, 상태)과 자격 규칙 |
| S2 인증·세션 | 로그인 상태를 만들고 7일간 유지·무효화. 시도 제한 기록 |
| S3 권한 판정 | 요청 시점에 역할·글 소유권·카테고리 쓰기 권한을 판단(FR-PERM-01) |
| S4 카테고리 | 2단계 트리 정의, 이름 중복 규칙, 순서, 카테고리별 쓰기 권한 |
| S5 게시글 | 글 기록과 삭제 표시, 수정일 |
| S6 검색 | Markdown 기호를 걸러 내용만으로 질어를 만들고 관련도와 발췌를 만든다 |
| S7 화면(클라이언트) | 한국어·한국 시간, 작은 화면, 권한에 따른 버튼, 검색어 강조와 URL |
| S8 설치·운영 설정 | 환경 변수로 첫 관리자와 초기 카테고리를 준비한다 |

| UC | 참여 서브시스템 | 패턴 | 비참여 |
|---|---|---|---|
| UC-MEM-01 | S1, S2, S3, S7 | C 삼자 | S4, S5, S6, S8 |
| UC-AUT-01 | S1, S2, S3, S7 | C 삼자 | S4, S5, S6, S8 |
| UC-AUT-02 | S2, S7 | B 양자 | S1, S3, S4, S5, S6, S8 |
| UC-READ-01 | S3, S4, S5, S7 | C 삼자 | S1, S2, S6, S8 |
| UC-SEARCH-01 | S3, S4, S5, S6, S7 | C 삼자 | S1, S2, S8 |
| UC-POST-01 | S3, S4, S5, S7 | C 삼자 | S1, S2(이미 로그인), S6, S8 |
| UC-POST-02 | S3, S4, S5, S7 | C 삼자 | S1, S2, S6, S8 |
| UC-POST-03 | S3, S5, S7 | C 삼자 | S1, S2, S4, S6, S8 |
| UC-ADM-01 | S3, S4, S5(글 존재 확인), S7, S8(P5 설치 시점 확정 값) | C 삼자 | S1, S2, S6 |
| UC-ADM-02 | S3, S4, S5, S7 | C 삼자 | S1, S2, S6, S8 |
| UC-ADM-03 | S3, S4, S5, S7 | C 삼자 | S1, S2, S6, S8 |
| UC-ADM-04 | S1, S2(로그인 상태 무효), S3, S7 | C 삼자 | S4, S5, S6, S8 |
| UC-ADM-05 | S1, S8 | B 양자 | S2, S3, S4, S5, S6, S7 |

## 6. 요구사항 ID 추적표

`테스트` 열은 계획(NFR-QA-01: 테스트 이름에 요구사항 ID를 넣는다). WBS 열은 진행 기록 `docs/WBS.md`의 행을 가리킨다.

| 요구사항 ID | 유스케이스 | WBS(진행 기록) | 테스트 이름(계획) |
|---|---|---|---|
| FR-AUTH-01 | UC-MEM-01 | WBS-1.2 | FR-AUTH-01.test.ts |
| FR-AUTH-02 | UC-AUT-01 | WBS-1.3 | FR-AUTH-02.test.ts |
| FR-AUTH-03 | UC-AUT-02 | WBS-1.4 | FR-AUTH-03.test.ts |
| FR-AUTH-04 | UC-AUT-01 | WBS-1.3 | FR-AUTH-04.test.ts |
| FR-AUTH-05 | UC-AUT-01 | WBS-1.3 | FR-AUTH-05.test.ts |
| FR-PERM-01 | UC-READ-01, UC-POST-01, UC-POST-02, UC-POST-03, UC-ADM-01(카테고리 관리 행의 거부 세 칸을 A1·A2로 펼침), UC-ADM-02(같은 행의 옮기기에서 거부 세 칸을 A1·A2로 펼침), UC-ADM-03(재분류 행의 허용 두 칸과 거부 세 칸을 A1·A2로 펼침), UC-ADM-04(회원 목록·역할·상태 행의 허용 두 칸과 거부 세 칸을 A1·A2로 펼침), UC-AUT-02(비활성 계정을 비회원과 같이 취급 + 응답 구분) | WBS-1.4, WBS-1.5~1.13 | FR-PERM-01.test.ts |
| FR-PERM-02 | UC-POST-02 | WBS-1.8 | FR-PERM-02.test.ts |
| FR-PERM-03 | UC-POST-03 | WBS-1.9 | FR-PERM-03.test.ts |
| FR-PERM-04 | UC-ADM-03 | WBS-1.12 | FR-PERM-04.test.ts |
| FR-PERM-05 | UC-POST-01, UC-POST-02 | WBS-1.7, WBS-1.8 | FR-PERM-05.test.ts |
| FR-PERM-06 | 모든 화면 유스케이스(UC-READ-01, UC-SEARCH-01, UC-POST-01~03, UC-ADM-01~04) | WBS-1.5~1.14 | FR-PERM-06.test.ts |
| FR-CAT-01 | UC-READ-01, UC-SEARCH-01(검색 조건 필터로 트리를 제시), UC-ADM-01(결정 기준으로 트리를 제시. 순서를 정하는 유스케이스) | WBS-1.5, WBS-1.6, WBS-1.10 | FR-CAT-01.test.ts |
| FR-CAT-02 | UC-ADM-01 | WBS-1.10 | FR-CAT-02.test.ts |
| FR-CAT-03 | UC-ADM-01 | WBS-1.10 | FR-CAT-03.test.ts |
| FR-CAT-04 | UC-ADM-01 | WBS-1.10 | FR-CAT-04.test.ts |
| FR-CAT-05 | UC-ADM-01 | WBS-1.10 | FR-CAT-05.test.ts |
| FR-CAT-06 | UC-ADM-02 | WBS-1.11 | FR-CAT-06.test.ts |
| FR-CAT-07 | UC-ADM-01(초기 데이터) | WBS-1.10 | FR-CAT-07.test.ts |
| FR-POST-01 | UC-READ-01, UC-SEARCH-01(검색 결과 페이지 크기를 같이 쓴다) | WBS-1.5, WBS-1.6 | FR-POST-01.test.ts |
| FR-POST-02 | UC-READ-01, UC-SEARCH-01 | WBS-1.5, WBS-1.6 | FR-POST-02.test.ts |
| FR-POST-03 | UC-POST-01 | WBS-1.7 | FR-POST-03.test.ts |
| FR-POST-04 | UC-POST-01, UC-POST-02 | WBS-1.7, WBS-1.8 | FR-POST-04.test.ts |
| FR-POST-05 | UC-POST-02 | WBS-1.8 | FR-POST-05.test.ts |
| FR-POST-06 | UC-POST-03(레코드 보존), UC-READ-01, UC-SEARCH-01(보이지 않는다 책임), UC-POST-02(보이지 않는 글이라 수정 요청은 "없음"), UC-ADM-03(글 선택 범위에서 삭제 표시 레코드 제외 + "없음" 응답) | WBS-1.5, WBS-1.6, WBS-1.8, WBS-1.9, WBS-1.12 | FR-POST-06.test.ts |
| FR-POST-07 | UC-POST-01, UC-POST-02 | WBS-1.7, WBS-1.8 | FR-POST-07.test.ts |
| FR-POST-08 | UC-POST-01, UC-POST-02 | WBS-1.7, WBS-1.8 | FR-POST-08.test.ts |
| FR-POST-09 | UC-POST-01 | WBS-1.7 | FR-POST-09.test.ts |
| FR-SRCH-01 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-01.test.ts |
| FR-SRCH-02 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-02.test.ts |
| FR-SRCH-03 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-03.test.ts |
| FR-SRCH-04 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-04.test.ts |
| FR-SRCH-05 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-05.test.ts |
| FR-SRCH-06 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-06.test.ts |
| FR-SRCH-07 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-07.test.ts |
| FR-SRCH-08 | UC-SEARCH-01 | WBS-1.6 | FR-SRCH-08.test.ts |
| FR-ADM-01 | UC-ADM-04 | WBS-1.13 | FR-ADM-01.test.ts |
| FR-ADM-02 | UC-ADM-04 | WBS-1.13 | FR-ADM-02.test.ts |
| FR-ADM-03 | UC-ADM-04 | WBS-1.13 | FR-ADM-03.test.ts |
| FR-ADM-04 | UC-ADM-04 | WBS-1.13 | FR-ADM-04.test.ts |
| FR-ADM-05 | UC-ADM-05 | WBS-1.14 | FR-ADM-05.test.ts |
| NFR-SEC-01 | UC-MEM-01, UC-AUT-01, UC-ADM-05 | WBS-1.2, WBS-1.3, WBS-1.14 | NFR-SEC-01.test.ts |
| NFR-SEC-02 | UC-AUT-01, UC-AUT-02, UC-ADM-04(P3의 로그인 상태 무효 처리. 알리지 않는 값) | WBS-1.3, WBS-1.4, WBS-1.13 | NFR-SEC-02.test.ts |
| NFR-SEC-03 | 모든 변경 커밋 중단점(단일 커밋 유스케이스의 P1 포함 — UC-AUT-02-P1). 설치 시점 커밋 UC-ADM-01-P5·UC-ADM-05-P1은 요청 출처 값이 없어 적용하지 않는다 | WBS-1.2~1.14 | NFR-SEC-03.test.ts |
| NFR-SEC-04 | UC-READ-01, UC-SEARCH-01, UC-POST-01, UC-POST-02, UC-ADM-01(카테고리 이름 값의 저장 시점 책임), UC-ADM-04(회원 목록 표시 값) | WBS-1.5, WBS-1.6, WBS-1.7, WBS-1.8, WBS-1.10, WBS-1.13 | NFR-SEC-04.test.ts |
| NFR-SEC-05 | UC-SEARCH-01과 모든 저장 질의(UC-ADM-05의 설정 값과 실행 정보 포함) | WBS-1.6, WBS-1.14 | NFR-SEC-05.test.ts |
| NFR-SEC-06 | UC-MEM-01, UC-AUT-01, UC-POST-01, UC-POST-02, UC-POST-03(글 식별값과 확인 선택값을 서버에서 검사), UC-ADM-01, UC-ADM-02(선택값 두 개를 서버에서 검사), UC-ADM-03(글 선택값과 카테고리 선택값 두 개를 서버에서 검사), UC-ADM-04(검색어와 필드 선택값과 요청 값 두 개를 서버에서 검사), UC-SEARCH-01(검색어·기간 선택값을 서버에서 검사), UC-ADM-05(설정 값 두 개의 형식과 길이 검사와 항목별 이유 — 화면 검사가 없는 경로) | WBS-1.2~1.14 | NFR-SEC-06.test.ts |
| NFR-SEC-07 | UC-POST-01(편집기), UC-ADM-05(설정 값과 실행 정보를 외부로 전송하지 않는다. 외부 서비스 의존 없음 — C-03) | WBS-1.7, WBS-1.14 | NFR-SEC-07.test.ts |
| NFR-PERF-01 | UC-READ-01, UC-SEARCH-01, UC-ADM-02(P1 집합·수 계산 실행 책임. 커밋은 적용 대상이 아니다) | WBS-1.5, WBS-1.6, WBS-1.11 | NFR-PERF-01.test.ts |
| NFR-UX-01 | 모든 화면 유스케이스(인증 화면 UC-MEM-01·UC-AUT-01·UC-AUT-02 포함). 화면이 없는 유스케이스(UC-ADM-05)는 적용하지 않는다 | WBS-1.2~1.14 | NFR-UX-01.test.ts |
| NFR-UX-02 | 모든 화면 유스케이스(인증 화면 포함) | WBS-1.2~1.14 | NFR-UX-02.test.ts |
| NFR-QA-01 | 모든 중단점(중단점 목록표의 테스트 열) | WBS 3단계 | (이 표 자체가 기준) |
| NFR-OPS-01 | UC-ADM-05(실행 사실과 실행 종료 상태 확인 기준)와 유스케이스 밖(설치·실행 명령) | WBS-1.14, WBS 4단계(README) | README 확인 |
| C-01 | 유스케이스 밖(기술 제약) | WBS 2단계(설계) | 설계 문서 |
| C-02 | 유스케이스 밖(기술 제약) | WBS 2단계(설계) | 설계 문서 |
| C-03 | UC-ADM-05 | WBS-1.14 | 설계 문서 |
| C-04 | 유스케이스 밖(저장소) | WBS 2단계(설계) | 설계 문서 |
| C-05 | 유스케이스 밖(라이브러리 선택) | WBS 2단계(설계) | 설계 문서 |

## 7. 작성 체크리스트 결과

전체 문서 기준 결과. 각 유스케이스 파일 끝에 유스케이스별 결과를 적는다.

- [x] **기능 분해를 피했나?** — 카테고리 관리(CRUD)를 UC-ADM-01 하나로, 읽기를 UC-READ-01·UC-SEARCH-01로, 글 변경을 UC-POST-01~03으로 가치 단위로 묶었다. 화면·CRUD 단위로 나누지 않았다.
- [x] **반복되는 역할과 흐름을 뭉뚱그리지 않았나?** — 권한 규칙표의 다섯 칸을 액터별로 나눠 유스케이스에 펼쳤다. "자기 글 고치기"와 "남의 글 재분류"는 권한 전이가 달라 따로 분리했다(같은 화면처럼 보이지만 합칠 수 없다).
- [x] **액터의 관점과 용어로 썼나?** — "작성한다", "고른다", "읽는다"처럼 요구사항 용어를 그대로 쓰고, 내부 동작 명칭(DAO, 커넥션)을 쓰지 않았다.
- [x] **중단점이 분명한가?** — §4 목록표에 34개. 커밋 중단점과 조회 전용 중단점을 구분했다.
- [x] **작성과 선택을 구분했나?** — 입력(제목, 본문, 검색어)와 메뉴(카테고리, 검색 대상, 정렬, 기간)를 각 흐름에서 따로 적어 제시 순서(시스템이 제시 → 액터가 작성/선택)로 기록했다.
- [x] **필수 정보(Payload)를 적었나?** — 확정 중단점마다 Payload 표를 두었다. API 요청 필드와 1:1로 대응한다.
- [x] **예외를 대안 흐름으로 처리했나?** — 권한 거부 세 가지(로그인 필요 / 권한 없음 / 없음)와 저장 실패, 중복, 마지막 관리자 방어, 이미지 붙여 넣기를 각 유스케이스의 대안 흐름에 둔다.
- [x] **사전 조건과 사후 조건이 분명한가?** — 사전 조건은 데이터·환경 상태로, 사후 조건은 성공 기준으로 썼다(예: UC-POST-01 사후 조건 "게시글 레코드가 존재하고 그 회원이 소유자다").
- [x] **시스템 경계(실패 책임)가 분명한가?** — §2에 내부/외부 책임 구분. 저장 실패는 개발자 책임이고 형식·권한 오류는 액터 책임으로 나눠 대안 흐름에 적었다.

**적용 경고**: 이 목록 문서의 흐름과 중단점 이름은 각 유스케이스 파일에 옮기기 전에 확정 기준으로 쓰지 않는다. 파일 작성 시 §8 체크리스트를 그 유스케이스별로 다시 검토하고 결과를 파일 끝에 적는다.


## 8. 진행 기록

진행 기록은 `docs/WBS.md` 하나가 기준이다(결정 기록 2026-10-24). 이 문서가 WBS를 대신하던 기간(1단계)의 기록과 작업 로그는 WBS.md의 1단계 표로 옮겼다.

- 1단계 완료: 유스케이스 13개 + Level 1 협업 문서 = 15개 작업(2026-10-22~2026-10-24). 전체 계획 43개 작업 중 완료 16개.
- 이 문서 §6 추적표의 `WBS` 열은 WBS.md의 행을 가리킨다. 대조는 `bash tools/verify-trace.sh` §3·§5·§6·§9이 WBS.md를 읽어서 확인한다.
