# 아키텍처 설계 — 게시판 (WBS-2.3)

**진행 기록**: `docs/WBS.md` WBS-2.3 행. **입력**: Level 1 책임 분담(`docs/usecase/collaboration.md` §1)과 중단점 목록표(`docs/usecase/README.md` §4). **방법**: 가이드 §6 줌 레벨.

**여기서 정한다**: 프로세스 배치(C-01, C-02, C-04), 요청 경로 R 계층의 위치, S1~S8 서비스 객체 경계(Level 2), 유스케이스 오케스트레이터, Level 3 계약의 크기, 구현 경로(WBS 5단계 산출물 열에 옮긴다), 테스트 파일 배치(NFR-QA-01).

**여기서 정하지 않는다**: 라이브러리 선택과 이유(C-05 → WBS-2.4), 저장 형태와 인덱스(WBS-2.5), 커밋 경계의 세부(WBS-2.6), API 요청 필드와 응답 코드(WBS-2.7), 권한 판정 순서(WBS-2.8), 인증·세션 판정 세부(WBS-2.9), 검색·성능·화면·운영 세부(WBS-2.10~2.13). Level 1 책임과 Level 2 객체 책임이 갈리면 협업 문서 §1이 기준이고 이 문서가 따른다(결정 기록 2026-10-24).

## 1. 줌 레벨 전환 기준 (가이드 §6)

| 수준 | 액터 | 시스템(경계 안) | 이 프로젝트의 실행 단위 |
|---|---|---|---|
| Level 0 | 방문자·회원·소유자·관리자·설치자 | 게시판 전체(블랙박스) | 유스케이스 13개(목록 문서 §3) |
| Level 1 | 같은 액터 | 서브시스템 S1~S8 | 협업 순서 블록 13개(collaboration §2) |
| Level 2 | 유스케이스 오케스트레이터 | 서비스 객체 | 서브시스템마다 객체 하나, 유스케이스마다 오케스트레이터 하나 |
| Level 3 | 서비스 객체 | 도메인 객체 | 메서드 하나 = 계약 하나. 저장 형태는 WBS-2.5, 판정 규칙은 WBS-2.8에서 정한다 |

전환 규칙:

1. **서브시스템 = 서비스 객체 하나.** 협업 문서 §1의 "맡는 책임"이 그 객체 계약이고 "맡지 않는 책임 → 누가 맡나"는 다른 객체 계약이다. 두 객체가 같은 값을 결정하면 책임 분담이 무너지므로 §4의 S 행 8개는 §1의 8행과 같은 코드를 가진다(검증 명령으로 대조한다).
2. **서비스 객체는 서로 호출하지 않는다.** 협업 문서 §2에서 `S1 → S2`처럼 서브시스템끼리 준 메시지는 Level 2에서 오케스트레이터의 순서 호출로 옮긴다. 오케스트레이터는 값을 결정하지 않고 호출 순서만 보관한다. 책임 소유는 §1대로 본래 쪽에 남는다 → 값 대조 실행은 기준 값 소유 객체의 계약으로 실행한다(결정 기록 2026-10-22 "값 읽기 참조는 참여로 계산하지 않는다" 유지).
3. **격리 검증 계산에 오케스트레이터를 참여로 세지 않는다.** 계산 기준은 S1~S8 그대로여야 협업 문서 §5의 70개 조합과 O/△ 판정이 유지된다(R를 서브시스템으로 두지 않는 결정 2026-10-24와 같은 기준).
4. **객체는 다른 객체가 저장한 행을 직접 읽지 않는다.** 값 참조도 소유 객체의 계약을 통해 받는다. Level 1 §3 데이터 흐름의 보내는 쪽과 받는 쪽은 Level 2에서 참조 계약으로 읽힌다.

## 2. 프로세스 배치

