# 데이터 모델 — 게시판 (WBS-2.5)

**진행 기록**: `docs/WBS.md` WBS-2.5 행. **산출물**: 이 문서 + 실행 가능한 스키마 파일 `docs/design/03-data-model.sql`.

**입력**: 중단점 목록표(`docs/usecase/README.md` §4)의 "커밋되는 데이터" 열과 Payload 열, Level 1 책임 분담(`docs/usecase/collaboration.md` §1), Level 2 객체 경계와 저장소 배치(`docs/design/01-architecture.md` §2·§4), 라이브러리 선택(`docs/design/02-libraries.md`: pg 파라미터 질의, node:crypto scrypt, 값 잘라내기 없음, 검증 라이브러리 없음).

**여기서 정한다**: 테이블과 컬럼, 제약(중복·형식·계층·불변·카테고리 삭제 조건), 인덱스, 값 형태와 시각 기준, 확인용 테스트 데이터베이스.

**여기서 정하지 않는다**: 커밋 경계(WBS-2.6), API 요청 필드와 HTTP 코드(WBS-2.7), 권한 판정 순서(WBS-2.8), 인증·세션 판정(WBS-2.9), 검색 준비 규칙 자체와 관련도·발췌(WBS-2.10), NFR-PERF-01 확인 실행(WBS-2.11), 화면(WBS-2.12), 설치 실행과 값 출처(WBS-2.13). Level 1 책임이 갈리면 협업 문서 §1이 기준이고 이 문서가 따른다(아키텍처 §1 규칙 유지).

## 1. 저장 원칙

1. **레코드 보존**: `post`에서 DELETE 실행이 없다. 삭제는 `deleted_at` 표시 한 값으로 끝난다(FR-POST-06). 확인·목록·검색 범위에서 빠지는 기준도 같은 컬럼이다. 카테고리 삭제는 글(삭제한 글 포함)이 있으면 거부된다(FR-CAT-05) → FK는 `ON DELETE RESTRICT`.
2. **값 잘라내기와 정규화가 없다**: 입력 값 형태를 그대로 저장한다(결정 기록 2026-10-24). 판정 기준은 계산으로 만든다 — 대소문자 무시 중복은 `lower(email)`, 빈 값 판정은 `btrim()`. 저장소에 정규화된 사본 컬럼을 두지 않는다.
3. **값은 파라미터로만 전달한다**(NFR-SEC-05). 이 문서의 스키마에는 문자열 합쳐 쓰기(질의 문법 생성)가 없다. 확인: 준비된 질의에 문자 같은 값을 넣어도 질의 요소로 해석되지 않는다.
4. **CHECK와 트리거는 마지막 방어 층**: 기준 판정과 "어느 항목 왜 틀렸는지" 알리는 책임(NFR-SEC-06)은 R·S 코드에 남는다. 저장소 제약 오류는 액터에게 보여줄 한국어 문구가 아니다. 저장소 판정이 코드 판정과 갈릴 수 있는 항목(계층, 활성 관리자 수, 작성자 불변)만 트리거로 둔다.
5. **검색 준비 값은 캐시**: 준비 규칙의 기준은 S6(WBS-2.10)이고 저장 위치는 `post`의 준비 컬럼이다. 준비 값이 없으면 기준 값(Markdown 원문)에서 다시 준비한다. 저장된 준비 값이 기준을 바꾸지 않는다(FR-POST-04 원문 보존).
6. **세션은 요약 값만 저장한다**(NFR-SEC-02): 저장소에 브라우저로 나가는 값 형태가 되돌릴 수 없는 요약 값만 남는다. 시도 기록은 판정 근거로 보존한다(FR-AUTH-05).
7. **시각은 instants으로 두는 한 컬럼 기준**: `timestamptz` 하나. 날짜 컬럼을 두지 않는다 → FR-SRCH-04의 기간 경계는 한국 시간으로 계산한 instants 두 개다. 표시 기준(NFR-UX-01)은 S7 책임.
8. **저장 단위 = 중단점의 커밋 값**(목록 문서 §4). 이 문서는 "저장되는 값이 어떤 형태인가"만 정한다. 커밋 경계와 판단 순서는 WBS-2.6에서 정한다.

