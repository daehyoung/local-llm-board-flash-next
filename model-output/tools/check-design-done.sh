#!/usr/bin/env bash
# WBS-2.14 설계 종결 확인 harness.
# 기준은 docs/WBS.md(진행 기록)이고 docs/design/README.md §3 표는 그 뷰다(추적 규칙 1).
# 확인 항목:
#  A) 2단계 행 14개가 모두 완료이고 산출물 파일이 있다
#  B) 요구사항 ID 57개의 설계 home(인덱스 열의 첫 행) 문서에 그 ID가 ID별 책임 행이나 ID 섹션 제목으로 있다
#  C) DESIGN-DONE §2 표(home 수 / 남은 의문 행 / 열린 의문 행)가 문서에서 재계산한 값과 같나
#  D) 각 설계 문서의 ID별 책임 표(또는 ID 섹션) ↔ 인덱스 매핑 집합 대조 — 인덱스 자기 자신은 뷰라 제외
#  E) 문서 사이 참조(WBS-2.x §N, 별명 §N)가 대상 문서의 실재 섹션인가
#  F) DESIGN-DONE §3(문서별 home ID 목록)·§5(열린 의문)이 재계산과 같나. 열린 = 대기 단계 WBS 행을 참조한 행
#  G) 테스트 열: ID마다 테스트 이름 하나(NFR-QA-01은 표 자체가 기준). 예외 세 종류 확인
#  H) 비밀값 없음(환경 변수 이름만)
#  I) 각 설계 문서의 확인 명령과 harness 파일 존재
#  J) work-order §2 산출물 항목(아키텍처·데이터·API·화면·C-05)이 DESIGN-DONE에 있음
# 재계산은 문서에서 읽은 값만으로 한다. 문서가 적힌 값과 재계산이 갈리면 실패(exit 1).
set -u
req="docs/requirements.md"; idx="docs/design/README.md"; wbs="docs/WBS.md"; list="docs/usecase/README.md"
dd="docs/DESIGN-DONE.md"
tmp=".tmp-check"; mkdir -p "$tmp"
fail=0

wbsnums() {
  for part in $(echo "$1" | tr "," " "); do
    case "$part" in
      WBS-*~*) base=${part#WBS-}; pre=${base%%.*}; rest=${base#*.}; lo=${rest%%~*}; h=${rest##*~}; hi=${h#*.}; i=$lo
        while [ "$i" -le "$hi" ]; do echo "WBS-$pre.$i"; i=$((i+1)); done ;;
      WBS-*) echo "$part" ;;
    esac
  done
}

declare -A outp st
while IFS= read -r line; do
  [ -n "$line" ] || continue
  id=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}')
  [ -n "$id" ] || continue
  outp[$id]=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}' | tr ',' ' ' | tr '+' ' ' | awk '{print $1}' | sed 's/(.*//')
  st[$id]=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$7); print $7}')
done < <(grep "^| WBS-" "$wbs")

# WBS 관련 ID 열(기준)을 풀어 WBS 행 ↔ ID 매핑으로 만든다
: > "$tmp/dd_assign.txt"
while IFS= read -r line; do
  wid=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}')
  rel=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')
  for part in $(echo "$rel" | tr "," " "); do
    case "$part" in
      WBS-*) continue ;;
      FR-[A-Z]*-[0-9][0-9]|NFR-[A-Z]*-[0-9][0-9]|C-[0-9][0-9]) echo "$wid $part" >> "$tmp/dd_assign.txt" ;;
      FR-[A-Z]*-[0-9][0-9]~[0-9][0-9]|NFR-[A-Z]*-[0-9][0-9]~[0-9][0-9]|C-[0-9][0-9]~[0-9][0-9])
        pre=$(echo "$part" | sed 's/-[0-9][0-9]~.*//'); lo=$(echo "$part" | sed 's/.*-\([0-9][0-9]\)~.*/\1/'); hi=$(echo "$part" | sed 's/.*~//')
        i=$lo
        while [ "$i" -le "$hi" ]; do printf '%s %s-%02d\n' "$wid" "$pre" "$i" >> "$tmp/dd_assign.txt"; i=$((i+1)); done
        ;;
    esac
  done