| 프로세스 | 실행 | 포함하는 서브시스템 | 정한 이유 |
|---|---|---|---|
| P1 클라이언트 | Vue 3 SPA(C-02). 개발 실행과 운영 실행 모두 정적 파일으로 제공한다. 클라이언트 개발 서버 포트 5173 | S7 | 표시 책임과 실행 책임 분리(결정 기록)를 유지한다. 서버가 렌더링하면 표시 책임(NFR-SEC-04 실행되지 않는 텍스트, FR-SRCH-06 강조, FR-PERM-06 숨김)이 서버 프로세스로 들어와 §1 책임 분담과 어긋난다 |
| P2 서버 | Node.js 22 + Express 5(C-01). 포트 4000. 요청 경로 R과 S1~S6 서비스 객체 | R + S1~S6 + S8(값 읽기) | Level 1 협업 순서의 서브시스템 간 메시지는 한 요청 안에서 객체 호출로 실행된다. 프로세스를 서브시스템마다 나누면 패턴 C 조합(참여 최대 5개)이 프로세스 경계를 넘어 격리 검증과 테스트 경계가 분산된다 |
| P3 데이터베이스 | PostgreSQL 17(C-04), 127.0.0.1:5433 | 없음(저장소) | 서비스 객체만 질의를 실행한다. 값은 파라미터로 전달되고 질의 문법으로 해석되지 않는다(NFR-SEC-05). 접속 값은 환경 변수 PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE에서 읽고 파일에 적지 않는다(AGENTS 규칙, FR-ADM-05 결정) |
| P4 설치 실행 | 짧은 생명주기 실행(설치자 요구). 설정 값 → S8 계약 → S1·S4 계약으로 확정 | S8(+ S1·S4 계약 호출) | UC-ADM-05-P1과 UC-ADM-01-P5는 화면 요청이 아니고 커밋 한 번으로 끝난다. 값 출처를 서버 기동 시점에 다시 읽으면 재실행마다 판정이 다시 실행되어 UC-ADM-05 대안 흐름 A4(이미 존재)와 어긋난다 → 설치 실행을 별도 실행으로 둔다. 트리거 책임이 없어 패턴 D는 쓰지 않는다 |

포트 확인(2026-10-24 실행): 열려 있는 포트는 22, 53, 631, 2222, 3000, 5000, 5433, 8080, 8443, 11434 등이고 work-order §5가 빼라고 한 포트와 겹치지 않는다. 선택한 4000과 5173은 그 목록에 없다.

액터 채널: 사람 액터는 P1(S7)로만 알아본다. 시스템 액터 설치자는 화면이 없어 실행 종료 상태와 운영 기록으로 알아본다(NFR-OPS-01) → UC-ADM-05의 S7 비참여가 Level 2에서도 유지된다. 외부 서비스 의존이 없고 라이브러리 사용 통계 전송을 끈다(NFR-SEC-07 → WBS-2.4에서 확인).

## 3. 요청 경로 R 계층 (Level 2 위치)

R은 서브시스템이 아니다(결정 기록 2026-10-24). Level 2에서 R은 P2 서버 프로세스의 진입 객체 묶음이고 서비스 객체 호출 전에 실행된다. R은 값을 결정하지 않는다: 형식과 출처를 확인하고 판단 값을 응답으로 옮긴다.

한 요청 안에서 순서를 이렇게 둔다:

1. **출처 확인** — 변경 요청만(NFR-SEC-03). 조회 전용 중단점에는 적용하지 않는다(결정 기록). 설치 실행(UC-ADM-01-P5, UC-ADM-05-P1)에도 적용하지 않는다(출처 값이 없다).
2. **로그인 상태 값 해석** — S2 계약으로 읽는 참조. R이 세션을 소유하지 않는다.
3. **형식·길이 검사** — NFR-SEC-06. 화면 검사와 따로 실행하고 어느 항목이 왜 틀렸는지 항목별 이유로 돌려준다. 값 잘라내기 없음(결정 기록).
4. **질의 해석 금지** — NFR-SEC-05. 값은 파라미터로만 전달하고 문자열로 합쳐 쓰지 않는다.
5. **권한 판정** — S3 객체 계약을 호출한다. R이 판단하지 않는다.
6. **판단 값을 응답으로 옮긴다** — 세 응답 구분(로그인 필요·권한 없음·없음)을 상태로 받는다. HTTP 코드 대응은 WBS-2.7에서 정한다.
7. **서비스 객체 호출** — 커밋 경계는 WBS-2.6에서 정한다. 커밋이 없는 중단점(선택·입력)은 R만 실행되고 API 경계가 없다(목록 문서 §4).
8. **응답.**

