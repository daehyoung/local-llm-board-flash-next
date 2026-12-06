# local-llm-board-flash-next

로컬 LLM **Qwen3.8 Flash-Next** 가 코딩 에이전트로 만든 게시판 웹앱이다. 사람이 코드를 고치지 않았다.
이 README 는 공개할 때 Claude 가 쓴 설명이다.

## 폴더: 누가 쓴 것인가

| 폴더 | 누가 썼나 | 무엇 |
|---|---|---|
| [`inputs/`](inputs/) | **Claude** (모델에게 준 입력) | 요구사항, 유스케이스 작성 지침과 예시 하나, 에이전트 규칙, 작업 지시서, 구현 기술서, 구현 도중 넣은 변경(라운드 패치). 자세한 것은 [`inputs/README.md`](inputs/README.md) |
| [`model-output/`](model-output/) | **모델** | 게시판 코드(`server/`, `client/`, `e2e/`), 설정 파일, 모델이 쓴 문서(유스케이스, 설계, 작업 기록, 결정 기록), 모델이 쓴 [README](model-output/README.md). 입력 파일 자리(`AGENTS.md`, `docs/requirements.md`, `docs/impl-spec/` 등)는 `inputs/` 를 가리키는 심볼릭 링크다 |
| [`screenshots/`](screenshots/) | **Claude** (공개할 때) | 화면 캡처. 화면 속 회원과 글은 Claude 가 지어 넣은 예시 데이터다(회원은 모두 `@example.com`) |
| [`claude-tools/`](claude-tools/) | **Claude** (공개할 때) | 스크린샷을 만든 스크립트 두 개. 자세한 것은 [`claude-tools/README.md`](claude-tools/README.md) |
| 이 `README.md` | **Claude** | 이 설명 |

`model-output/` 안의 스크립트와 도구(`tools/` 12개, `scripts/smoke.sh`, `e2e/`)는 모두 모델이 썼다. Claude 가 쓴 스크립트는 `claude-tools/` 에만 있다.

`model-output/` 안은 두 판의 모델이 썼다.

| 단계 | 모델 | 쓴 것 |
|---|---|---|
| 설계 (2026-10-22 ~ 10-24) | Qwen3.8 Flash-Next UD-IQ2_XS (2비트), Strata 엔진 | `docs/usecase/` (예시 UC-MEM-01 링크를 뺀 유스케이스 12개, 목록 `README.md`, `collaboration.md`), `docs/design/` 13개, `docs/WBS.md`, `docs/DESIGN-DONE.md`, `tools/` 검사 스크립트 12개, `docs/decisions.md` 의 10월 행 |
| 구현 (2026-12-05 ~ 12-06) | Qwen3.8 Flash-Next UD-IQ3_XXS (3비트), llama.cpp | `server/`, `client/`, `e2e/` 전부, `scripts/smoke.sh`, `package.json`, `package-lock.json`, `playwright.config.ts`, `tsconfig.e2e.json`, `.nvmrc`, `.gitignore`(설계 판에 더함), `docs/WBS-impl.md`, `docs/decisions.md` 의 12월 행, `docs/coverage.md`, `docs/manual-test.md`, `docs/DONE*.md`, `README.md` |

모델이 쓴 파일 안에 남이 넣은 것:
- `docs/WBS-impl.md`: 새 작업 행 몇 줄은 라운드 입력(`inputs/rounds/round3.wbs`, `round4.wbs`)이고, 진척률 줄은 실행 스크립트(코디네이터)가 작업이 병합될 때마다 고쳤다.
- `docs/DONE-round1~3.md`: 내용은 모델이 쓴 작업 완료 보고이고, 이름만 코디네이터가 라운드가 바뀔 때 `DONE.md` 에서 바꿨다.
- `docs/decisions.md`: 공개하면서 한 줄의 개인 홈 경로를 `/home/<user>` 로 바꿨다. 이것 말고 `model-output/` 의 내용은 모델이 쓴 그대로다.

## 스킬

- `inputs/guide-usecase.md` 는 Claude 의 스킬 **usecase-analysis** 를 Claude 가 요약한 문서다. 모델은 이 문서를 읽고 유스케이스를 썼다.
- 모델은 스킬을 직접 불러 쓰지 않았다. 구현 판의 에이전트(pi)가 돈 VM 에는 스킬이 설치되어 있지 않았고, pi 확장도 끈 채로 돌렸다. 설계 판(10월)의 환경은 확인하지 않았다.
- 다른 입력 문서(요구사항, 지시서, 구현 기술서)에는 스킬 이름이 적혀 있지 않고, Claude 가 그것들을 쓸 때 어떤 스킬을 썼는지 기록을 찾지 못했다.