## 2. 테이블 목록

열: `테이블 | Level 2 소유 객체(아키텍처 §4) | 저장하는 값 | 커밋 출처(중단점) | 보존 규칙`

| 테이블 | 소유 객체 | 저장하는 값 | 커밋 출처 | 보존 규칙 |
|---|---|---|---|---|
| member | S1 MemberService | 이메일, 표시 이름, 처리한 비밀번호, 역할, 상태, 가입일 | UC-MEM-01-P2, UC-ADM-04-P2·P3, UC-ADM-05-P1 | 레코드 보존(가입 레코드를 삭제하는 요구사항이 없다). 상태 값만 바꾼다(FR-ADM-03) |
| category | S4 CategoryService | 이름, 상위 카테고리, 같은 상위 안 순서, 쓰기 권한 최소 역할 | UC-ADM-01-P2·P3·P4·P5 | 삭제는 조건 충족 시에만(FR-CAT-05). 삭제 후 재번호 없음(결정 기록) |
| post | S5 PostService | 카테고리 값, 작성자, 제목, Markdown 원문, 검색 준비 값, 작성일, 수정일, 삭제 표시 | UC-POST-01-P3, UC-POST-02-P3, UC-POST-03-P2, UC-ADM-02-P2, UC-ADM-03-P2 | 레코드 보존. 삭제 표시(FR-POST-06). DELETE 실행 없음 |
| session | S2 SessionService | 로그인 상태 요약 값, 회원 참조, 만들 때 정한 경계 | UC-MEM-01-P2, UC-AUT-01-P3 | 무효화 = 행 삭제(FR-AUTH-03, FR-ADM-03 즉시). 보존 요구 없음 |
| login_attempt | S2 SessionService | 이메일, 접속지, 결과, 시도 시각 | UC-AUT-01-P2 | 판정 근거 보존(FR-AUTH-05). rolling 창 계산은 S2 코드 |

## 3. 컬럼 정의

### member(FR-AUTH-01, FR-ADM-01~04, NFR-SEC-01)

| 컬럼 | 형태 | 기준 |
|---|---|---|
| id | bigint identity PK | 글 상세와 관리자 질의가 참조하는 값. 표시 용어가 아니라 식별값 |
| email | text NOT NULL | 입력 값 그대로. `lower(email)` unique 인덱스로 중복 판정(FR-AUTH-01) |
| display_name | text NOT NULL | 2~30자(CHECK). 앞뒤 공백만 있는 값은 빈 값 |
| password_hash | text NOT NULL | 저장 형식 `scrypt$v1$<N>$<r>$<p>$<솔트 base64>$<값 base64>`. 값별 솔트 16바이트(NFR-SEC-01). 원문이 들어 있지 않는다 |
| role | text NOT NULL default 'member' | `member` 또는 `admin`(CHECK). 한국어 표시는 S7 책임 |
| status | text NOT NULL default 'active' | `active` 또는 `inactive`(CHECK). FR-ADM-03 |
| created_at | timestamptz NOT NULL | 가입일(FR-ADM-01 표시) |

### category(FR-CAT-01~07)

| 컬럼 | 형태 | 기준 |
|---|---|---|
| id | bigint identity PK | 트리 정의와 글 소속 값 |
| name | text NOT NULL | 1~30자(CHECK). 같은 상위 안에서 중복 거부(FR-CAT-02·03) |
| parent_id | bigint FK → category(id) RESTRICT | NULL이면 최상위. 계층은 2단계까지(트리거) |
| sort_order | int NOT NULL CHECK(>=1) | 같은 상위 안 표시 순서(FR-CAT-01·04) |
| min_role | text NOT NULL default 'member' | 카테고리별 최소 쓰기 권한(FR-PERM-05) |
| order_scope | bigint generated STORED | 같은 상위 범위를 계산한 값. NULL을 같은 값으로 보는 기준을 만들 때 필요(결정 기록) |
| created_at | timestamptz NOT NULL | 만든 사실. 요구에서 표시되지 않는다 |

### post(FR-POST-01~07, FR-SRCH-02·04·08, FR-PERM-04)