R 객체:

| Level 2 객체 | 계약 | 요구사항 ID | R가 실행하지 않는 일 |
|---|---|---|---|
| R-origin | 변경 요청 출처 확인 → 통과 또는 거부 | NFR-SEC-03 | 권한 판정(S3), 커밋(WBS-2.6) |
| R-input | 형식·길이·항목별 이유. 앞뒤 공백만 있는 값은 빈 값 | NFR-SEC-06, FR-POST-07 | 저장(S1·S4·S5), 표시(S7) |
| R-param | 값을 질의 문법으로 해석하지 않고 파라미터로 전달 | NFR-SEC-05, FR-SRCH-08 | 검색 처리(S6) |
| R-respond | S3 판단 값과 R 확인 결과를 응답으로 옮긴다 | NFR-SEC-06, FR-PERM-06, NFR-UX-01 | HTTP 코드 대응(WBS-2.7), XSS 표시 실행(S7) |

순서 근거: UC-ADM-05에서 확정한 판단 순서(형식 → 판정 → 처리 → 커밋)를 요청 경로에서 그대로 유지한다. 확인 단계가 있는 유스케이스는 UC-POST-03-P1 하나이고, 그 확인 값이 서버에 도달한 뒤 판단이 실행된다(결정 기록).

## 4. S1~S8 서브시스템 배치 (Level 2 객체 경계)

행 8개는 협업 문서 §1 책임 분담의 8행과 같은 코드여야 한다(검증 명령: awk 대조). Level 2에서 서브시스템 이름 = 서비스 객체 이름 = 구현 경로 디렉터리다.

