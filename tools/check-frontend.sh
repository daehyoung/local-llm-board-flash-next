#!/usr/bin/env bash
# WBS-2.12 실행 확인 - 클라이언트 설계 문서(docs/design/10-frontend.md)의 주장 값이 home과 규칙에서 다시 계산되는지 본다.
# 문서 값이 아니라 실행으로 재계산한다: 폭 예산 산수, code·필드·actions 집합 home 대조, instants·markdown-it·text 조각·URL 규범·dirty 상태 재계산, 화면·중단점 순서, 비밀번호 값 없음(AGENTS 규칙).
# §4 actions와 §9 dirty와 §6 폭 산수는 문서 규칙을 harness로 구현한 대조이고, §5.3·§7·§8·§10은 표준·라이브러리 실행 값이다.
# markdown-it 15.0.3 실행 값은 확인 전용 작업 공간 .tmp-check/에 설치된 패키지에서 얻는다(WBS-2.11 결정, gitignored).
# 실행: bash tools/check-frontend.sh   (통과 exit 0 / 실패 exit 1)
set -u
DOC="docs/design/10-frontend.md"
LIST="docs/usecase/README.md"
COLLAB="docs/usecase/collaboration.md"
API="docs/design/05-api.md"
SEARCH="docs/design/08-search.md"
PERM="docs/design/06-permission.md"
REQ="docs/requirements.md"
WBS="docs/WBS.md"
for f in "$DOC" "$LIST" "$COLLAB" "$API" "$SEARCH" "$PERM" "$REQ" "$WBS" tools/check-frontend.cjs; do
  [ -f "$f" ] || { echo "빠진 파일: $f"; exit 1; }
done
grep -q "^\.tmp-check/" .gitignore 2>/dev/null || { echo "확인 전용 작업 공간이 gitignore에 없다(work-order §2, WBS-2.11 결정)"; exit 1; }
[ -d ".tmp-check/node_modules/markdown-it" ] || { echo "확인 전용 작업 공간에 markdown-it이 없다: npm install --prefix .tmp-check markdown-it@15.0.3"; exit 1; }
for f in "$DOC" tools/check-frontend.cjs tools/check-frontend.sh; do
  grep -qE "PGPASSWORD=[A-Za-z0-9]" "$f" && { echo "비밀번호 값: $f(AGENTS 규칙)"; exit 1; }
done
node tools/check-frontend.cjs "$DOC" "$LIST" "$COLLAB" "$API" "$SEARCH" "$PERM" "$REQ" "$WBS"
exit $?