| 컬럼 | 형태 | 기준 |
|---|---|---|
| id | bigint identity PK | 상세·수정·삭제 요청이 참조하는 값. Payload의 글 식별값 |
| category_id | bigint FK → category(id) RESTRICT NOT NULL | 재분류와 한꺼번에 옮기기 커밋이 바꾸는 값(FR-CAT-06, FR-PERM-04) |
| author_id | bigint FK → member(id) RESTRICT NOT NULL | 작성자(소유자). 바꿀 수 없다(트리거) |
| title | text NOT NULL | 1~200자 + 빈 값 판정(CHECK, FR-POST-07) |
| body_markdown | text NOT NULL | Markdown 원문(FR-POST-04). 1~100,000자(FR-POST-07). 이미지 노드는 저장 대상이 아니다(FR-POST-09) → 첨부를 위한 테이블이 없다 |
| search_title | text | 제목의 준비 값(S6 규칙). WBS-2.11 §7 결정: 캐시 형태는 대소문자 무시(소문자) 형태로 저장한다 — 확인 질의가 행마다 lower()를 계산하지 않는다(실행 값 79.7ms vs 252.8ms) |
| search_text | text | 본문의 준비 값(S6 규칙). 기호를 뺀 내용 값(FR-SRCH-03). 표시 값(발췌)은 페이지 행(≤20개)에서만 원문으로 되돌린다(WBS-2.11 §7) |
| created_at | timestamptz NOT NULL | 작성일(FR-POST-02. 최신순 기준 = 이 컬럼) |
| updated_at | timestamptz NULL | 수정한 경우에만 값이 있다(FR-POST-05). NULL은 수정하지 않은 상태 → FR-POST-02는 이 값을 표시하지 않는다 |
| deleted_at | timestamptz NULL | 삭제 표시(FR-POST-06). 확인 범위 제외 기준 |

### session(NFR-SEC-02, FR-AUTH-04)

| 컬럼 | 형태 | 기준 |
|---|---|---|
| id | bigint identity PK | — |
| token_hash | text NOT NULL UNIQUE | 64자 hex 요약 값. 브라우저로 나가는 원문이 저장되지 않는다 → 저장소 유출 시 그 값으로 로그인할 수 없다(NFR-SEC-02) |
| member_id | bigint FK → member(id) RESTRICT | 자격 값은 S1 소유. 세션은 참조만 |
| created_at | timestamptz NOT NULL | 상태 만든 시각 |
| expires_at | timestamptz NOT NULL | 만들 때 정한 고정 경계(+7일). 밀착(window)로 갱신하지 않는다(결정 기록) |

### login_attempt(FR-AUTH-05)

| 컬럼 | 형태 | 기준 |
|---|---|---|
| id | bigint identity PK | — |
| email | text NOT NULL | 입력 값 그대로. 판정은 `lower(email)`으로 한다(FR-AUTH-01과 같은 기준) |
| origin | text NOT NULL | 접속지. rolling 창 키의 두 값 중 하나 |
| result | text NOT NULL | `success` 또는 `failure`(CHECK). 성공도 기록한다(결정 기록 2026-10-22) |
| attempted_at | timestamptz NOT NULL | 15분 창 계산 기준 |

## 4. 제약 규칙