| 서브시스템 | Level 1 책임(기준) | Level 2 서비스 객체 | Level 3 도메인 계약(메서드 = 계약) | 실행 위치 | 구현 경로 | WBS 5단계 |
|---|---|---|---|---|---|---|
| S1 회원 | 회원 레코드(이메일, 표시 이름, 처리한 비밀번호, 역할, 상태) 저장과 자격 규칙(FR-AUTH-01 저장 기준, FR-ADM-01~04) | MemberService | 회원 행 저장, 같은 이메일 중복 판정(대소문자 무시), 역할·상태 값 결정, 활성 관리자 수 판정(FR-ADM-04), 처리한 비밀번호와 솔트 만들기(NFR-SEC-01) | P2 서버 | src/server/subsystem/s1-member/ | WBS-5.2 |
| S2 인증·세션 | 로그인 상태를 만들고 7일간 유지·무효(FR-AUTH-02·03·04, NFR-SEC-02), 시도 기록과 15분 판정(FR-AUTH-05) | SessionService | 상태 만들기·무효화·조회, 시도 기록 커밋과 15분 판정, 브라우저 스크립트가 읽을 수 없는 형태로 전달(NFR-SEC-02) | P2 서버 | src/server/subsystem/s2-session/ | WBS-5.2 |
| S3 권한 판정 | 요청 시점에 역할·글 소유권·카테고리 쓰기 권한을 판단하고 제시 범위와 거부 응답 구분을 정한다(FR-PERM-01~06) | PermissionService | 규칙표 40칸 판정 → 판단 값. 저장 실행도 표시 실행도 하지 않는다(§1 책임 분담) | P2 서버 | src/server/subsystem/s3-permission/ | WBS-5.3 |
| S4 카테고리 | 2단계 트리 정의, 같은 상위 안 이름 중복(FR-CAT-02·03), 순서(FR-CAT-04), 삭제 조건(FR-CAT-05), 카테고리별 쓰기 권한(FR-PERM-05), 초기 값(FR-CAT-07) | CategoryService | 트리 정의·순서·중복 판정, 삭제 조건 계산은 S5 계약으로 글 존재를 참조한다, 쓰기 권한 값 정의 | P2 서버 | src/server/subsystem/s4-category/ | WBS-5.4 |
| S5 게시글 | 글 레코드 저장·불변 필드 보장·수정일(FR-POST-03~05), 삭제 표시와 레코드 보존(FR-POST-06), Markdown 원문 저장 기준(FR-POST-04) | PostService | 레코드 저장과 필드 변경, 삭제 표시 커밋, 불변 필드 보장(FR-PERM-04), 존재 확인 | P2 서버 | src/server/subsystem/s5-post/ | WBS-5.5 |
| S6 검색 | 내용 텍스트 준비(기호 제외 FR-SRCH-03), 단어 나눔·부분 일치(FR-SRCH-02), 관련도와 동률 안정 정렬(FR-SRCH-05·07), 발췌와 강조 기준(FR-SRCH-06), 주소 조건 재현(FR-SRCH-07) | SearchService | 검색 준비, 조건 필터 적용(FR-SRCH-04), 정렬과 관련도 계산, 발췌·강조 기준, 주소 조건 읽기 | P2 서버 | src/server/subsystem/s6-search/ | WBS-5.6 |
| S7 화면(클라이언트) | 한국어·한국 시간(NFR-UX-01), 폭 360px 이상(NFR-UX-02), 권한에 따른 숨김 표시(FR-PERM-06 첫 문장), 실행되지 않는 텍스트 표시(NFR-SEC-04), 편집 수단(FR-POST-04), 경고(FR-POST-08) | ViewService(Vue 3) | 서버 판단 값 표시만 받는다. 판정과 저장을 실행하지 않는다. 유스케이스마다 화면 객체 하나 | P1 클라이언트 | client/ | WBS-5.7 |
| S8 설치·운영 설정 | 설정 파일·환경 변수에서 값 읽기(FR-ADM-05 출처), 설치 시점 확정 값과 실행 종료 상태·운영 기록(NFR-OPS-01) | ConfigService | 값 출처 판별(설정 파일 또는 환경 변수, 코드·커밋 값 금지), 실행 종료 상태 기록. 레코드 저장은 S1·S4 계약으로 한다 | P2 서버 + P4 설치 실행 | src/server/subsystem/s8-config/ | WBS-5.1 |

S3와 S8은 값을 저장하지 않는 예외다: S3는 판정만, S8는 출처와 운영 기록만 진다. 저장 책임이 없는 객체를 서브시스템으로 유지하는 이유는 협업 문서 §1의 "맡지 않는 책임 → 누가 맡나"가 설명된다. Level 1 격리 검증에서 단독 S3와 단독 S8이 △으로 설명된 것과 같은 이유로 Level 2에서도 유지된다.

## 5. 유스케이스 오케스트레이터 (Level 2 = 유스케이스 하나 = 객체 하나)

클라이언트 화면 객체는 유스케이스마다 하나이고 `client/` 안의 화면으로 둔다(화면 목록은 WBS-2.12에서 확정한다). 서버 쪽 오케스트레이터는 API 경계가 있는 중단점에서 실행되고, 호출 순서는 협업 문서 §2의 단계 번호를 그대로 옮긴다(여기서 순서를 다시 만들지 않는다). 호출 열은 §2 순서를 Level 2 객체 이름으로 읽은 값이다.