## 화면

| 글 목록 | 글 보기 (마크다운, 첨부) |
|---|---|
| ![글 목록](screenshots/01-post-list.png) | ![글 보기](screenshots/02-post-detail.png) |
| 검색 (강조 표시) | 글 수정 (WYSIWYG 마크다운 편집기) |
| ![검색](screenshots/03-search.png) | ![글 수정](screenshots/05-post-edit.png) |
| 관리자: 카테고리 | 관리자: 회원 |
| ![카테고리 관리](screenshots/08-admin-categories.png) | ![회원 관리](screenshots/09-admin-users.png) |

그 밖의 화면(카테고리 필터, 로그인, 가입, 모바일 폭)은 [`screenshots/`](screenshots/) 에 있다.

## 어떻게 만들어졌나

| | |
|---|---|
| 모델 (구현) | Qwen3.8 Flash-Next, unsloth UD-IQ3_XXS GGUF + MTP 헤드, llama.cpp `llama-server` (Mac Studio M5 Ultra 96 GB, 컨텍스트 262,144) |
| 에이전트 하네스 | pi 1.4.0 (bash, read, write, edit 도구), Linux VM 안에서 실행 |
| 진행 방식 | 구현 작업 20개(I-1.1 ~ I-6.1)를 하나씩 맡기고, 작업마다 코디네이터가 typecheck, test, 커밋, 진행 기록을 검사해서 병합했다. 실패하면 같은 세션에 고침을 최대 6번 준다 |
| 기간 | 2026-12-05 20:38 ~ 2026-12-06 13:25 (KST), 작업 시간 합 16.8시간 |

사람이 끼어든 것(2번): 모델이 띄운 명령이 끝나지 않아 두 번 멈췄고, 사람이 그 명령을 끊었다(watch 모드로 뜬 테스트, 커밋하지 않은 트랜잭션을 남긴 잠금 실험 스크립트). 두 번째에는 원인과 할 일(정리, 환경 확인, `lock_timeout`)을 적은 글을 도구 출력에 넣었다. 16.8시간 가운데 약 8.2시간이 이 기다린 시간이다. 하네스의 bash 도구에 시간 제한이 없었기 때문이다.

끝난 뒤 깨끗한 DB 에서 다시 평가한 결과:
- 설치, typecheck, 테스트, 빌드, migrate, seed, e2e, smoke 모두 통과. 권한 검사 79개 통과.
- 서버 테스트 172개, e2e 테스트 88개. 요구사항 60개 중 59개가 테스트에 나온다.
- 블랙박스 요청 153개 중 FAIL 12개. 남은 결함은 텍스트 칸의 NUL 바이트, 범위를 넘는 큰 숫자 id, 카테고리 삭제와 글 작성이 겹칠 때의 500, 보안 헤더 없음, 없는 이메일 로그인이 빨리 응답하는 것(가입 여부가 드러남) 등이다.

## 실행

`model-output/` 에서 모델이 쓴 [README](model-output/README.md) 대로 한다(Node.js 22, PostgreSQL 17).
`model-output/tools/verify-trace.sh` 는 설계 단계에 모델이 쓴 검사 도구라, 구현 도중 추가된 요구사항(FR-ATT-07, FR-AUTH-06)을 몰라 지금 상태에서는 실패한다. 공개 전 원래 저장소에서도 같게 실패한다.
심볼릭 링크를 쓰므로 Windows 에서는 `git config core.symlinks true` 로 받아야 문서 링크가 살아 있다(앱 실행에는 필요 없다).

## 공개하면서 바꾼 것

- 커밋 이력은 싣지 않았다. 원래 저장소의 커밋 작성자로 파일마다 누가 썼는지 가렸다.
- 모델 저장소의 파일 배치를 `inputs/` 와 `model-output/` 로 나누고, 입력 파일 자리에 심볼릭 링크를 두었다.
- `docs/decisions.md` 한 줄의 개인 홈 경로를 바꿨다. README(이 파일)와 `inputs/README.md`, `screenshots/`, `claude-tools/` 를 더했다.