| 규칙 | 요구사항 ID | 저장소에서 실행하는 형태 | 실행 확인(2026-10-24) |
|---|---|---|---|
| 대소문자 무시 이메일 중복 거부 | FR-AUTH-01 | unique index on `lower(email)` | 거부: duplicate key(`member_email_lower_key`) |
| 비밀번호 저장 형식(원문 금지) | NFR-SEC-01 | CHECK: 형식 접두사 `scrypt$v1$` | 거부: `plain-text-secret` 입력 시 check 위반 |
| 표시 이름 2~30자 | FR-AUTH-01, NFR-SEC-06 | CHECK + 빈 값 판정 | 통과(확인 값). 항목별 이유는 R이 만든다 |
| 제목·본문 길이와 빈 값 | FR-POST-07 | CHECK(`char_length` + `btrim`) | 거부: 본문을 공백만·100,001자 |
| 계층 2단계 | FR-CAT-02 | 트리거(CHECK는 다른 행을 볼 수 없다) | 거부: '하위하위' INSERT |
| 같은 상위 이름 중복 | FR-CAT-02·03 | unique `(order_scope, name)` DEFERRABLE | 거부: 프론트엔드 중복, 최상위 '공지사항' 중복(NULL도 같은 범위) |
| 같은 상위 순서 교환 | FR-CAT-04 | unique `(order_scope, sort_order)` DEFERRABLE INITIALLY DEFERRED | 통과: 한 커밋 안에서 두 값 교환(커밋 끝에서 확인) |
| 카테고리 삭제 조건 | FR-CAT-05 | FK RESTRICT(글 존재) + S4/S5 판정 | 거부: 글이 있는 카테고리 DELETE. 삭제한 글도 계산에 포함 |
| 글 레코드 보존 | FR-POST-06 | DELETE 실행 없음. `deleted_at` 표시 | 통과: 표시 후 행 1개 유지. 확인 범위에서 0건 |
| 작성자·작성일 불변 | FR-PERM-04 | 트리거 | 거부: author_id 변경. 재분류는 category_id 한 값만 통과 |
| 활성 관리자 한 명 방어 | FR-ADM-04 | AFTER 트리거 수 판정(마지막 층). 자기 계정 판정은 S3 | 거부: 마지막 활성 관리자 비활성화. 다른 활성 관리자가 있으면 강등 통과 |
| 세션 요약 값 형태 | NFR-SEC-02 | CHECK hex 64자 + unique | 통과. 세션에 원문 컬럼이 없다(5개: id, token_hash, member_id, created_at, expires_at) |
| 시도 결과 두 값 | FR-AUTH-05 | CHECK(`success`,`failure`) | 기록은 성공도 남긴다(판정 근거) |

확인 실행: `bash tools/check-data-model.sh`

## 5. 인덱스

인덱스는 확인 질의를 빠르게 하는 층이다. 결과를 바꾸지 않는다. 검색은 준비 값 열을 문자 그대로 확인하는 질의로 둔다(FR-SRCH-08: `%`, `_`, `(` 같은 값은 문자로 처리). 통과 필터 인덱스를 이번 설계에 두지 않는 이유: FR-SRCH-02는 단어 일부 일치("데이터" → "데이터베이스")를 요구하고, trigram 계열 인덱스는 단어 일부 패턴을 도움닫기로 쓰지 못해 확인 질의로 남는다 → 기준(10,000건, 300ms)를 확인 질의 자체로 만족한다(NFR-PERF-01 확인은 WBS-2.11 home). 선택 대안: pg_trgm GIN(실행 확인: 3글자 이상 패턴에서 경로가 나타났으나 확인 질의와 같은 결과를 보장하려면 확인 단계가 그대로 남아 추가 설치 전제를 만든다 → C-03·NFR-OPS-01에 불리).

| 인덱스 | 질의 | 기준 |
|---|---|---|
| post_list_idx(created_at DESC) WHERE deleted_at IS NULL | FR-POST-01 목록 페이지 20(FR-POST-01 최신순) | 확인 경로: Index Scan using post_list_idx(경로 확인 값). 시간 확인은 WBS-2.11 |
| post_category_idx(category_id, created_at DESC) WHERE deleted_at IS NULL | 상위 카테고리 선택 시 하위 포함(FR-POST-01) | IN 목록으로 읽는다. hierarchical 재귀를 두지 않는다(2단계 한정) |
| post_category_parent_idx(parent_id) | 같은 상위 포함 계산과 이름 중복 범위 | 확인 경로: Bitmap Index Scan |
| member_email_lower_key | FR-AUTH-01 중복 판정 | unique |
| member_name_idx — 두지 않는다 | FR-ADM-01 이메일·표시 이름 검색 | 1만 건 기준이 member에 적용되지 않는다(NFR-PERF-01 대상은 목록·검색). member 확인 질의는 순주사 확인으로 둔다 |
| session_member_idx(member_id), session_expiry_idx(expires_at) | FR-AUTH-03 즉시 무효, FR-ADM-03 즉시 무효, FR-AUTH-04 경계 확인 | 확인 경로: Index Scan |
| login_attempt_window_idx(lower(email), attempted_at) | FR-AUTH-05 rolling 창 | 확인 경로: Index Scan using login_attempt_window_idx |
| 검색 확인(통과 필터 인덱스 없음) | FR-SRCH-02·03·08 | `search_text LIKE escaped ESCAPE '\'` 패턴 = strpos 결과와 같음(실행 확인 t). 확인 데이터 9,902건에서 확인 시간 0.38ms(3글자) / 0.996ms(2글자) |