done < <(grep "^| WBS-" "$wbs")

# A)
stage2=$(grep -c "^| WBS-2\." "$wbs"); done2=0
for w in $(grep "^| WBS-2\." "$wbs" | awk -F"|" '{gsub(/ /,"",$2); print $2}'); do
  [ "${st[$w]}" = "완료" ] && done2=$((done2+1))
  [ -f "${outp[$w]}" ] || { echo "A 실패: 산출물 파일 없음 $w (${outp[$w]})"; fail=1; }
done
echo "A) 2단계 행 $stage2개 / 완료 $done2개 / 산출물 파일 존재"

# B) home 문서 확인 + 문서별 home 집합 저장
: > "$tmp/dd_home.txt"
n=0
for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b|\bC-[0-9]{2}\b' "$req" | sort -u); do
  n=$((n+1))
  row=$(grep "^| $id |" "$idx" | head -1)
  [ -n "$row" ] || { echo "B 실패: 인덱스 행 없음 $id"; fail=1; continue; }
  dcell=$(echo "$row" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}')
  home=$(wbsnums "$dcell" | head -1)
  d="${outp[$home]}"
  [ -f "$d" ] || { echo "B 실패: home 문서 없음 $id ($d)"; fail=1; continue; }
  secrow=$(awk '/^## [0-9]+\. *(요구사항 ID별|이 문서가 다루는 요구사항 ID)/{f=1;next} /^## /{f=0} f' "$d" | grep -oE "^\| $id \|")
  headsec=$(grep -oE "^## [0-9]+\. $id" "$d")
  if [ -z "$secrow" ] && [ -z "$headsec" ]; then echo "B 실패: home 문서의 ID별 책임 표/섹션에 ID 없음 $id ($d)"; fail=1; fi
  echo "$d $id" >> "$tmp/dd_home.txt"
done
echo "B) 설계 home $n개 확인(주된 책임 = 인덱스 열의 첫 행)"

# D) 문서 ID별 책임 표 ↔ 인덱스 매핑
ddocs=0
for w in $(grep -E '^\| WBS-2\.' "$wbs" | awk -F"|" '{gsub(/ /,"",$2); print $2}' | sort -t. -k2 -n); do
  [ "$w" = "WBS-2.2" ] && continue   # 인덱스 자기 자신의 행: 인덱스는 뷰다(스크립트 §15가 대조)
  d="${outp[$w]}"; [ -f "$d" ] || continue
  case "$d" in docs/design/[0-9]*) ;; *) continue ;; esac
  ddocs=$((ddocs+1))
  want=$(awk -v w="$w" '$1==w {print $2}' "$tmp/dd_assign.txt" | sort -u)
  got=$(awk '/^## [0-9]+\. *(요구사항 ID별|이 문서가 다루는 요구사항 ID)/{f=1;next} /^## /{f=0} f' "$d" | grep -oE '^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \|' | sed 's/^| //; s/ |$//')
  heads=$(grep -oE '^## [0-9]+\. (FR|NFR|C)-[A-Z]*-?[0-9]{2}' "$d" | grep -oE '(FR|NFR|C)-[A-Z]*-?[0-9]{2}')
  got=$(printf '%s\n' "$got" "$heads" | grep -v '^$' | sort -u)
  [ "$want" = "$got" ] || { echo "D 실패: 문서 ID 집합과 인덱스 매핑 다름 ($w $d)"; echo "  인덱스만: $(comm -23 <(echo "$want") <(echo "$got") | tr '\n' ' ')"; echo "  문서만: $(comm -13 <(echo "$want") <(echo "$got") | tr '\n' ' ')"; fail=1; }
done
echo "D) 문서 ID별 책임 표 ↔ 인덱스 매핑 대조 $ddocs개 문서(인덱스 제외)"