| 유스케이스 | Level 2 오케스트레이터 | 호출 순서(§2 번호를 Level 2 객체로 읽은 값) | 파일 | WBS 5단계 |
|---|---|---|---|---|
| UC-MEM-01 | SignupUseCase | P1 R-input → P2 R-input, S1(중복 판정·저장), S2(로그인 상태), S3(자격), S7 | src/server/usecase/UC-MEM-01.ts | WBS-5.2 |
| UC-AUT-01 | LoginUseCase | P1 R-input → P2 S2(시도 판정), S1(대조), S2(시도 기록 커밋) → P3 S2(로그인 상태), S3, S7 | src/server/usecase/UC-AUT-01.ts | WBS-5.2 |
| UC-AUT-02 | LogoutUseCase | P1 R-origin, S2(무효 커밋), S7. S3 호출이 없다(비참여 — 값 참조는 참여로 계산하지 않는다) | src/server/usecase/UC-AUT-02.ts | WBS-5.2 |
| UC-READ-01 | ReadUseCase | P1 R-input, S4(트리 정의), S3(제시 범위), S7 → P2 S5(글 값), S3, S7 → P3 S5, S7 | src/server/usecase/UC-READ-01.ts | WBS-5.5 |
| UC-SEARCH-01 | SearchUseCase | P1 R-input, S4(필터 정의), S3, S7 → P2 R-input, S6(준비), S5(값 기준), S4, S3, S6(발췌·강조·주소 조건), S7 → P4 S5, S7 | src/server/usecase/UC-SEARCH-01.ts | WBS-5.6 |
| UC-POST-01 | CreatePostUseCase | P1 R-input, S3, S4(쓰기 권한 값), S7 → P2는 API 경계가 없어 실행되지 않는다(작성 값은 클라이언트 화면 객체가 모은다) → P3 R-origin, S3(저장 시점 재판단), S4, S5(커밋), S3(소유자 자격), S7 | src/server/usecase/UC-POST-01.ts | WBS-5.5 |
| UC-POST-02 | EditPostUseCase | P1 R-input, S3(소유권), S4, S5, S7 → P2는 API 경계가 없다 → P3 R-origin, S3(확정 시점 재판단), S4(수정 후 카테고리), S5(커밋 + 수정일), S7 | src/server/usecase/UC-POST-02.ts | WBS-5.5 |
| UC-POST-03 | DeletePostUseCase | P1 R-input, S3, S5(작성자 값 참조), S7(확인 선택) → P2 R-origin, S3(확정 시점 재판단), S5(삭제 표시 커밋), S7. S4 호출이 없다(비참여) | src/server/usecase/UC-POST-03.ts | WBS-5.5 |
| UC-ADM-01 | ManageCategoryUseCase | P1 R-input, S3, S4, S7 → P2·P3·P4 R-origin, S3, S4(→ S5 삭제 조건 참조), S4(커밋), S7. P5는 P4 설치 실행이 S8 → S4 계약으로 실행한다(화면 요청이 아니라 R 출처 확인 적용 대상이 아니다) | src/server/usecase/UC-ADM-01.ts | WBS-5.8 |
| UC-ADM-02 | MovePostsUseCase | P1 R-input, S3, S4(집계 기준), S5(집계 수), S7 → P2 R-origin, S3, S4, S5(N건 커밋), S7 | src/server/usecase/UC-ADM-02.ts | WBS-5.8 |
| UC-ADM-03 | ReclassifyPostUseCase | P1 R-input, S3, S4(현재 카테고리), S5(글 상세), S7 → P2 R-origin, S3, S4(비교), S5(카테고리 값 커밋), S7 | src/server/usecase/UC-ADM-03.ts | WBS-5.8 |
| UC-ADM-04 | ManageMemberUseCase | P1 R-input, S3, S1(검색), S7 → P2 R-origin, S3, S1(수 판정·역할 커밋), S7 → P3 R-origin, S3, S1(상태 커밋), S2(로그인 상태 무효), S7 | src/server/usecase/UC-ADM-04.ts | WBS-5.8 |
| UC-ADM-05 | InstallFirstAdminUseCase | 준비 R-input, S8(값 출처), S1(판정 ①·②), S1(비밀번호 처리·레코드 커밋), S8(실행 종료 상태). S7 호출이 없다(설치자는 화면을 쓰지 않는다), S3 호출이 없다(판정 실행이 없다) | src/server/usecase/UC-ADM-05.ts | WBS-5.1 |