확인 실행: `bash tools/check-data-model.sh`

## 6. 값 형태

- **시각**: `timestamptz` 하나로 둔다(UTC instants). 한국 시간 경계(FR-SRCH-04)와 표시(NFR-UX-01)는 계산으로 만든다: 기간 두 값 = `start_date`의 KST 시작 시각 ≤ 값 < `end_date+1`의 KST 시작 시각. 확인: 경계 값 `2026-10-01 09:00:00+00`과 `2026-10-25 09:00:00+00`(KST 날짜 포함). 저장소에 날짜 컬럼과 타임존 컬럼을 두지 않는다.
- **값 코드와 한국어 표시**: role/status/min_role/result는 저장 코드이고 한국어 문구는 S7에 남는다(표시·실행 책임 분리 결정). 저장소가 한국어 문자열을 기준으로 삼지 않는다.
- **NULL 기준**: updated_at, deleted_at, search_* 컬럼의 NULL은 "그 값이 만들어지지 않았다"는 사실이다. 검색 준비 값 NULL은 캐시 부재 → 기준 값(Markdown 원문)에서 다시 준비한다.
- **키 종류**: identity bigint. UUID를 두지 않는다(주소·요청 참조가 순서 값을 필요로 하지 않는다. 저장소 크기).

## 7. 요구사항 ID별 저장 책임

이 표는 **이 문서가 실제로 정한 저장 책임**만 행으로 둔다(설계 인덱스 §3의 WBS-2.5 열과 같은 집합 — 확인: `bash tools/check-design-done.sh` §D). 저장이 관여하지 않는 ID는 행으로 두지 않는다: FR-POST-08(경고)은 화면 책임(home WBS-2.12)이고 이 문서가 정하는 값이 없다. 저장 컬럼을 두지 않는다는 사실은 §1 원칙 2·8에서 확인된다.

| ID | 저장 책임(이 문서에서 정한 값) |
|---|---|
| C-04 | PostgreSQL 17(C-04). 스키마는 public 하나. 접속 값은 환경 변수. 값은 파라미터로 전달한다(NFR-SEC-05) |
| NFR-SEC-01 | member.password_hash 형식과 값별 솔트. 원문 컬럼이 없다 |
| NFR-SEC-02 | session.token_hash 요약 값만 저장. 세션 열 5개. 무효화 = 행 삭제 |
| NFR-PERF-01 | 인덱스 정의(§5)와 확인 경로. 확인 실행은 WBS-2.11 home |
| FR-AUTH-01 | member 컬럼과 `lower(email)` unique. 저장 값은 입력 그대로 |
| FR-AUTH-05 | login_attempt 저장 형태. rolling 창 계산은 S2 |
| FR-POST-01 | post_list_idx와 `deleted_at IS NULL` 확인 기준. 페이지 20는 확인 질의 한 값 |
| FR-POST-02 | 표시에 쓰는 값: title, category_id, author_id, created_at, updated_at(NULL = 표시하지 않음), body_markdown |
| FR-POST-03 | category_id, author_id, title, body_markdown 필수 저장 |
| FR-POST-04 | body_markdown 원문 보존. 준비 값은 캐시. 이미지 노드 저장 대상 아님(FR-POST-09) |
| FR-POST-05 | updated_at 갱신 기준 |
| FR-POST-06 | deleted_at 표시로 레코드 보존(DELETE 실행 없음) |
| FR-POST-07 | CHECK: 길이와 빈 값 판정 |
| FR-POST-09 | 첨부를 위한 테이블이 없다. 외부 링크는 본문 값으로 남는다 |
| FR-SRCH-02 | 준비 값 열을 문자 그대로 확인하는 질의(통과 필터 인덱스 두지 않는다) |
| FR-SRCH-04 | instants 두 개의 KST 경계. 날짜 컬럼 두지 않는다 |
| FR-SRCH-08 | 값은 파라미터. escaped LIKE = strpos 결과(실행 확인) |
| FR-CAT-01 | parent_id, sort_order(표시 순서) |
| FR-CAT-02 | name CHECK, 같은 상위 unique, 계층 트리거 |
| FR-CAT-03 | 같은 unique 규칙 재사용(FR-CAT-02와 같은 기준) |
| FR-CAT-04 | deferrable unique로 한 커밋 교환. 재번호 없음 |
| FR-CAT-05 | FK RESTRICT(글 존재 계산에 삭제 표시 레코드 포함) |
| FR-CAT-06 | category_id N건 커밋. 옮긴 글 수는 저장하지 않는다(확인 값) |
| FR-CAT-07 | 스키마에 INSERT 값으로 두지 않는다. 값 기준은 S4 계약(WBS-2.13과 결정 기록) |
| FR-ADM-01 | member 표시 값(role, status, created_at)과 검색 대상 두 컬럼 |
| FR-ADM-02 | role 값 변경. 적용 시점은 다음 요청(WBS-2.8 판단 순서) |
| FR-ADM-03 | status 값 변경 + session 행 삭제 |
| FR-ADM-04 | 활성 관리자 수 판정 트리거(마지막 층). 자기 계정 판정은 S3 |
| FR-ADM-05 | 설정 값 테이블을 두지 않는다. 첫 관리자는 role='admin', status='active' 레코드 한 개로 저장된다 |

