# 설계 문서 인덱스 (WBS-2.2)

진행 기록은 `docs/WBS.md` 하나가 기준이다(결정 기록 2026-10-24). 이 문서(§3 표)는 WBS 관련 ID 열에서 **파생된 뷰**다. 뷰와 기준이 갈리면 기준(WBS)이 맞고 인덱스가 틀린 것이므로 §15 대조가 틀린 쪽을 지적한다.

## 1. 추적 규칙

1. **기준**: WBS 행의 `관련 요구사항·유스케이스 ID` 열. 인덱스 §3 표는 같은 내용에서 만들었다(생성: `python3 tools/build-index.py`). WBS 관련 ID 열을 바꾸면 인덱스 §3을 다시 생성하고 스크립트로 대조한다.
2. **한 ID = 한 행**: 유스케이스(목록 문서 §6) + WBS 행 + 테스트 + 설계 문서가 요구사항 ID 열에서 한 행으로 만난다(work-order §2).
3. **설계 책임 열**: 그 ID를 설계에서 실제로 다루는 WBS 행. 둘 이상 둘 수 있다 — 저장 형태와 판정과 표시가 다른 문서에 있기 때문이다. 표시 책임과 실행 책임 분리(결정 기록)를 설계에서도 같은 기준으로 쓴다. 열의 첫 행이 주된 책임(판정을 정하는 문서)이다.
4. **WBS(1·3·4·5단계) 열**: 그 ID를 인용한 다른 단계 WBS 행. 1단계 행은 유스케이스 기술서 산출물(각 유스케이스 파일)을 가리키고 목록 문서 §6 추적표와 같은 행이다.
5. **전체 주장 행**: "전체 57개 ID"처럼 관련 ID 열을 전체로 적힌 행은 ID별 행에 나타나지 않는다. 그 행은 §5에 선언하고 스크립트 §15는 관련 ID 열에 **명시적으로 적힌 ID**만으로 대조한다.
6. **유스케이스 열**: 목록 문서 §6의 유스케이스 열에서 주된 유스케이스 코드 하나를 옮겨 적는다. 주된 코드가 없으면 목록 문서 열의 표현을 그대로 쓴다("모든 화면 유스케이스", "모든 중단점") 또는 "유스케이스 밖"으로 둔다. 확인 기준: 인덱스의 열 값이 목록 문서 열에 들어 있어야 한다(스크립트 §15). 테스트 이름 열은 목록 문서 §6이 받는다(NFR-QA-01: 테스트 이름에 요구사항 ID).
7. **설계 문서 형식은 자유**(work-order §2). 각 설계 문서가 끝나면 그 문서의 관련 ID 열(ID별 섹션)에 ID가 적혀 있어야 한다(스크립트 §10).

## 2. 설계 문서 목록

| WBS ID | 설계 문서(계획 경로) | 다루는 범위 | 선행 |
|---|---|---|---|
| WBS-2.1 | docs/WBS.md | 진행 기록 기준(43개 행) | — |
| WBS-2.2 | docs/design/README.md | 이 인덱스와 추적 규칙 | WBS-2.1 |
| WBS-2.3 | docs/design/01-architecture.md | 요청 경로 R 계층, S1~S8 서브시스템, Level 2 객체 경계, 구현 경로 | WBS-2.2 |
| WBS-2.4 | docs/design/02-libraries.md | 라이브러리 선택과 고른 이유(C-05), 대안 | WBS-2.3 |
| WBS-2.5 | docs/design/03-data-model.md + 실행 파일 docs/design/03-data-model.sql(확인: tools/check-data-model.sh, 스크립트 §17) | 테이블·제약·인덱스·보존, 테스트 DB | WBS-2.4 |
| WBS-2.6 | docs/design/04-transactions.md | 커밋 경계(중단점 34개), 확정 시점 판정 | WBS-2.5 |
| WBS-2.7 | docs/design/05-api.md | 중단점 ↔ API 1:1, 요청 필드 ↔ Payload, 응답 구분 | WBS-2.6 |
| WBS-2.8 | docs/design/06-permission.md | 권한 규칙표 40칸 판정 순서, 세 응답 구분 | WBS-2.3 |
| WBS-2.9 | docs/design/07-security.md | 인증·세션 판정, 비밀번호 처리, CSRF, XSS, 질의 해석 금지, 서버 입력 검증 | WBS-2.4, WBS-2.8 |
| WBS-2.10 | docs/design/08-search.md | 한국어 부분 일치, 발췌·강조, 주소 재현, 검색 준비 단계 | WBS-2.5, WBS-2.6, WBS-2.4 |
| WBS-2.11 | docs/design/09-performance.md | 1만 건 확인 방법, 인덱스, 목록·검색 질의 | WBS-2.5, WBS-2.10 |
| WBS-2.12 | docs/design/10-frontend.md | 화면 목록, 편집기, 경고, 폭 360px, 표시 책임 | WBS-2.3, WBS-2.4 |
| WBS-2.13 | docs/design/11-operations.md | 설치·실행·첫 관리자, 값 출처 | WBS-2.4, WBS-2.5 |
| WBS-2.14 | docs/DESIGN-DONE.md | 설계 종결 확인(57개 ID) | WBS-2.2~WBS-2.13 |