파일 열은 진행 기록(WBS 5단계 산출물 열)과 1:1이다. 파일 소유는 실행 행이 가진다. 진행 기록의 관련 UC 열이 같은 유스케이스를 두 행에 적을 때(UC-ADM-01과 UC-ADM-02는 WBS-5.4와 WBS-5.8 둘에 적혀 있다) 파일은 실행 행(WBS-5.8)이 만들고 규칙 정의 행(WBS-5.4)은 서비스 객체 계약만 만든다(결정 기록 2026-10-24).

## 6. 구현 경로 (진행 기록에 옮긴 값)

| WBS 5단계 행 | 산출물 경로 | 이 경로가 만든 Level 2 객체 |
|---|---|---|
| WBS-5.1 | src/server/app.ts, src/server/install.ts, src/server/subsystem/s8-config/, src/server/usecase/UC-ADM-05.ts | 진입점, 설치 실행, ConfigService, InstallFirstAdminUseCase |
| WBS-5.2 | src/server/subsystem/s1-member/, src/server/subsystem/s2-session/, src/server/usecase/UC-MEM-01.ts, src/server/usecase/UC-AUT-01.ts, src/server/usecase/UC-AUT-02.ts | MemberService, SessionService, Signup·Login·LogoutUseCase |
| WBS-5.3 | src/server/route/, src/server/subsystem/s3-permission/ | R 계층 네 객체, PermissionService |
| WBS-5.4 | src/server/subsystem/s4-category/ | CategoryService |
| WBS-5.5 | src/server/subsystem/s5-post/, src/server/usecase/UC-READ-01.ts, src/server/usecase/UC-POST-01.ts, src/server/usecase/UC-POST-02.ts, src/server/usecase/UC-POST-03.ts | PostService, Read·Create·Edit·DeleteUseCase |
| WBS-5.6 | src/server/subsystem/s6-search/, src/server/usecase/UC-SEARCH-01.ts | SearchService, SearchUseCase |
| WBS-5.7 | client/ | ViewService(화면 객체 13개) |
| WBS-5.8 | src/server/usecase/UC-ADM-01.ts, src/server/usecase/UC-ADM-02.ts, src/server/usecase/UC-ADM-03.ts, src/server/usecase/UC-ADM-04.ts | 관리자 유스케이스 객체 4개 |
| WBS-5.9 | tests/ | 테스트 파일(NFR-QA-01) |

규칙: 디렉터리 = Level 1 경계(서브시스템), 파일 = Level 2 객체(유스케이스). 진행 기록 산출물 열과 파일이 1:1로 대응하면 경로 결정이 설계 산출물로 남는다(결정 기록 2026-10-24).

## 7. 테스트 배치 (NFR-QA-01)

- 테스트 파일 이름은 요구사항 ID 하나로 둔다: `tests/FR-xxx-NN.test.ts`. 그 파일 안의 케이스 = 목록 문서 §4에서 그 ID가 인용한 중단점(34개 중 배분된 테스트 경계). 한 ID가 두 중단점을 요구하면 같은 파일 안에서 케이스로 나눈다(예: FR-ADM-04의 두 조건 — 수 판정과 자기 계정).
- 테스트 경계는 중단점이고 Level 2 오케스트레이터가 그 경계를 실행한다. 커밋이 없는 중단점(선택·입력)에는 테스트 경계가 없다 → 파일 케이스는 API 경계가 있는 중단점만 받는다(NFR-QA-01). WBS-3.1이 중단점 34개 행으로 배분을 확정한다.
- 서버 프로세스 안의 객체 호출(§5 순서)은 한 요청 안에서 실행되므로 통합 테스트는 HTTP 경계로 실행한다. Level 1 격리 검증이 요구하는 "빠진 서브시스템" 검증은 같은 파일에서 객체 없이 실행할 수 없다 → Level 1 계산은 책임 분담의 증거로 남기고, 테스트는 중단점 경계로 확인한다(이 문서가 Level 1 계산을 바꾸지 않는다).