## 8. 테스트 데이터베이스

- 확인용 데이터베이스는 직접 만든다(work-order §5): `board_wbs25_check`. 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽고 파일에 적지 않는다(AGENTS 규칙, FR-ADM-05 결정).
- 실행 순서: `createdb board_wbs25_check` → `psql -d board_wbs25_check -f docs/design/03-data-model.sql` → 확인 실행(`bash tools/check-data-model.sh`).
- 테스트 데이터베이스 이름과 픽스처 기준(1만 건)의 기준은 WBS-3.3 home이다. 이 문서가 정하는 것은 스키마 적용과 제약 동작까지다.
- 이 문서가 확인 데이터로 쓴 픽스처: post 9,902건. 확인 시간(검색 0.4ms)은 WBS-2.11의 300ms 확인과 같지 않다.

## 9. 확인

```bash
bash tools/verify-trace.sh                 # §10(관련 ID) + §17(문서 표와 실행 파일 대조)
bash tools/check-data-model.sh             # 스키마 적용 + 제약 거부/통과 + 확인 경로
psql -d board_wbs25_check -f docs/design/03-data-model.sql -c "\d"   # created_at·deleted_at·role·status 컬럼
```

실행 결과(2026-10-24, 진행 기록 WBS-2.5 행에 적음): 스키마 적용 통과. 확인 컬럼 — created_at(category·member·post·session), deleted_at(post), role(member), status(member). 세션 컬럼 5개(NFR-SEC-02: 입력 원문 컬럼 없음). 제약 확인 16개(거부 10 · 통과 6). 확인 경로: post_list_idx(FR-POST-01 페이지 20), post_category_parent_idx, login_attempt_window_idx(FR-AUTH-05 rolling 창), session_member_idx. 검색은 확인 질의로 읽는다(escaped LIKE = strpos 결과 같음). 값이 질의 요소로 해석되지 않는다(준비된 질의 확인). KST 경계 = 2026-10-01 09:00:00+00 ~ 2026-10-25 09:00:00+00(경계 양쪽 포함).

## 10. 남은 의문

- 커밋 경계와 "확정 시점 판단"을 SQL 경계에 옮기는 기준: WBS-2.6(중단점 34개).
- 옮긴 글 수, 검색 관련도, 발췌 저장 여부: WBS-2.10(저장하지 않고 계산하는 값으로 두는 기준 유지).
- 세션 경계 sliding window 여부, CSRF 토큰 저장 여부: WBS-2.9. 저장소에 두지 않는 결정으로 유지한다.
- 테스트 데이터베이스 이름과 픽스처 준비 명령: WBS-3.3.
- 인덱스 시간 확인(NFR-PERF-01)의 실행: WBS-2.11.
