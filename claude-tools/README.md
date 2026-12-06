# claude-tools: Claude 가 쓴 스크립트 (모델이 쓴 것이 아니다)

| 파일 | 무엇 |
|---|---|
| `screenshots/take-screenshots.mjs` | `screenshots/` 의 화면 10장을 만든 Playwright 스크립트. 게시판 API 로 예시 데이터(회원 3명 `@example.com`, 글 11개, 카테고리 3개, 첨부 1개)를 넣고 화면을 찍는다. 회원 비밀번호는 이 예시용으로 지은 값이다 |
| `screenshots/run-screenshots-in-vm.sh` | 위 스크립트를 실행한 셸 스크립트. 평가에 쓴 Linux VM 안에서 `model-output/` 과 같은 코드(빌드한 사본)를 새 DB `board_shots`, 포트 4100 으로 띄우고 스크립트를 돌린 뒤 서버를 내린다. 관리자 비밀번호는 실행할 때 만들어 VM 안에만 둔다 |

두 스크립트는 2026-12-07 에 이 저장소를 공개하면서 썼다. 경로(`~/eval-flash3`, VM 이름 `board-a`, `limactl` 위치)는 그때의 실험 환경 것이라 그대로는 다른 곳에서 돌지 않는다.

이 저장소에 없는 Claude 쪽 도구: 에이전트에게 작업을 하나씩 맡기고 검사, 병합한 실행 스크립트(코디네이터), 끝난 뒤의 평가 스크립트(설치부터 e2e 까지, 권한 검사, 블랙박스 요청 153개)는 실험 환경에 있고 여기에는 싣지 않았다.