3단계(tests/), 4단계(README), 5단계(구현 경로)는 §3 표의 마지막 열과 §5에서 대조한다.

## 3. 요구사항 ID별 설계 책임 (57 행)

열: `요구사항 ID | 주된 유스케이스 | 설계 책임 WBS(2단계) | WBS(1·3·4·5단계 인용)`

| 요구사항 ID | 주된 유스케이스 | 설계 책임 WBS(2단계) | WBS(1·3·4·5단계 인용) |
|---|---|---|---|
| FR-AUTH-01 | UC-MEM-01 | WBS-2.5, WBS-2.9, WBS-2.12 | WBS-1.2, WBS-5.2 |
| FR-AUTH-02 | UC-AUT-01 | WBS-2.9 | WBS-1.3, WBS-5.2 |
| FR-AUTH-03 | UC-AUT-02 | WBS-2.9 | WBS-1.4, WBS-5.2 |
| FR-AUTH-04 | UC-AUT-01 | WBS-2.9 | WBS-1.3, WBS-5.2 |
| FR-AUTH-05 | UC-AUT-01 | WBS-2.5, WBS-2.9, WBS-2.11 | WBS-1.3, WBS-5.2 |
| FR-PERM-01 | UC-READ-01 | WBS-2.8 | WBS-1.4~13, WBS-3.2, WBS-5.3 |
| FR-PERM-02 | UC-POST-02 | WBS-2.8 | WBS-1.8, WBS-3.2, WBS-5.3 |
| FR-PERM-03 | UC-POST-03 | WBS-2.8 | WBS-1.9, WBS-3.2, WBS-5.3 |
| FR-PERM-04 | UC-ADM-03 | WBS-2.8 | WBS-1.12, WBS-3.2, WBS-5.3 |
| FR-PERM-05 | UC-POST-01 | WBS-2.8 | WBS-1.7, WBS-1.8, WBS-3.2, WBS-5.3 |
| FR-PERM-06 | UC-READ-01 | WBS-2.7, WBS-2.8, WBS-2.12 | WBS-1.5~12, WBS-3.2, WBS-5.3, WBS-5.7 |
| FR-CAT-01 | UC-READ-01 | WBS-2.5, WBS-2.7, WBS-2.11, WBS-2.12 | WBS-1.5, WBS-1.10, WBS-5.4 |
| FR-CAT-02 | UC-ADM-01 | WBS-2.5~7, WBS-2.12 | WBS-1.10, WBS-5.4 |
| FR-CAT-03 | UC-ADM-01 | WBS-2.5~7, WBS-2.12 | WBS-1.10, WBS-5.4 |
| FR-CAT-04 | UC-ADM-01 | WBS-2.5~7, WBS-2.12 | WBS-1.10, WBS-5.4 |
| FR-CAT-05 | UC-ADM-01 | WBS-2.5~7 | WBS-1.10, WBS-5.4 |
| FR-CAT-06 | UC-ADM-02 | WBS-2.5~7 | WBS-1.11, WBS-5.4 |
| FR-CAT-07 | UC-ADM-01 | WBS-2.5, WBS-2.13 | WBS-1.10, WBS-5.4 |
| FR-POST-01 | UC-READ-01 | WBS-2.5, WBS-2.7, WBS-2.11, WBS-2.12 | WBS-1.5, WBS-5.5 |
| FR-POST-02 | UC-READ-01 | WBS-2.5~7, WBS-2.12 | WBS-1.5, WBS-1.6, WBS-5.5 |
| FR-POST-03 | UC-POST-01 | WBS-2.5~8 | WBS-1.7, WBS-5.5 |
| FR-POST-04 | UC-POST-01 | WBS-2.4, WBS-2.5, WBS-2.12 | WBS-1.7, WBS-1.8, WBS-5.5, WBS-5.7 |
| FR-POST-05 | UC-POST-02 | WBS-2.5~7, WBS-2.12 | WBS-1.8, WBS-5.5 |
| FR-POST-06 | UC-POST-03 | WBS-2.5~7, WBS-2.12 | WBS-1.8, WBS-1.9, WBS-5.5 |
| FR-POST-07 | UC-POST-01 | WBS-2.4, WBS-2.5, WBS-2.7, WBS-2.9, WBS-2.12 | WBS-1.7, WBS-1.8, WBS-5.5 |
| FR-POST-08 | UC-POST-01 | WBS-2.4, WBS-2.12 | WBS-1.7, WBS-1.8, WBS-5.5, WBS-5.7 |
| FR-POST-09 | UC-POST-01 | WBS-2.4, WBS-2.5, WBS-2.12 | WBS-1.7, WBS-5.5, WBS-5.7 |
| FR-SRCH-01 | UC-SEARCH-01 | WBS-2.7, WBS-2.10 | WBS-1.6, WBS-5.6 |
| FR-SRCH-02 | UC-SEARCH-01 | WBS-2.5, WBS-2.10, WBS-2.11 | WBS-1.6, WBS-5.6 |
| FR-SRCH-03 | UC-SEARCH-01 | WBS-2.4, WBS-2.10 | WBS-1.6, WBS-5.6 |
| FR-SRCH-04 | UC-SEARCH-01 | WBS-2.5, WBS-2.10, WBS-2.11 | WBS-1.6, WBS-5.6 |
| FR-SRCH-05 | UC-SEARCH-01 | WBS-2.10 | WBS-1.6, WBS-5.6 |
| FR-SRCH-06 | UC-SEARCH-01 | WBS-2.10, WBS-2.12 | WBS-1.6, WBS-5.6 |
| FR-SRCH-07 | UC-SEARCH-01 | WBS-2.7, WBS-2.10, WBS-2.12 | WBS-1.6, WBS-5.6 |
| FR-SRCH-08 | UC-SEARCH-01 | WBS-2.5, WBS-2.10, WBS-2.11 | WBS-1.6, WBS-5.6 |
| FR-ADM-01 | UC-ADM-04 | WBS-2.5, WBS-2.7, WBS-2.12, WBS-2.13 | WBS-1.13, WBS-5.8 |
| FR-ADM-02 | UC-ADM-04 | WBS-2.5~8 | WBS-1.13, WBS-5.8 |
| FR-ADM-03 | UC-ADM-04 | WBS-2.5~9 | WBS-1.13, WBS-5.8 |
| FR-ADM-04 | UC-ADM-04 | WBS-2.5~8 | WBS-1.13, WBS-5.8 |
| FR-ADM-05 | UC-ADM-05 | WBS-2.4, WBS-2.5, WBS-2.7, WBS-2.9, WBS-2.13 | WBS-1.14, WBS-4.1, WBS-5.8 |
| NFR-SEC-01 | UC-MEM-01 | WBS-2.5, WBS-2.9 | WBS-1.2, WBS-1.3, WBS-1.14, WBS-5.2 |
| NFR-SEC-02 | UC-AUT-01 | WBS-2.5, WBS-2.9 | WBS-1.3, WBS-1.4, WBS-1.13, WBS-5.2 |
| NFR-SEC-03 | UC-AUT-02 | WBS-2.7, WBS-2.9 | WBS-1.2, WBS-1.4, WBS-1.7~12, WBS-5.3 |
| NFR-SEC-04 | UC-READ-01 | WBS-2.9, WBS-2.10, WBS-2.12 | WBS-1.5~8, WBS-1.10, WBS-1.13 |
| NFR-SEC-05 | UC-SEARCH-01 | WBS-2.9, WBS-2.10 | WBS-1.6, WBS-1.9, WBS-5.3 |
| NFR-SEC-06 | UC-MEM-01 | WBS-2.7~9 | WBS-1.2, WBS-1.3, WBS-1.7~13, WBS-3.2, WBS-5.3 |
| NFR-SEC-07 | UC-POST-01 | WBS-2.4, WBS-2.9 | WBS-1.7, WBS-1.8, WBS-1.10 |
| NFR-PERF-01 | UC-READ-01 | WBS-2.5, WBS-2.10, WBS-2.11 | WBS-1.5, WBS-1.6, WBS-5.6 |
| NFR-UX-01 | UC-MEM-01 | WBS-2.7, WBS-2.12 | WBS-1.4~13, WBS-5.7 |
| NFR-UX-02 | 모든 화면 유스케이스 | WBS-2.12 | WBS-1.4~13, WBS-5.7 |
| NFR-QA-01 | 모든 중단점 | WBS-2.6 | WBS-3.1, WBS-3.3, WBS-5.9 |
| NFR-OPS-01 | UC-ADM-05 | WBS-2.4, WBS-2.13 | WBS-1.14, WBS-3.3, WBS-4.1, WBS-5.1 |
| C-01 | 유스케이스 밖 | WBS-2.3, WBS-2.4 | WBS-5.1 |
| C-02 | 유스케이스 밖 | WBS-2.3, WBS-2.4, WBS-2.12 | WBS-5.7 |
| C-03 | UC-ADM-05 | WBS-2.4, WBS-2.13 | WBS-1.14, WBS-4.1, WBS-5.1 |
| C-04 | 유스케이스 밖 | WBS-2.3, WBS-2.5 | WBS-3.3 |
| C-05 | 유스케이스 밖 | WBS-2.2, WBS-2.4 | — |