# C/F) DESIGN-DONE 표와 재계산 대조
if [ ! -f "$dd" ]; then echo "C/F) DESIGN-DONE가 없어 표 대조 생략"; fail=1; else
  sec2=$(awk '/^## 2\. /{f=1;next} /^## /{f=0} f' "$dd")
  sec3=$(awk '/^## 3\. /{f=1;next} /^## /{f=0} f' "$dd")
  sec5=$(awk '/^## 5\. /{f=1;next} /^## /{f=0} f' "$dd")
  : > "$tmp/dd_open.txt"
  rows2=$(echo "$sec2" | grep '^| docs/design/')
  tot=0; opn=0; bad=0
  while IFS= read -r line; do
    f=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}')
    c3=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$3); print $3}')
    c4=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}')
    c5=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')
    w=$(grep "^$f " "$tmp/dd_home.txt" | wc -l)
    q=0; o=0
    while IFS= read -r bl; do
      q=$((q+1))
      pr=""
      for x in $(echo "$bl" | grep -oE 'WBS-[0-9]+\.[0-9]+'); do
        if [ "${st[$x]}" != "완료" ]; then pr=$x; break; fi
      done
      [ -z "$pr" ] && continue
      o=$((o+1)); echo "$f $pr" >> "$tmp/dd_open.txt"
    done < <(awk '/^#.*남은 의문/{f=1;next} /^#/{f=0} f && /^- /' "$f")
    tot=$((tot+q)); opn=$((opn+o))
    [ "$c3" = "$w" ] || { echo "C 실패: §2 home 수 불일치 $f (문서 '$c3' / 재계산 '$w')"; fail=1; bad=$((bad+1)); }
    [ "$c4" = "$q" ] || { echo "C 실패: §2 남은 의문 행 불일치 $f (문서 '$c4' / 재계산 '$q')"; fail=1; bad=$((bad+1)); }
    [ "$c5" = "$o" ] || { echo "C 실패: §2 열린 의문 행 불일치 $f (문서 '$c5' / 재계산 '$o')"; fail=1; bad=$((bad+1)); }
    want3=$(grep "^$f " "$tmp/dd_home.txt" | awk '{print $2}' | sort)
    got3=$(echo "$sec3" | grep "^| $f |" | head -1 | awk -F"|" '{gsub(/^ +| +$/,"",$3); print $3}' | tr ',' '\n' | grep -v '^$' | sort)
    [ "$want3" = "$got3" ] || { echo "F 실패: §3 home ID 목록 불일치 $f"; fail=1; bad=$((bad+1)); }
  done < <(echo "$rows2")
  [ "$bad" = 0 ] || fail=1
  echo "C) §2 표 $(echo "$rows2" | wc -l)행 재계산과 같음 / 합계 home $(echo "$rows2" | awk -F"|" '{gsub(/^ +| +$/,"",$3); s+=$3} END{print s}') 의문 $tot 열린 $opn (닫힌 $((tot-opn)))"
  sort "$tmp/dd_open.txt" > "$tmp/dd_open_sorted"
  claim5=$(echo "$sec5" | grep '^| docs/design/' | awk -F"|" '{gsub(/^ +| +$/,"",$2); gsub(/^ +| +$/,"",$4); print $2" "$4}' | sort)
  [ "$(cat "$tmp/dd_open_sorted")" = "$claim5" ] || { echo "F 실패: §5 열린 의문 pairs 대조 불일치"; echo "  재계산: $(cat "$tmp/dd_open_sorted" | tr '\n' ' ')"; echo "  문서:   $(echo "$claim5" | tr '\n' ' ')"; fail=1; }
  echo "F) §5 열린 의문 $(echo "$claim5" | wc -l)행 = 재계산 $opn개 pairs 통과"
fi