## 8. Level 1 책임이 Level 2에서 유지되는 확인

협업 문서 §5.4의 최소 조합을 Level 2 객체로 읽은 값. 조합 계산에 오케스트레이터를 넣지 않으므로 판정(O/△)은 그대로다.

| 번호 | Level 1 조합(§5.4) | Level 2 객체 | 가치가 남는 이유 |
|---|---|---|---|
| 1 | S5·S7 | PostService + UC-POST-03 화면 | 삭제 표시 커밋과 확인 사실 표시가 두 객체로 끝난다 |
| 2 | S2·S7 | SessionService + UC-AUT-02 화면 | 무효 커밋과 처리 완료 표시 |
| 3 | S1·S8 | MemberService + ConfigService | 저장과 값 출처가 P4 설치 실행 안에서 만난다 |
| 4 | S1·S2·S7 | MemberService + SessionService + 화면 | 자격 값 저장 + 로그인 상태 + 액터 확인 |
| 5 | S4·S5·S7 | CategoryService + PostService + 화면 | 정의와 값 저장 + 확인 |
| 6 | S4·S5·S6·S7 | CategoryService + PostService + SearchService + 화면 | 발췌·강조·주소 재현 |
| 7 | S4·S5·S7·S8 | CategoryService + PostService + 화면 + ConfigService | 정의 저장 + 조건 계산 + 출처 |

UC-POST-01은 O인 부분 조합이 없다(가치가 소유자 자격을 포함) → Level 2에서도 호출 객체 네 개(S3, S4, S5, S7)이 최소 조합이다. 경계가 가장 큰 유스케이스라는 사실은 §5 순서에서도 그대로다.

## 9. 이 문서가 다루는 요구사항 ID

| ID | 다루는 내용 |
|---|---|
| C-01 | 서버 프로세스 P2: Node.js 22 + Express 5. Level 2 객체 호출이 이 프로세스 안에서 실행된다 |
| C-02 | 클라이언트 프로세스 P1: Vue 3. S7 표시 책임만 받고 판정을 실행하지 않는다 |
| C-04 | PostgreSQL 저장소 P3. 서비스 객체만 질의를 실행하고 값은 파라미터로 전달한다(NFR-SEC-05) |
| 가이드 §6 | Level 1 → Level 2 전환 기준(§1), 객체 경계(§4), 유스케이스 = 객체 하나(§5) |
| 서브시스템 8개 | §4의 8행. 협업 문서 §1과 같은 코드로 대조한다(스크립트 §16) |

이 문서가 정하지 않는 ID는 설계 인덱스(docs/design/README.md §3)의 다른 행이 받는다.

## 10. 확인

```bash
bash tools/verify-trace.sh            # §10(관련 ID C-01·C-02·C-04 인용) + §16(Level 2, S 행 대조)
awk -F"|" "{gsub(/ /,\"\",$2); if ($2 ~ /^S[0-9]/) print $2}" docs/design/01-architecture.md | sort -u
```

두 번째 명령의 결과가 협업 문서 §1의 8행 코드와 같아야 한다. 검증 결과는 진행 기록(WBS-2.3 행)에 적는다.

### 남은 의문 (다음 작업에서 정한다)

- 응답 구분 세 칸의 HTTP 코드: WBS-2.7(API 설계).
- Level 3 도메인 계약의 메서드 이름과 저장 형태: WBS-2.5. 커밋 경계의 SQL 단위: WBS-2.6.
- 클라이언트 화면 객체 13개 목록과 편집기·경고 처리: WBS-2.12.
- R 계층이 쓰는 라이브러리(형식 검사, 해시, 편집기, 클라이언트 구성 요소): WBS-2.4(C-05).
- Level 2 객체 사이의 호출이 Level 1 §2 순서와 갈리는 경우: 협업 문서가 기준이므로 이 문서가 따른다. 갈린 지점을 찾으면 결정 기록에 정정을 적는다.