## 4. 읽는 방법

- 설계 책임 열의 첫 행이 주된 책임이다. 예: FR-CAT-01 → WBS-2.5(계층과 순서 값) → WBS-2.7(트리 응답) → WBS-2.11(1만 건 확인) → WBS-2.12(트리 렌더링). 저장 형태와 제시와 확인이 다른 문서에 있으므로 하나로 합치지 않는다.
- NFR-QA-01 행의 설계 책임이 WBS-2.6인 이유: 테스트 경계 = 중단점은 커밋 경계 설계에서 정해지고, 테스트 계획(3단계)은 그 경계를 이어받는다.
- WBS-2.2(C-05)는 인덱스 자기 자신의 행이다. C-05의 주된 책임은 WBS-2.4(라이브러리 선택과 이유)이고, 인덱스는 선택된 라이브러리와 대안을 파일마다 적힌 이유로 대조한다(스크립트 §10).

## 5. 전체 주장으로 피착하는 행

관련 ID 열을 "전체"로 적힌 행은 ID별 행에 나타나지 않는다. §15는 관련 ID 열에 명시적으로 적힌 ID만 대조하고, 이 열거 행은 파일 이름으로 대조한다.

| WBS ID | 전체 주장 | 확인 |
|---|---|---|
| WBS-1.1 | 전체 57개 ID(유스케이스·WBS·테스트 매핑) | 스크립트 §1(57개 행) + §6(번호 대조) |
| WBS-1.15 | 전체 UC(가이드 §6) — 요구사항 ID를 명시적으로 적힌 행이 없다 | 스크립트 §8(협업 문서 다섯 요소 + 패턴 + 격리 검증) |
| WBS-2.2 | 전체 57개 ID(설계 매핑) | 스크립트 §11(57개 행) + §15 |
| WBS-2.6 | 전체 중단점 UC-*-P*(34개) | 스크립트 §4(중단점 목록표) |
| WBS-3.1 | 전체 57개 ID(테스트 이름 규칙 = 테스트 파일 이름) | 스크립트 §12(전략 문서 행 34개 + ID 대조) |
| WBS-4.2 | 전체 57개 ID(최종 일관성) | 스크립트 §1~§16 전체 통과 |
| WBS-5.9 | 전체 중단점 34개 | 스크립트 §14(테스트 파일 이름 대조) |

## 6. 확인

```bash
bash tools/verify-trace.sh            # §11(인덱스 57개 행) + §15(인덱스 열과 WBS 관련 ID 열 양방향 대조) + §24(설계 종결 확인)
python3 tools/build-index.py | diff - <(grep -E '^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \| ' docs/design/README.md)
```

두 번째 명령은 §3 표 열이 WBS 관련 ID 열에서 파생된 것과 같은 집합인지 확인한다(§15는 범위를 풀어 대조하고, 이 명령은 표를 그대로 대조한다).

```bash
bash tools/check-design-done.sh       # 문서 ID별 책임 표 ↔ 이 인덱스 매핑 집합 대조(§D) + home/남은 의문 재계산(§C·§F) + 문서 사이 참조(§E)
```