# E) 문서 사이 참조
declare -A nick
nick[API]="docs/design/05-api.md"; nick[아키텍처]="docs/design/01-architecture.md"; nick[데이터 모델]="docs/design/03-data-model.md"
nick[협업 문서]="docs/usecase/collaboration.md"; nick[목록 문서]="docs/usecase/README.md"; nick[요구사항]="docs/requirements.md"
nick[권한 판정]="docs/design/06-permission.md"; nick[검색 설계]="docs/design/08-search.md"; nick[클라이언트]="docs/design/10-frontend.md"
nick[운영]="docs/design/11-operations.md"; nick[인덱스]="docs/design/README.md"
refs=0
for f in docs/design/[0-9]*.md; do
  while IFS= read -r m; do
    w=${m%% §*}; sec=${m##*§}; d="${outp[$w]}"
    [ -f "$d" ] || { echo "E 실패: 참조 문서 없음 $f -> $w"; fail=1; continue; }
    refs=$((refs+1))
    grep -qE "^## *${sec}\." "$d" || { echo "E 실패: 참조 섹션 없음 $f -> $w §$sec ($d)"; fail=1; }
  done < <(grep -oE 'WBS-2\.[0-9]+ §[0-9]+' "$f")
  while IFS= read -r m; do
    key=${m%% §*}; sec=${m##*§}; d="${nick[$key]}"
    [ -f "$d" ] || { echo "E 실패: 별명 참조 문서 없음 $f -> $key"; fail=1; continue; }
    refs=$((refs+1))
    grep -qE "^#+ *${sec}\." "$d" || { echo "E 실패: 별명 참조 섹션 없음 $f -> $key §$sec ($d)"; fail=1; }
  done < <(grep -oE '(API|아키텍처|데이터 모델|협업 문서|목록 문서|요구사항|권한 판정|검색 설계|클라이언트|운영|인덱스) §[0-9]+' "$f")
done
echo "E) 문서 사이 참조 $refs개 섹션 실재"

# G) 테스트 열
tn=0; ex=0
for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b|\bC-[0-9]{2}\b' "$req" | sort -u); do
  t=$(grep "^| $id |" "$list" | head -1 | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')
  [ -n "$t" ] || { echo "G 실패: 테스트 열 없음 $id"; fail=1; continue; }
  if [ "$t" = "$id.test.ts" ]; then tn=$((tn+1)); else ex=$((ex+1)); fi
done
[ "$tn" = 50 ] || { echo "G 실패: 테스트 이름 \$id.test.ts $tn개 / 50개 예상"; fail=1; }
[ "$ex" = 7 ] || { echo "G 실패: 예외 $ex개 / 7개 예상(NFR-QA-01, NFR-OPS-01, C-01~05)"; fail=1; }
grep -q '설계 문서' "$dd" || { echo "G 실패: DESIGN-DONE에 테스트 열 예외(설계 문서) 기록 없음"; fail=1; }
echo "G) 테스트 이름 $tn개 + 예외 $ex개(NFR-QA-01 표 자신, NFR-OPS-01 README, C-01~05 설계 문서)"

# H) 비밀값
seclines=$(grep -nE 'PGPASSWORD=[^$ '"'"']' docs/design/*.md docs/DESIGN-DONE.md docs/WBS.md docs/usecase/README.md 2>/dev/null | grep -v "'")
if [ -n "$seclines" ]; then
  echo "H 실패: 문서에 비밀번호 값"; echo "$seclines" | head -3; fail=1
else
  pdoc=$(grep -l 'PGPASSWORD' docs/design/*.md | wc -l)
  echo "H) 비밀값 없음: PGPASSWORD는 환경 변수 이름으로만($pdoc개 문서)"
fi

# I) 확인 명령 + harness 파일
for f in docs/design/[0-9]*.md; do
  grep -q 'tools/verify-trace.sh' "$f" || { echo "I 실패: 확인 명령 섹션 없음 $f"; fail=1; }
  for t in $(grep -oE 'tools/check-[a-z0-9-]+\.sh' "$f" | sort -u); do
    [ -f "$t" ] || { echo "I 실패: harness 파일 없음 $t ($f)"; fail=1; }
  done
done
echo "I) 확인 명령 섹션 + harness $(ls tools/check-*.sh | wc -l)개 파일 존재"

# J) work-order §2 항목
for s in "아키텍처" "데이터" "API" "화면"; do grep -q "$s" "$dd" || { echo "J 실패: work-order §2 항목 미언급($s)"; fail=1; }; done
grep -q 'C-05' "$dd" || { echo "J 실패: 라이브러리 선택과 이유(C-05) 추적 확인 없음"; fail=1; }
echo "J) work-order §2 항목(아키텍처·데이터·API·화면·C-05) DESIGN-DONE에 있음"

echo "---"
[ "$fail" = 0 ] && echo "통과" || echo "실패"
exit $fail
