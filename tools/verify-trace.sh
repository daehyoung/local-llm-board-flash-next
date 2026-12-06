#!/usr/bin/env bash
# 문서 검증: 요구사항 ID 추적표 … WBS-2.10 검색 설계 ID별 섹션행 + 값 집합·가중치·code 대조(§20) — 문서 검증: 요구사항 ID 추적표, 유스케이스 파일 열, 진행 기록(WBS)와 작업 로그,
# WBS 구조(§9), 완료 작업 산출물 내용(§10), 설계 인덱스(§11), 테스트 계획(§12), README 명령(§13), 구현 산출물(§14), 설계 인덱스 파생 대조(§15), 아키텍처 Level 2 대조(§16), 데이터 모델 문서·실행 파일 대조(§17), WBS-2.6 커밋 경계 중단점 34개 행 대조(§12), WBS-2.7 API 행 34개 + Payload 항 ↔ 요청 필드 대조(§18).
# 실행: bash tools/verify-trace.sh   (통과 exit 0 / 실패 exit 1)
# §12 확장: WBS-2.8 권한 판정 설계의 규칙표 40칸(요구사항 §4 값 대조 + 확인 값 풀이 4칸)과 응답 구분 세 칸 케이스.
set -u
req="docs/requirements.md"
list="docs/usecase/README.md"   # 유스케이스 목록 문서(§6 추적표)
wbs="docs/WBS.md"               # 진행 기록 기준(결정 기록 2026-10-24)
dir="docs/usecase"
fail=0
[ -f "$list" ] || { echo "빠진 문서: $list"; exit 1; }
[ -f "$wbs" ] || { echo "빠진 진행 기록: $wbs"; exit 1; }

# 1) 요구사항 ID가 추적표에 매핑되고 유스케이스·WBS·테스트 열이 비지 않았나
count=0; miss=0
for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b|\bC-[0-9]{2}\b' "$req" | sort -u); do
  count=$((count+1))
  row=$(grep "^| $id |" "$list" | head -1)
  [ -n "$row" ] || { echo "매핑 행 없음: $id"; miss=$((miss+1)); fail=1; continue; }
  blank=$(echo "$row" | awk -F'|' '{for(i=3;i<=5;i++){gsub(/ /,"",$i); if($i=="") print "빈"}}')
  [ -z "$blank" ] || { echo "추적표 빈 열: $id"; miss=$((miss+1)); fail=1; }
done
echo "요구사항 ID $count개 / 매핑 문제 $miss개"

# 추적표에 적힌 ID가 요구사항 기술서에 실제로 있는지(오타 검사)
for id in $(grep -oE '^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//'); do
  grep -q "\b$id\b" "$req" || { echo "추적표 오타: $id"; fail=1; }
done

# 2) 유스케이스 목록표의 파일 열과 실제 파일
uc=0; have=0
for f in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
  uc=$((uc+1))
  fname=$(grep "^| $f |" "$list" | head -1 | awk -F'|' '{gsub(/ /,"",$7); print $7}')
  [ "$fname" = "$f.md" ] || { echo "파일 열 불일치: $f -> $fname"; fail=1; }
  [ -f "$dir/$f.md" ] && have=$((have+1))
done
echo "유스케이스 $uc개 / 파일 존재 $have개"

# 3) 진행 기록: 모든 유스케이스에 행이 있고, 상태 값과 진척률이 실제와 맞나
total=$(grep -c '^| WBS-' "$wbs"); done=0
for f in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
  grep -q "^| WBS-.*docs/usecase/$f.md" "$wbs" || { echo "진행 기록 행 없음: $f"; fail=1; }
done
for st in $(grep '^| WBS-' "$wbs" | awk -F'|' '{gsub(/ /,"",$7); print $7}'); do
  [ "$st" = "완료" ] && done=$((done+1))
  case "$st" in 완료|진행|대기|보류) ;; *) echo "불법 상태: $st"; fail=1;; esac
done
pct=$((done*100/total))
stated=$(grep -oE '진척률: [0-9]+/[0-9]+ \([0-9]+%\)' "$wbs" | head -1)
grep -qE '최종 갱신: [0-9]{4}-[0-9]{2}-[0-9]{2}' "$wbs" || { echo "진행 기록에 최종 갱신 날짜 없음"; fail=1; }
[ "$stated" = "진척률: $done/$total ($pct%)" ] || { echo "진척률 불일치: 문서 '$stated' / 실제 $done/$total ($pct%)"; fail=1; }
grep -q '^### 작업 로그' "$wbs" || { echo "작업 로그 없음"; fail=1; }
echo "진행 기록 행 $total개 / 완료 $done개 ($pct%)"

# 4) 중단점 목록표
p=$(grep -cE '^\| UC-[A-Z]+-[0-9]{2}-P[0-9]' "$list")
[ "$p" -ge 1 ] || { echo "중단점 목록표 없음"; fail=1; }
echo "중단점 목록표 행 $p개 (각 중단점 = 테스트 하나)"

# 5) 작업 로그: 완료 항목이 로그에 있고 적힌 커밋 해시가 실제로 존재하나
logrows=$(grep -cE '^\| [0-9]{4}-[0-9]{2}-[0-9]{2} \| WBS-' "$wbs")
if [ -d .git ]; then
  for row in $(grep -E '^\| WBS-' "$wbs" | awk -F'|' '{gsub(/ /,"",$2); gsub(/ /,"",$7); if($7=="완료") print $2}'); do
    grep -qE "^\| [0-9]{4}-[0-9]{2}-[0-9]{2} \| $row \|" "$wbs" || { echo "작업 로그 항목 없음: $row"; fail=1; }
  done
  for h in $(grep -E '^\| [0-9]{4}-[0-9]{2}-[0-9]{2} \| WBS-' "$wbs" | awk -F'|' '{gsub(/ /,"",$5); print $5}'); do
    git cat-file -e "$h" 2>/dev/null || { echo "작업 로그의 커밋 해시 없음: $h"; fail=1; }
  done
fi
echo "작업 로그 행 $logrows개(커밋 해시 확인)"

# 6) 추적표의 WBS 번호가 진행 기록 표와 맞나
#    WBS 번호는 진행 기록 표에 행이 있어야 하고, 추적표에 적힌 각 유스케이스는
#    그 WBS 번호 행의 산출물 파일로 덮여야 한다. 범위는 번호를 풀어 검사한다.
wbsnums() {
  for part in $(echo "$1" | tr "," " "); do
    case "$part" in
      WBS-*~*)
        base=${part#WBS-}; pre=${base%%.*}; rest=${base#*.}
        lo=${rest%%~*}; h=${rest##*~}; hi=${h#*.}; i=$lo
        while [ "$i" -le "$hi" ]; do echo "WBS-$pre.$i"; i=$((i+1)); done
        ;;
      WBS-*) echo "$part" ;;
    esac
  done
}
declare -A prog
while IFS= read -r line; do
  id=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
  out=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$4); print $4}')
  prog[$id]=$out
done < <(grep "^| WBS-" "$wbs")
checked=0
for row in $(grep -E "^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \| " "$list" | awk -F"|" '{gsub(/ /,"",$3); gsub(/ /,"",$4); if($3 ~ /^UC-/) print $3"|"$4}'); do
  uccol=${row%%|*}; wbscol=${row##*|}
  case "$uccol" in *모든*) continue ;; esac
  nums=$(wbsnums "$wbscol")
  for n in $nums; do
    checked=$((checked+1))
    [ -n "${prog[$n]:-}" ] || { echo "진행 기록 행 없음: $n ($uccol)"; fail=1; }
  done
  for u in $(echo "$uccol" | tr "," " "); do
    u=${u%%(*}
    hit=0
    for n in $nums; do [ "${prog[$n]}" = "docs/usecase/$u.md" ] && hit=1; done
    [ "$hit" = 1 ] || { echo "추적표 불일치: $u -> $wbscol"; fail=1; }
  done
done
echo "추적표 WBS 번호 $checked개 확인 (진행 기록과 대조)"

# 7) 유스케이스 파일: 제목 형식, 필수 섹션 7개, 체크리스트 9항, 중단점 ID가 §4 목록표와 일치
docs=0
for f in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
  file="$dir/$f.md"
  [ -f "$file" ] || continue
  docs=$((docs+1))
  grep -q "^# \[$f\]" "$file" || { echo "제목 형식 아님: $file"; fail=1; }
  for sec in "0. 사전 조건" "1. 기본 흐름" "2. 대안 흐름" "3. 트랜잭션 컨텍스트" "4. 사후 조건" "5. 시스템 경계" "6. 작성 체크리스트"; do
    grep -q "^## $sec" "$file" || { echo "섹션 없음: $file ($sec)"; fail=1; }
  done
  n=$(grep -c '^- \[x\] ' "$file")
  [ "$n" -eq 9 ] || { echo "체크리스트 9항 아님: $file ($n)"; fail=1; }
  main=$(grep -E "^\| $f-P[0-9]+ " "$list" | awk -F'|' '{gsub(/ /,"",$2); print $2}' | sort -u)
  got=$(grep -oE "\[$f-P[0-9]+\]" "$file" | tr -d '[]' | sort -u)
  [ "$got" = "$main" ] || { echo "중단점 불일치: $f (파일: $(echo $got) / 목록표: $(echo $main))"; fail=1; }
  for a in $(grep -oE "\[$f-P[0-9]+-A[0-9]+\]" "$file" | tr -d '[]' | sort -u); do
    base=${a%-A*}
    grep -qx "$base" <<< "$main" || { echo "대안 흐름 참조 중단점이 목록표에 없음: $a"; fail=1; }
  done
done

# 8) Level 1 협업 문서(가이드 §6): 다섯 요소 + 패턴 계산 + 격리 검증 판정 대조
col="$dir/collaboration.md"
if [ ! -f "$col" ]; then
  echo "빠진 문서: $col"; fail=1
else
  for sec in "1. 책임 분담" "2. 협업 순서" "3. 데이터 흐름" "4. 비참여 패턴" "5. 격리 검증"; do
    grep -q "^## $sec" "$col" || { echo "협업 문서 섹션 없음: $col ($sec)"; fail=1; }
  done
  isosec=$(awk '/^## 5\. 격리 검증/,/^## 6/' "$col")
  for uc in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
    grep -q "^### $uc" "$col" || { echo "협업 순서 블록 없음: $uc"; fail=1; }
  done
  single=$(echo "$isosec" | awk -F'|' '{gsub(/ /,"",$2); if($2=="단독") c++} END{print c}')
  [ "$single" -eq 8 ] || { echo "격리 검증 단독 조합 8개 아님 ($single)"; fail=1; }
  bad=$(echo "$isosec" | awk -F'|' '{gsub(/ /,"",$2); gsub(/ /,"",$4); gsub(/ /,"",$5); if($2=="단독" || $2 ~ /^UC-/){ if($4!="O" && $4!="△") print "판정 오류: " $2 " " $3 " (" $4 ")"; if($5=="") print "이유 없음: " $2 " " $3 }}')
  [ -z "$bad" ] || { echo "$bad"; fail=1; }
  patrows=0; exprows=8
  while IFS= read -r row; do
    [ -n "$row" ] || continue
    uc=$(echo "$row" | awk -F'|' '{gsub(/ /,"",$2); print $2}')
    subs=$(echo "$row" | awk -F'|' '{print $3}' | grep -oE 'S[0-9]+' | sort -u)
    n=$(echo "$subs" | wc -l)
    combo=$(echo "$subs" | tr '\n' ',' | sed 's/,$//')
    pat=$(echo "$row" | awk -F'|' '{gsub(/ /,"",$4); print $4}' | head -c 1)
    nonpart=$(echo "$row" | awk -F'|' '{gsub(/ /,"",$5); print $5}')
    [ -n "$nonpart" ] || { echo "비참여 열 없음: $uc"; fail=1; }
    case "$n" in 1) e=A;; 2) e=B;; *) e=C;; esac
    [ "$pat" = "$e" ] || { echo "패턴 계산 불일치: $uc (참여 $n개 -> $e, 문서 '$pat')"; fail=1; }
    grep -qE "^\| $uc \| $combo \| O \|" "$col" || { echo "격리 검증 전체 조합 행 없음: $uc ($combo)"; fail=1; }
    c=$(echo "$isosec" | awk -F'|' '{gsub(/ /,"",$2); if($2=="'"$uc"'") c++} END{print c}')
    [ "$c" -eq $((n + 1)) ] || { echo "격리 검증 행 수 불일치: $uc ($c / $((n + 1)))"; fail=1; }
    patrows=$((patrows + 1)); exprows=$((exprows + n + 1))
  done < <(awk '/^## 5\. 서브시스템과 협업 패턴/,/^## 6/' "$list" | grep -E '^\| UC-[A-Z]+-[0-9]{2} \|')
  tot=$(echo "$isosec" | awk -F'|' '{gsub(/ /,"",$2); if($2=="단독" || $2 ~ /^UC-/) c++} END{print c}')
  [ "$tot" -eq "$exprows" ] || { echo "격리 검증 총 조합 $tot개 / 예상 $exprows개"; fail=1; }
  echo "협업 문서: 섹션 5개 / 패턴 표 $patrows개 대조 / 격리 검증 $tot개(단독 8 + 전체 $patrows + 하나 뺀 $((exprows - 8 - patrows)))"
fi

# 9) WBS 구조: 열 개수, 선행 작업 참조, 검증 방법 실행 명령, 완료 행의 실행 결과
bad=$(awk -F'|' '/^\| WBS-/{
  id=$2; out=$4; rel=$5; st=$7; beg=$8; fin=$9; m=$10; res=$11; note=$12;
  gsub(/ /,"",id); gsub(/ /,"",out); gsub(/ /,"",rel); gsub(/ /,"",st); gsub(/ /,"",beg); gsub(/ /,"",fin); gsub(/ /,"",m); gsub(/ /,"",res); gsub(/ /,"",note);
  if (NF-2 != 11) print "열 개수 불일치: " id " (" NF-2 ")";
  if (out == "") print "산출물 열 없음: " id;
  if (m == "") print "검증 방법 없음: " id;
  if (id ~ /^WBS-[2345]\./ && m !~ /bash|grep|awk|psql|npm|node|git/) print "검증 방법이 실행 명령이 아님: " id;
  if (st == "완료") {
    if (res !~ /^통과/) print "검증 결과가 실행 결과가 아님: " id;
    if (beg == "" || fin == "") print "시작일·완료일 없음: " id;
  }
  if (st == "보류" && note == "") print "보류 사유(비고) 없음: " id;
}' "$wbs")
[ -z "$bad" ] || { echo "$bad"; fail=1; }
for stage in 1 2 3 4 5; do
  c=$(grep -cE "^\| WBS-$stage\." "$wbs")
  [ "$c" -ge 1 ] || { echo "단계 $stage 작업 행 없음"; fail=1; }
done
prebad=""
while IFS= read -r line; do
  id=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
  pre=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$6); print $6}')
  for n in $(wbsnums "$pre"); do
    grep -qE "^\| $n \|" "$wbs" || prebad="$prebad$id -> $n "
  done
done < <(grep "^| WBS-" "$wbs")
[ -z "$prebad" ] || { echo "선행 작업 참조 없음:$prebad"; fail=1; }
for h in "WBS ID | 작업 | 산출물 | 관련 요구사항·유스케이스 ID | 선행 작업 | 상태 | 시작일 | 완료일 | 검증 방법 | 검증 결과 | 비고"; do
  grep -F -q "| $h |" "$wbs" || { echo "WBS 열 머리말 없음(work-order §4)"; fail=1; }
done
echo "WBS 구조: 열 11개 / 단계 5개 / 선행 작업 참조 확인"

# helper: 요구사항 ID 범위(FR-CAT-02~05)를 풀어 나열한다
rangenums() {
  for part in $(echo "$1" | tr "," " "); do
    if [[ "$part" =~ ^((FR|NFR)-[A-Z]+)-([0-9]{2})~([0-9]{2})$ ]]; then
      pre=${BASH_REMATCH[1]}; i=$((10#${BASH_REMATCH[3]})); hi=$((10#${BASH_REMATCH[4]}))
      while [ "$i" -le "$hi" ]; do printf '%s-%02d\n' "$pre" "$i"; i=$((i+1)); done
    elif [[ "$part" =~ ^(FR|NFR)-[A-Z]+-[0-9]{2}$ || "$part" =~ ^C-[0-9]{2}$ ]]; then echo "$part"
    fi
  done
}

# 10) 완료 작업의 산출물: 경로로 적힌 파일이 있고, 관련 ID가 그 파일에 적혀 있나
done_rows=0; path_rows=0
while IFS= read -r line; do
  id=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
  out=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$4); print $4}')
  rel=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$5); print $5}')
  st=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$7); print $7}')
  [ "$st" = "완료" ] || continue
  done_rows=$((done_rows+1))
  case "$out" in docs/*|README.md|src/*|client/*|tests/*) ;; *) continue ;; esac
  path_rows=$((path_rows+1))
  [ -e "$out" ] || { echo "산출물 없음: $id ($out)"; fail=1; continue; }
  case "$out" in *.md) ;; *) continue ;; esac
  ids=$(rangenums "$rel")
  if [ -z "$ids" ]; then
    case "$rel" in *전체*|*모든*) continue ;; esac
    echo "관련 ID 열 없음: $id"; fail=1; continue
  fi
  for i in $ids; do
    grep -q "$i" "$out" || { echo "산출물 문서에 ID 없음: $id $i ($out)"; fail=1; }
  done
done < <(grep "^| WBS-" "$wbs")
echo "완료 산출물 확인: 완료 행 $done_rows개 / 경로로 적힌 산출물 $path_rows개(ID 대조)"

# 11) 설계 문서 인덱스(WBS-2.2): 요구사항 ID마다 설계 작업 행이 있고 그 WBS 행이 진행 기록에 있나
idx="docs/design/README.md"
if [ -f "$idx" ]; then
  n=0; m=0
  for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b|\bC-[0-9]{2}\b' "$req" | sort -u); do
    n=$((n+1))
    row=$(grep "^| $id |" "$idx" | head -1)
    [ -n "$row" ] || { echo "설계 인덱스 매핑 없음: $id"; fail=1; continue; }
    wcol=$(echo "$row" | awk -F'|' '{gsub(/ /,"",$4); print $4}')
    hit=0
    for x in $(wbsnums "$wcol"); do [ -n "${prog[$x]:-}" ] && hit=1; done
    [ "$hit" = 1 ] || { echo "설계 인덱스의 WBS 열이 진행 기록에 없음: $id ($wcol)"; fail=1; continue; }
    m=$((m+1))
  done
  echo "설계 인덱스 매핑 $m/$n"
else
  echo "설계 인덱스(docs/design/README.md): 아직 없음 — WBS-2.2에서 확인"
fi

# 12) 테스트 계획 산출물(WBS-3.1~3.3)이 있을 때 확인 + WBS-2.6 커밋 경계 문서의 중단점 34개 행 대조
 tx="docs/design/04-transactions.md"
 if [ -f "$tx" ]; then
  sec3=$(awk '/^## 3\./,/^## 4\./' "$tx")
  tids=$(echo "$sec3" | grep -oE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' | sed 's/^| //' | sort -u)
  base=$(grep -oE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' "$list" | sed 's/^| //' | sort -u)
  [ "$tids" = "$base" ] || { echo "트랜잭션 문서 중단점 행 대조 불일치"; fail=1; }
  bad=$(echo "$sec3" | awk -F'|' '/^\| UC-[A-Z]+-[0-9]+-P[0-9]+ /{
    id=$2; cls=$3; sql=$4; judge=$5; test=$6;
    gsub(/ /,"",cls); gsub(/ /,"",sql); gsub(/ /,"",judge); gsub(/ /,"",test);
    if (cls !~ /커밋/ && cls !~ /없음/) print "분류 열 없음: " id;
    if (sql == "" || judge == "" || test == "") print "열 비어 있음: " id;
    if (cls ~ /커밋/ && sql !~ /INSERT|UPDATE|DELETE/) print "커밋 행에 실행 문이 없음: " id;
  }')
  [ -z "$bad" ] || { echo "$bad"; fail=1; }
  c=$(echo "$sec3" | grep -cE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+ \| 커밋')
  n=$((p - c))
  [ "$c" -eq 16 ] && [ "$n" -eq 18 ] || { echo "커밋/커밋 없음 분류 대조: 커밋 $c개 / 없음 $n개 (16·18 예상)"; fail=1; }
  echo "트랜잭션 문서: 중단점 행 $p개 대조 + 커밋 $c개/없음 $n개 + 열 채움"
 else
  echo "트랜잭션 문서(docs/design/04-transactions.md) 없음 — WBS-2.6에서 확인"
 fi
 # 12-a) 권한 판정 설계(WBS-2.8): 규칙표 40칸 대조 + 확인 값 풀이 4칸 + 응답 구분 세 칸 + 값 이름/경계 대조
 pm="docs/design/06-permission.md"
 if [ -f "$pm" ]; then
  for sec in "판정 실행 단위" "판정 기준 값 순서" "규칙표 40칸" "세 응답 구분과 케이스 세 칸" "확인 값으로 푸는 기준" "적용 시점" "강등된 회원 케이스" "이 문서가 다루는 요구사항 ID"; do
    grep -q "^## .*${sec}" "$pm" || { echo "권한 판정 섹션 없음: $sec"; fail=1; }
  done
  grep -q "^bash tools/verify-trace.sh" "$pm" || { echo "권한 판정 문서에 확인 명령이 없다(스크립트 확인 대상)"; fail=1; }
  dhdr=$(grep -m1 -E '^\| 규칙표 행 \| 값 이름 \| 비회원 \| 회원 \(자기 글\) \| 회원 \(남의 글\) \| 관리자 \(자기 글\) \| 관리자 \(남의 글\) \| 확인 값 \| 실행 테스트 경계 \| 제시 확인 자리 \|' "$pm")
  [ -n "$dhdr" ] || { echo "규칙표 열 머리말이 요구사항 §4 열과 다르다(값 이름 열을 사이에 둔다)"; fail=1; }
  dsec=$(awk '/^## 3\. 규칙표 40칸/,/^## 4\. 세 응답 구분/' "$pm")
  qsec=$(awk '/^## 4\. 권한 규칙표/,/^## 5\. 비기능/' "$req")
  rows=0; cells=0; po=0; pxx=0; dash=0; col1x=0; col2x=0
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    name=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}')
    qrow=$(echo "$qsec" | grep "^| $name |" | head -1)
    [ -n "$qrow" ] || { echo "권한 판정 표 행이 요구사항 §4에 없음: $name"; fail=1; continue; }
    rows=$((rows+1))
    for i in 1 2 3 4 5; do
      dcell=$(echo "$line" | awk -F"|" -v j=$((3+i)) '{gsub(/^ +| +$/,"",$j); print $j}')
      qcell=$(echo "$qrow" | awk -F"|" -v j=$((2+i)) '{gsub(/^ +| +$/,"",$j); print $j}')
      if [ -z "$dcell" ]; then echo "규칙표 칸 비어 있음: $name 열$i"; fail=1; continue; fi
      cells=$((cells+1))
      [ "$dcell" = "$qcell" ] || { echo "규칙표 칸 대조 불일치: $name 열$i (문서 '$dcell' / 요구사항 '$qcell')"; fail=1; }
      case "$dcell" in
        O) po=$((po+1));;
        X) pxx=$((pxx+1)); if [ $i -eq 1 ]; then col1x=$((col1x+1)); else col2x=$((col2x+1)); fi;;
        —) dash=$((dash+1));;
        *) echo "규칙표 칸 값이 O/X/— 아님: $name 열$i ($dcell)"; fail=1;;
      esac
    done
    vn=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$3); print $3}')
    [ -n "$vn" ] || { echo "값 이름 열 없음: $name"; fail=1; }
    hv=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$9); print $9}')
    [ -n "$hv" ] || { echo "확인 값 열 없음: $name"; fail=1; }
    for pos in 10 11; do
      for tok in $(echo "$line" | awk -F"|" -v j=$pos '{gsub(/^ +| +$/,"",$j); print $j}' | tr ',' ' '); do
        grep -q "^| $tok " "$list" || { echo "테스트 경계·제시 자리가 목록 문서 §4에 없음: $name ($tok)"; fail=1; }
      done
    done
  done < <(echo "$dsec" | grep -E '^\| (글 |카테고리 만들기|회원 목록)')
  [ "$rows" -eq 8 ] || { echo "권한 판정 표 행 $rows개 / 8개 아님"; fail=1; }
  [ "$cells" -eq 40 ] || { echo "규칙표 40칸 아님($cells개)"; fail=1; }
  [ "$dash" -eq 4 ] || { echo "적용 없음(—) 칸 $dash개 / 4개 아님"; fail=1; }
  rsec=$(awk '/^## 5\. 규칙표에 없는/,/^## 6\. 적용 시점/' "$pm")
  rrows=0; ro=0; rx=0
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    v=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')
    case "$v" in O) ro=$((ro+1)); rrows=$((rrows+1));; X) rx=$((rx+1)); rrows=$((rrows+1));; *) echo "풀이 확인 값이 O/X 아님: $line"; fail=1;; esac
    c=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$7); print $7}')
    [ -n "$c" ] || { echo "풀이 칸 케이스 없음: $line"; fail=1; }
  done < <(echo "$rsec" | grep -E '^\| 글 쓰기')
  [ "$rrows" -eq 4 ] || { echo "풀이 확인 값 행 $rrows개 / 4개 아님"; fail=1; }
  [ $((po + pxx + rrows)) -eq 40 ] || { echo "확인 값 합계 $((po+pxx+rrows)) / 40 아님"; fail=1; }
  [ "$col1x" -eq 7 ] || { echo "비회원 열 X 칸 $col1x개 / 7개 아님"; fail=1; }
  [ "$col2x" -eq 10 ] || { echo "로그인한 열 X 칸 $col2x개 / 10개 아님"; fail=1; }
  an=$(grep -m1 '^`actions` 값 집합' docs/design/05-api.md | awk -F': ' '{print $NF}' | sed 's/\..*$//' | tr -d '`' | tr ',' '\n' | tr -d ' ' | sort -u)
  pn=$(echo "$dsec" | grep -E '^\| (글 |카테고리 만들기|회원 목록)' | awk -F"|" '{gsub(/^ +| +$/,"",$3); print $3}' | tr ',' '\n' | tr -d ' ' | sort -u)
  [ "$an" = "$pn" ] || { echo "값 이름 집합 대조 불일치: API($(echo $an | tr '\n' ' ')) / 권한 판정($(echo $pn | tr '\n' ' '))"; fail=1; }
  gsec=$(awk '/^## 4\. 세 응답 구분/,/^## 5\. 규칙표에 없는/' "$pm")
  gcases=0
  for g in "로그인 필요" "권한 없음" "없음"; do
    row=$(echo "$gsec" | grep "^| $g |" | head -1)
    [ -n "$row" ] || { echo "응답 구분 행 없음: $g"; fail=1; continue; }
    cs=$(echo "$row" | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')
    [ -n "$cs" ] || { echo "응답 구분 케이스 없음: $g"; fail=1; continue; }
    gcases=$((gcases+1))
  done
  [ "$gcases" -eq 3 ] || { echo "응답 구분 세 칸 케이스 $gcases개 / 3개 아님"; fail=1; }
  grep -q 'test.ts' "$pm" || { echo "케이스 이름 기준 없음: $pm"; fail=1; }
  echo "권한 판정: 표 행 $rows개 × 열 5개 = $cells칸(표 값 O $po + X $pxx + — $dash) / 확인 값 $((po+pxx+rrows))칸(풀이 $rrows) / X 집계 비회원 $col1x + 로그인한 $col2x / 값 이름 $(printf '%s\n' $pn | grep -c .)개 대조 / 응답 구분 케이스 $gcases개"
 else
  echo "권한 판정 설계(docs/design/06-permission.md) 없음 — WBS-2.8에서 확인"
 fi
 if [ -f docs/test/strategy.md ]; then
  s=$(grep -cE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' docs/test/strategy.md)
  [ "$s" -eq "$p" ] || { echo "테스트 전략 중단점 행 $s개 / 중단점 목록표 $p개 불일치"; fail=1; }
  for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b' "$req" | sort -u); do
    grep -q "$id" docs/test/strategy.md || { echo "테스트 전략에 요구사항 ID 없음: $id"; fail=1; }
  done
  echo "테스트 전략: 중단점 $s개 + 요구사항 ID 대조"
else
  echo "테스트 계획 문서 없음 — WBS-3.1~3.3에서 확인"
fi
if [ -f docs/test/cases-permission.md ]; then
  cells=$(grep -oE '\b[OX]\b' docs/test/cases-permission.md | wc -l)
  [ "$cells" -ge 40 ] || { echo "권한 규칙표 케이스 40칸 미만($cells)"; fail=1; }
  echo "권한 규칙표 케이스 $cells개"
fi
if [ -f docs/test/data.md ]; then
  grep -qE '10000|1만' docs/test/data.md || { echo "테스트 데이터에 1만 건 기준 없음"; fail=1; }
  grep -q 'PGPASSWORD' docs/test/data.md && { echo "테스트 데이터 문서에 비밀값 가능성"; fail=1; }
  echo "테스트 데이터 계획 확인"
fi

# 13) README(WBS-4.1): 명령 블록과 비밀값 없음
if [ -f README.md ]; then
  cmd=$(grep -c '^\s*(npm|bash|psql|git) ' README.md)
  [ "$cmd" -ge 5 ] || { echo "README 명령 $cmd개 / 5개 미만(NFR-OPS-01)"; fail=1; }
  grep -qE 'PGPASSWORD=[^$ ]' README.md && { echo "README에 비밀번호 값"; fail=1; }
  echo "README 명령 $cmd개"
else
  echo "README 없음 — WBS-4.1에서 확인"
fi

# 14) 구현(WBS-5.1~5.9): 완료 행이 있으면 테스트 파일 이름에 요구사항 ID
impl=$(grep -E '^\| WBS-5\.' "$wbs" | awk -F'|' '{gsub(/ /,"",$7); print $7}' | grep -c '완료')
if [ "$impl" -gt 0 ]; then
  [ -d tests ] || { echo "tests/ 없음(구현 완료 행 $impl개)"; fail=1; }
  for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b' "$req" | sort -u); do
    ls tests/"$id".test.ts >/dev/null 2>&1 || { echo "테스트 파일 없음: tests/$id.test.ts"; fail=1; }
  done
  echo "구현 완료 행 $impl개 / 테스트 파일 이름 대조"
else
  echo "구현 단계: 시작하지 않았다(계획만) — 완료 행 0개"
fi

# 15) 설계 인덱스 파생 대조(추적 규칙): 인덱스 §3 열은 WBS 관련 ID 열의 뷰다(집합 동일해야 한다)
if [ -f "$idx" ]; then
  claims="$(while IFS= read -r line; do
    wid=$(echo "$line" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
    rel=$(echo "$line" | awk -F"|" '{print $5}')
    for i in $(rangenums "$rel"); do echo "$i $wid"; done
  done < <(grep "^| WBS-" "$wbs") | sort)"
  rows=0
  while IFS= read -r row; do
    rid=$(echo "$row" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
    uccol=$(echo "$row" | awk -F"|" '{gsub(/^[[:space:]]+|[[:space:]]+$/,"",$3); print $3}')
    dcell=$(echo "$row" | awk -F"|" '{gsub(/ /,"",$4); print $4}')
    ocell=$(echo "$row" | awk -F"|" '{gsub(/ /,"",$5); print $5}')
    rows=$((rows+1))
    wantd=$(echo "$claims" | awk -v id="$rid" '$1==id && $2 ~ /^WBS-2\./ {print $2}' | sort)
    wanto=$(echo "$claims" | awk -v id="$rid" '$1==id && $2 !~ /^WBS-2\./ {print $2}' | sort)
    gotd=$(for x in $(echo "$dcell" | tr "," " "); do wbsnums "$x"; done | sort)
    goto=$(for x in $(echo "$ocell" | tr "," " "); do wbsnums "$x"; done | sort)
    [ "$wantd" = "$gotd" ] || { echo "설계 책임 열 불일치: $rid (WBS 인용: $(echo $wantd) / 인덱스: $(echo $gotd))"; fail=1; }
    [ "$wanto" = "$goto" ] || { echo "다른 단계 열 불일치: $rid (WBS 인용: $(echo $wanto) / 인덱스: $(echo $goto))"; fail=1; }
    trow=$(grep "^| $rid |" "$list" | head -1)
    [ -n "$trow" ] || { echo "추적표 행 없음: $rid"; fail=1; continue; }
    grep -q "$uccol" <<< "$trow" || { echo "유스케이스 열 불일치: $rid ($uccol)"; fail=1; }
  done < <(grep -E "^\| (FR|NFR|C)-[A-Z]*-?[0-9]{2} \| " "$idx")
  for wid in $(grep -E "^\| WBS-" "$wbs" | awk -F"|" '{gsub(/ /,"",$2); print $2}'); do
    grep -q "$wid" "$idx" || { echo "인덱스가 WBS 행을 다루지 않음: $wid"; fail=1; }
  done
  echo "인덱스 파생 대조: 행 $rows개 / WBS 행 43개 / 집합 동일"
fi

# helper: 경로 셀의 항목을 쪼갠다(쉼표와 + 구분)
pathparts() { echo "$1" | tr ',' ' ' | tr '+' ' '; }

# 16) 아키텍처 설계(WBS-2.3): S1~S8 8행(협업 문서 §1과 같은 코드) + Level 2 섹션 + 오케스트레이터 + 구현 경로 대조
arch="docs/design/01-architecture.md"
if [ -f "$arch" ]; then
  for sec in "요청 경로 R 계층" "Level 2 객체 경계" "구현 경로"; do
    grep -q "^## .*${sec}" "$arch" || { echo "아키텍처 섹션 없음: $sec"; fail=1; }
  done
  n=$(grep -cE '^\| S[0-9] ' "$arch")
  [ "$n" -eq 8 ] || { echo "아키텍처 서브시스템 행 $n개 / 8개 아님"; fail=1; }
  acode=$(grep -oE '^\| S[0-9]' "$arch" | sed 's/^| //' | sort -u)
  ccode=$(grep -E '^\| S[0-9] ' "$col" | grep -oE '^\| S[0-9]' | sed 's/^| //' | sort -u)
  [ "$acode" = "$ccode" ] || { echo "아키텍처 S 코드와 협업 문서 §1 대조 불일치: $(echo $acode) / $(echo $ccode)"; fail=1; }
  for uc in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
    grep -q "$uc" "$arch" || { echo "Level 2 오케스트레이터 대조에서 유스케이스 없음: $uc"; fail=1; }
  done
  for wid in $(grep -E '^\| WBS-5\.' "$wbs" | awk -F'|' '{gsub(/ /,"",$2); print $2}'); do
    grep -q "$wid" "$arch" || { echo "구현 경로 대조에서 WBS 행 없음: $wid"; fail=1; continue; }
    p=$(grep "^| $wid " "$wbs" | head -1 | awk -F'|' '{gsub(/^ *| *$/,"",$4); print $4}')
    for tok in $(pathparts "$p"); do
      grep -qF "$tok" "$arch" || { echo "구현 경로가 아키텍처 문서에 없음: $wid ($tok)"; fail=1; }
    done
  done
  echo "아키텍처: S 행 $n개 / 협업 §1 대조 / Level 2 섹션 3개 / 유스케이스 13개 / WBS-5 경로 9행 대조"
else
  echo "아키텍처 설계 문서 없음 — WBS-2.3에서 확인"
fi

# 17) 데이터 모델(WBS-2.5): 문서 §2 표의 테이블 이름이 실행 파일의 CREATE TABLE과 같고, 확인 컬럼이 있고, 비밀값이 없나
dm="docs/design/03-data-model.md"; dmsql="docs/design/03-data-model.sql"
if [ -f "$dm" ] && [ -f "$dmsql" ]; then
  for sec in "테이블 목록" "컬럼 정의" "제약 규칙" "인덱스" "값 형태" "ID별 저장 책임" "테스트 데이터베이스" "확인"; do
    grep -q "^## .*${sec}" "$dm" || { echo "데이터 모델 섹션 없음: $sec"; fail=1; }
  done
  tnames=$(awk '/^## 2\. 테이블 목록/,/^## 3\./' "$dm" | grep -E '^\| [a-z_]+ \|' | cut -d'|' -f2 | tr -d ' ' | sort -u)
  snames=$(grep -oE '^CREATE TABLE [a-z_]+' "$dmsql" | sed 's/^CREATE TABLE //' | sort -u)
  [ "$tnames" = "$snames" ] || { echo "테이블 대조 불일치: 문서($(echo $tnames | tr '\n' ' ')) / 실행 파일($(echo $snames | tr '\n' ' '))"; fail=1; }
  for t in $snames; do grep -q "^### $t" "$dm" || { echo "컬럼 정의 섹션 없음: $t"; fail=1; }; done
  for c in created_at deleted_at role status; do grep -q "$c" "$dmsql" || { echo "실행 파일에 확인 컬럼 없음: $c"; fail=1; }; done
  grep -qE 'PGPASSWORD=[^$ ]' "$dmsql" && { echo "실행 파일에 비밀번호 값 가능성"; fail=1; }
  grep -qE 'PGPASSWORD=[^$ ]' "$dm" && { echo "문서에 비밀번호 값 가능성"; fail=1; }
  grep -qE 'PGPASSWORD=[^$ ]' "tools/check-data-model.sh" && { echo "확인 스크립트에 비밀번호 값 가능성"; fail=1; }
  echo "데이터 모델: 테이블 $(echo $tnames | wc -w)개 대조 / 컬럼 정의 $(echo $snames | wc -w)개 섹션 / 확인 컬럼 4개 / 비밀값 없음"
else
  echo "데이터 모델 문서·실행 파일 없음 — WBS-2.5에서 확인"
fi

# 18) API 설계(WBS-2.7): 중단점 34개 행 ↔ 목록 문서 §4 API 후보 대조 + Payload 항 ↔ 요청 필드 대조
api="docs/design/05-api.md"
pcount=$(grep -cE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' "$list")
if [ -f "$api" ]; then
  for sec in "공통 규격" "중단점 ↔ API 행" "Payload ↔ 요청 필드" "응답 본문 규격" "응답 구분 세 칸" "요구사항 ID별" "확인" "남은 의문"; do
    grep -q "^## .*${sec}" "$api" || { echo "API 문서 섹션 없음: $sec"; fail=1; }
  done
  arows=$(grep -cE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+ \|' "$api")
  [ "$arows" -eq "$pcount" ] || { echo "API 문서 중단점 행 $arows개 / 중단점 목록표 $pcount개 불일치"; fail=1; }
  aok=0
  while IFS= read -r row; do
    id=$(echo "$row" | awk -F"|" '{gsub(/ /,"",$2); print $2}')
    cand=$(echo "$row" | awk -F"|" '{gsub(/^ *| *$/,"",$6); print $6}')
    arow=$(grep "^| $id |" "$api" | head -1)
    [ -n "$arow" ] || { echo "API 행 없음: $id"; fail=1; continue; }
    ncol=$(echo "$arow" | awk -F"|" '{c=NF-2; print c}')
    [ "$ncol" -eq 6 ] || { echo "API 행 열 개수: $id ($ncol)"; fail=1; }
    blank=$(echo "$arow" | awk -F"|" '{for(i=2;i<=NF-1;i++){gsub(/ /,"",$i); if($i=="") print "빈"}}')
    [ -z "$blank" ] || { echo "API 행 빈 열: $id"; fail=1; }
    norm=${cand%%(*}
    if [ "$norm" = "—" ]; then
      grep -qF 'API 경계 없음' <<< "$arow" || { echo "API 후보 대조 실패: $id ($norm)"; fail=1; continue; }
    else
      grep -qF "$norm" <<< "$arow" || { echo "API 후보 대조 실패: $id ($norm)"; fail=1; continue; }
    fi
    aok=$((aok+1))
  done < <(grep -E "^\| UC-[A-Z]+-[0-9]+-P[0-9]+ \| " "$list")
  for pair in "로그인 필요~401" "권한 없음~403" "없음~404"; do
    g=${pair%%~*}; c=${pair#*~}
    grep -qE "^\| $g \| .* \| $c \|" "$api" || { echo "응답 구분 HTTP 코드 없음: $g($c)"; fail=1; }
  done
  mtot=0; ftot=0; prow=0
  for f in $(grep -oE '^\| UC-[A-Z]+-[0-9]{2} \|' "$list" | sed 's/^| //; s/ |$//' | sort -u); do
    got=$(grep -E "^\| $f \| " "$api" | awk -F"|" '{if (NF-2==5) print}')
    n=$(awk '/^## 3\. 트랜잭션 컨텍스트/,/^## 4\./' "$dir/$f.md" | awk -F"|" '/^\| /{gsub(/^ *| *$/,"",$2); if ($2!="항목" && $2 !~ /^---$/) c++} END{print c}')
    g=$(echo "$got" | grep -c .)
    [ "$g" -eq "$n" ] || { echo "Payload 행 대조: $f ($g / $n)"; fail=1; }
    while IFS= read -r item; do
      [ -n "$item" ] || continue
      grep -qF "| $item |" <<< "$got" || { echo "Payload 항 없음: $f | $item"; fail=1; }
    done < <(awk '/^## 3\. 트랜잭션 컨텍스트/,/^## 4\./' "$dir/$f.md" | awk -F"|" '/^\| /{gsub(/^ *| *$/,"",$2); if ($2!="항목" && $2 !~ /^---$/) print $2}')
    fields=$(echo "$got" | awk -F"|" '{gsub(/ /,"",$4); if ($4 != "없음") c++} END{print c+0}')
    srow=$(grep -E "^\| $f \| [0-9]+ \| [0-9]+ \|" "$api" | head -1)
    [ -n "$srow" ] || { echo "요청 필드 정리 행 없음: $f"; fail=1; continue; }
    sn=$(echo "$srow" | awk -F"|" '{gsub(/ /,"",$3); print $3}')
    sf=$(echo "$srow" | awk -F"|" '{gsub(/ /,"",$4); print $4}')
    [ "$sn" = "$n" ] || { echo "정리 행 Payload 항 불일치: $f ($sn / $n)"; fail=1; }
    [ "$sf" = "$fields" ] || { echo "정리 행 요청 필드 불일치: $f ($sf / $fields)"; fail=1; }
    empty=$(echo "$got" | awk -F"|" '{gsub(/ /,"",$4); gsub(/ /,"",$5); if($4=="" || $5=="") print "빈"}' | head -1)
    [ -z "$empty" ] || { echo "Payload 행 빈 열: $f"; fail=1; }
    mtot=$((mtot+n)); ftot=$((ftot+fields)); prow=$((prow+g))
  done
  hrow=$(grep -E '^\| 합계 \| [0-9]+ \| [0-9]+ \|' "$api" | head -1)
  [ "$hrow" = "| 합계 | $mtot | $ftot |" ] || { echo "정리 합계 불일치: 문서 '$hrow' / 파생 $mtot/$ftot"; fail=1; }
  echo "API 설계: 중단점 행 $pcount개(API 후보 대조 $aok) + 구분 HTTP 코드 3개 + Payload 행 $prow개(요청 필드 $ftot개) 정리 행 13개 대조"
else
  echo "API 설계 문서(docs/design/05-api.md) 없음 — WBS-2.7에서 확인"
fi

# 19) 인증·보안 설계(WBS-2.9): ID별 섹션 + 판단 순서 + 요구사항 수치 대조 + code/필드 이름 대조 + Max-Age 산수 + 중단점 6행 + 확인 스크립트
secdoc="docs/design/07-security.md"
if [ -f "$secdoc" ]; then
  n=0; miss=""
  for id in FR-AUTH-01 FR-AUTH-02 FR-AUTH-03 FR-AUTH-04 FR-AUTH-05 NFR-SEC-01 NFR-SEC-02 NFR-SEC-03 NFR-SEC-04 NFR-SEC-05 NFR-SEC-06 NFR-SEC-07; do
    grep -q "^## .*$id" "$secdoc" && n=$((n+1)) || miss="$miss $id"
  done
  [ -z "$miss" ] || { echo "인증·보안 ID별 섹션 없음:$miss"; fail=1; }
  [ "$n" -eq 12 ] || { echo "인증·보안 ID별 섹션 $n개 / 12개 아님"; fail=1; }
  for secname in "판단 순서" "요구사항 ID별" "확인" "남은 의문"; do
    grep -q "^## .*${secname}" "$secdoc" || { echo "인증·보안 섹션 없음: $secname"; fail=1; }
  done
  for num in "8자" "2~30자" "1~200자" "100,000자" "7일" "15분" "5번"; do
    grep -q "$num" "$req" || { echo "요구사항에 수치 없음: $num"; fail=1; }
    grep -q "$num" "$secdoc" || { echo "인증·보안 문서에 수치 없음: $num"; fail=1; }
  done
  for code in credentials inactive_account rate_limited expired; do
    grep -q "$code" "$secdoc" || { echo "인증·보안 문서에 code 없음: $code"; fail=1; }
    grep -q "$code" "$api" || { echo "API 설계(§5 home)에 code 없음: $code"; fail=1; }
  done
  for fld in email password display_name; do
    grep -q "| $fld |" "$api" || { echo "API §3 요청 필드 이름 없음: $fld"; fail=1; }
    grep -q "$fld" "$secdoc" || { echo "인증·보안 문서에 필드 이름 없음: $fld"; fail=1; }
  done
  grep -q "sha256" "$secdoc" || { echo "인증·보안 문서에 요약 값 기준 없음"; fail=1; }
  grep -qE '\^\[0-9a-f\]\{64\}\$' "$dmsql" || { echo "실행 파일에 요약 값 형태 CHECK 없음"; fail=1; }
  ma=$(grep -oE '604800' "$secdoc" | head -1)
  [ "$ma" = "$((7 * 24 * 3600))" ] || { echo "Max-Age 산수 대조: 문서 '$ma' / 7일 초 $((7 * 24 * 3600))"; fail=1; }
  want="UC-MEM-01-P2 UC-AUT-01-P2 UC-AUT-01-P3 UC-AUT-02-P1 UC-ADM-04-P3 UC-ADM-05-P1"
  got=$(grep -oE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' "$secdoc" | sed 's/^| //' | sort | tr '\n' ' ' | sed 's/ *$//')
  exp=$(echo $want | tr ' ' '\n' | sort | tr '\n' ' ' | sed 's/ *$//')
  [ "$got" = "$exp" ] || { echo "인증·보안 중단점 행 대조: 문서($got) / 예상($exp)"; fail=1; }
  for pin in $want; do
    grep -qE "^\| $pin \|" "$list" || { echo "중단점 목록표에 없음: $pin"; fail=1; }
  done
  for rr in R-origin R-input R-param; do
    grep -q "$rr" "$secdoc" || { echo "R 계층 이름 대조 실패(아키텍처 §3): $rr"; fail=1; }
    grep -q "$rr" "$arch" || { echo "아키텍처 §3에 R 객체 없음: $rr"; fail=1; }
  done
  grep -q 'bash tools/check-security.sh' "$secdoc" || { echo "인증·보안 확인 명령에 check-security.sh 없음"; fail=1; }
  [ -f tools/check-security.sh ] || { echo "확인 스크립트 없음: tools/check-security.sh"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$secdoc" && { echo "인증·보안 문서에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-security.sh && { echo "확인 스크립트에 비밀번호 값"; fail=1; }
  echo "인증·보안: ID별 섹션 $n개 + 판단 순서 + 수치 7개 대조 + code 4개(API §5) + 필드 3개(API §3) + Max-Age 산수 + 중단점 행 $(echo $got | wc -w)개 + 확인 스크립트"
else
  echo "인증·보안 설계(docs/design/07-security.md) 없음 — WBS-2.9에서 확인"
fi

# 20) 검색 설계(WBS-2.10): ID별 섹션행 8개 + NFR-SEC·NFR-PERF 행 + 값 집합·필드 이름·code·페이지 크기·반닫힌 경계 대조 + 확인 harness
sd="docs/design/08-search.md"
if [ -f "$sd" ]; then
  n=0; miss=""
  for id in FR-SRCH-01 FR-SRCH-02 FR-SRCH-03 FR-SRCH-04 FR-SRCH-05 FR-SRCH-06 FR-SRCH-07 FR-SRCH-08 NFR-SEC-04 NFR-SEC-05 NFR-PERF-01; do
    grep -q "^## .*$id" "$sd" && n=$((n+1)) || miss="$miss $id"
  done
  [ -z "$miss" ] || { echo "검색 설계 ID별 섹션행 없음:$miss"; fail=1; }
  [ "$n" -eq 11 ] || { echo "검색 설계 ID별 섹션행 $n개 / 11개 아님(FR-SRCH 8개 + NFR 3개)"; fail=1; }
  for secname in "실행 단위와 순서" "값 집합" "두 경로 대조" "확인" "남은 의문" "다음 작업으로 넘기는 것"; do
    grep -q "^## .*${secname}" "$sd" || { echo "검색 설계 섹션 없음: $secname"; fail=1; }
  done
  dsec20=$(awk '/^## 2\. 값 집합/,/^## 3\./' "$sd")
  dset=$(echo "$dsec20" | grep -m1 '^| 검색 대상 |' | sed 's/^| 검색 대상 | //; s/ |.*$//' | tr -d "\140")
  dsort=$(echo "$dsec20" | grep -m1 '^| 정렬 |' | sed 's/^| 정렬 | //; s/ |.*$//' | tr -d "\140")
  aset=$(grep -m1 '값 집합 title_body' "$api" | sed 's/.*값 집합 //; s/ |.*$//')
  asort=$(grep -m1 '값 집합 recent' "$api" | sed 's/.*값 집합 //; s/ |.*$//')
  normset(){ echo "$1" | tr ',' '\n' | tr -d ' ' | sort | tr '\n' ',' | sed 's/,$//'; }
  [ "$(normset "$dset")" = "$(normset "$aset")" ] || { echo "검색 대상 값 집합 대조 불일치: 문서($(normset "$dset")) / API($(normset "$aset"))"; fail=1; }
  [ "$(normset "$dsort")" = "$(normset "$asort")" ] || { echo "정렬 값 집합 대조 불일치: 문서($(normset "$dsort")) / API($(normset "$asort"))"; fail=1; }
  for fld in excerpt match_ranges relevance counts page; do
    grep -q "$fld" "$sd" || { echo "검색 설계에 응답 필드 이름 없음: $fld"; fail=1; }
    grep -q "$fld" "$api" || { echo "API 설계에 응답 필드 이름 없음: $fld"; fail=1; }
  done
  for code in no_term no_content_text out_of_range form; do
    grep -q "$code" "$sd" || { echo "검색 설계에 code 없음: $code"; fail=1; }
    grep -q "$code" "$api" || { echo "API 설계(§5)에 code 없음: $code"; fail=1; }
  done
  for num in "20" "3" "1"; do grep -q "$num" "$sd" || { echo "검색 설계에 수치 없음: $num"; fail=1; }; done
  grep -qE '제목 \| 3' "$sd" || { echo "관련도 가중치 표 없음(제목 3)"; fail=1; }
  grep -qE '본문 \| 1' "$sd" || { echo "관련도 가중치 표 없음(본문 1)"; fail=1; }
  grep -qE '작성자 표시 이름 \| 3' "$sd" || { echo "관련도 가중치 표 없음(작성자 3)"; fail=1; }
  grep -qE 'THEN 1 ELSE 0' tools/check-search.sh || { echo "harness 가중치가 문서와 갈린다(본문 가중치 1 없음)"; fail=1; }
  grep -qE 'THEN 3 ELSE 0' tools/check-search.sh || { echo "harness 가중치가 문서와 갈린다(제목·작성자 가중치 3 없음)"; fail=1; }
  grep -q '≤ 값 <' "$sd" || { echo "검색 설계에 반닫힌 기간 경계 기준(≤ 값 <) 없음"; fail=1; }
  grep -q '≤ 값 <' "$dm" || { echo "데이터 모델 §6 반닫힌 기간 경계와 대조 실패"; fail=1; }
  grep -q 'R11' "$sd" || { echo "검색 설계에 조회 전용 경계(R11) 인용 없음"; fail=1; }
  grep -q 'R11' "$tx" || { echo "트랜잭션 설계 R11 인용 대조 실패"; fail=1; }
  grep -q 'bash tools/check-search.sh' "$sd" || { echo "검색 설계 확인 명령에 check-search.sh 없음"; fail=1; }
  [ -f tools/check-search.sh ] || { echo "확인 스크립트 없음: tools/check-search.sh"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$sd" && { echo "검색 설계 문서에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-search.sh && { echo "확인 스크립트에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$sd" || grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-search.sh || true
  echo "검색 설계: ID별 섹션행 $n개 + 섹션 6개 + 값 집합 2개(API §3 대조) + 필드 5개(API §4 대조) + code 4개(API §5 대조) + 가중치 표 3칸(harness 실행 값 대조) + 반닫힌 경계(WBS-2.5 §6 대조) + R11(WBS-2.6 대조) + 확인 harness"
else
  echo "검색 설계(docs/design/08-search.md) 없음 — WBS-2.10에서 확인"
fi

# 21) 성능 설계(WBS-2.11): ID별 섹션행 7개 + 예산 표가 harness 상수와 같나 + 층 합 산수 + 확인 harness
perf="docs/design/09-performance.md"
if [ -f "$perf" ]; then
  n=0; miss=""
  for id in NFR-PERF-01 FR-POST-01 FR-CAT-01 FR-AUTH-05 FR-SRCH-02 FR-SRCH-04 FR-SRCH-08; do
    grep -q "^## .*$id" "$perf" && n=$((n+1)) || miss="$miss $id"
  done
  [ -z "$miss" ] || { echo "성능 설계 ID별 섹션행 없음:$miss"; fail=1; }
  [ "$n" -eq 7 ] || { echo "성능 설계 ID별 섹션행 $n개 / 7개 아님"; fail=1; }
  for secname in "확인 대상과 적용 범위" "확인 전제" "측정 경계와 확인 규칙" "층 예산과 한 응답의 합" "목록 응답 경로" "검색 응답 경로" "준비 값 저장 형태" "계산 자리" "준비 값 캐시 부재 경로" "ranges 오프셋" "300ms 대상이 아닌 경로" "인덱스 결정" "확인 명령" "남은 의문" "다음 작업으로 넘기는 것"; do
    grep -q "^## .*$secname" "$perf" || { echo "성능 설계 섹션 없음: $secname"; fail=1; }
  done
  harness="tools/check-performance.sh"
  [ -f "$harness" ] || { echo "확인 harness 없음: $harness"; fail=1; }
  grep -q "bash tools/check-performance.sh" "$perf" || { echo "성능 설계 확인 명령에 check-performance.sh 없음"; fail=1; }
  # 예산 표 값과 harness 상수 대조(문서가 기준, 상수가 실행으로 쓴다)
  for c in $(grep -oE 'B_[A-Z]+=[0-9]+' "$harness" | sed 's/.*=//' | sort -u); do
    grep -q "| $c |" "$perf" || { echo "성능 설계 예산 표에 예산 값 없음: $c"; fail=1; }
  done
  # 층 합 산수: 문서의 합과 harness 상수의 합이 같아야 한다
  bsearch=$(grep -oE 'B_SEARCH=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  brep=$(grep -oE 'B_REPREP=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  bexc=$(grep -oE 'B_EXCERPT=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  bass=$(grep -oE 'B_ASSEMBLE=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  br=$(grep -oE 'B_R=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  blist=$(grep -oE 'B_LIST=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  blc=$(grep -oE 'B_LISTCOUNT=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  ssum=$(python3 -c "print($bsearch+$brep+$bexc+$bass+$br)")
  lsum=$(python3 -c "print($blist+$blc+$bass+$br)")
  grep -q "= $ssum" "$perf" || { echo "층 합 산수 불일치(검색): 문서에 '$ssum' 없음"; fail=1; }
  grep -q "= $lsum" "$perf" || { echo "층 합 산수 불일치(목록): 문서에 '$lsum' 없음"; fail=1; }
  # 예산 표 행 수와 확인 대상 행: 배분 행(확인 값이 WBS-3.3)을 빼고 실행 값이 적혀 있어야 한다
  trows=$(awk '/^## 4\./,/^## 5\./' "$perf" | grep -cE '^\| [A-Za-z가-힣]' )
  [ "$trows" -ge 8 ] || { echo "예산 표 행 $trows개 / 8개 이상 아님"; fail=1; }
  grep -q "300ms" "$perf" || { echo "성능 설계에 확인 기준 값(300ms) 없음"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$perf" && { echo "성능 설계 문서에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$harness" && { echo "확인 harness에 비밀번호 값"; fail=1; }
  # 확인 값으로 남긴 실행 값: 픽스처 행 수와 반복 횟수가 문서와 harness에 같은 값이어야 한다
  pxml=$(grep -oE 'RUNS=[0-9]+' "$harness" | sed 's/.*=//' | head -1)
  grep -q "15회" "$perf" || { echo "반복 횟수 문서에 없음(harness RUNS=$pxml)"; fail=1; }
  [ "$pxml" = "15" ] || { echo "harness 반복 횟수와 문서(15회)가 다르다: $pxml"; fail=1; }
  grep -q "10,000\|10000" "$perf" || { echo "픽스처 행 수(10,000) 문서에 없음"; fail=1; }
  grep -q "1만 건\|10,000" "$perf" || { echo "NFR-PERF-01 기준 값(1만 건) 문서에 없음"; fail=1; }
  echo "성능 설계: ID별 섹션행 $n개 + 섹션 15개 + 예산 표 8행 + harness 상수 7개 대조 + 층 합 산수($ssum/$lsum) + 반복 횟수 + 확인 harness"
else
  echo "성능 설계(docs/design/09-performance.md) 없음 — WBS-2.11에서 확인"
fi

# 22) 클라이언트 설계(WBS-2.12): 화면 13개 + 중단점 ↔ 화면 32개 + 협업 §2 첫 언급 순서 + 폭 360px 섹션 + ID 21개 + 값 집합
fe="docs/design/10-frontend.md"
if [ -f "$fe" ]; then
  for secname in "문서 자리와 기준" "책임 경계" "화면 목록" "중단점 ↔ 화면" "actions 표시" "한국어 표시" "날짜·시각 규격" "시각 값 적용" "폭 360px 규격" "계산 규칙" "폭 예산" "기능 처리" "편집기" "링크 스키마" "붙여 넣기와 끌어 놓기" "렌더링과 강조" "경고" "검색 조건 주소 상태" "요구사항 ID별 이 문서의 책임" "확인 명령" "남은 의문" "다음 작업으로 넘기는 것"; do
    grep -q "^#* .*${secname}" "$fe" || { echo "클라이언트 설계 섹션 없음: $secname"; fail=1; }
  done
  nscreen=$(awk '/^## 2\. 화면 목록/,/^## 3\./' "$fe" | awk -F"|" '/^\| / && $2 != " 화면 " && NF >= 7' | wc -l | tr -d ' ')
  [ "$nscreen" -eq 13 ] || { echo "화면 목록 행 $nscreen개 / 13개 아님"; fail=1; }
  nrows=$(grep -cE '^\| UC-[A-Z]+-[0-9]+ \| P[0-9] \|' "$fe")
  [ "$nrows" -eq 32 ] || { echo "중단점 ↔ 화면 행 $nrows개 / 32개 아님"; fail=1; }
  codes=$(grep -oE '^\| UC-[A-Z]+-[0-9]+ \| P[0-9]' "$fe" | sed 's/^| //; s/ | /-/' | sort | tr '\n' ',')
  base=$(grep -oE '^\| UC-[A-Z]+-[0-9]+-P[0-9]+' "$list" | sed 's/^| //' | grep -v 'UC-ADM-01-P5\|UC-ADM-05-P1' | sort | tr '\n' ',')
  [ "$codes" = "$base" ] || { echo "클라이언트 설계 중단점 집합 대조 실패: 문서($codes) / §4($base)"; fail=1; }
  # 협업 문서 §2 첫 언급 순서(UC별로 첫 언급 순서를 awk로 재계산해 문서 행 순서와 대조)
  obad=""
  for uc in $(grep -oE '^\| UC-[A-Z]+-[0-9]+ \| P[0-9]' "$fe" | sed 's/^| //' | cut -d' ' -f1 | sort -u); do
    exp=$(awk -v uc="$uc" '
      /^### /{ blk = ($0 ~ ("### " uc " ")) }
      blk && /^[0-9]+\./ {
        item=$1; sub(/\.$/, "", item); line=$0; gsub(/UC-[A-Z]+-[0-9]+-P[0-9]+/, "", line);
        while (match(line, /P[0-9]+/)) { c=substr(line, RSTART, RLENGTH); line=substr(line, RSTART+RLENGTH);
          if (!(c in seen)) { seen[c]=item; ord=(ord=="" ? c : ord "," c) } }
      }
      END { for (i=1; i<=split(ord, a, ","); i++) printf "%s(%s) ", a[i], seen[a[i]]; }' "$col")
    docseq=$(grep -oE "^\| $uc \| P[0-9]" "$fe" | sed 's/^| [^ ]* | //' | tr '\n' ',')
    subseq=""
    for c in $(echo "$exp" | tr ' ' '\n' | cut -d'(' -f1); do echo "$docseq" | tr ',' '\n' | grep -qx "$c" && subseq="$subseq,$c"; done
    [ "$(echo "$subseq" | sed 's/^,//')" = "$(echo "$docseq" | sed 's/,$//' | tr ',' '\n' | while read -r c; do for e in $(echo "$exp" | tr ' ' '\n' | cut -d'(' -f1); do [ "$c" = "$e" ] && echo "$c"; done; done | tr '\n' ',' | sed 's/,$//')" ] || obad="$obad $uc 순서"
    for c in $(echo "$docseq" | tr ',' '\n'); do
      st=$(grep -E "^\| $uc \| $c \|" "$fe" | head -1 | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}')
      e=$(echo "$exp" | tr ' ' '\n' | grep "^$c(" | head -1 | tr -d '()' | sed "s/^$c//")
      [ -z "$e" ] && continue
      [ "$st" = "$e" ] || obad="$obad $uc-$c(step $st/$e)"
    done
  done
  [ -z "$obad" ] || { echo "클라이언트 설계 순서 대조 실패:$obad"; fail=1; }
  grep -q "UC-ADM-05" "$fe" || { echo "클라이언트 설계에 화면이 없는 유스케이스 기록 없음"; fail=1; }
  grep -qE '^\| 기준 폭 \| 360 \|' "$fe" || { echo "폭 360px 기준 값 섹션 없음"; fail=1; }
  grep -qE '^\| 콘텐츠 폭 \| 336' "$fe" || { echo "클라이언트 설계에 콘텐츠 폭(360 - 24) 섹션 없음"; fail=1; }
  ng=$(grep -cE '^\| [^|]+ \| 합계 \| — \| [0-9]+ \| ' "$fe")
  [ "$ng" -ge 12 ] || { echo "폭 예산 그룹 $ng개 / 12개 이상 아님"; fail=1; }
  over=$(grep -E '^\| [^|]+ \| 합계 \| — \| [0-9]+ \| ' "$fe" | awk -F"|" '{gsub(/ /,"",$5); if ($5+0 > 336) print $2}' | wc -l | tr -d ' ')
  [ "$over" -ge 1 ] || { echo "폭 예산 판정: 콘텐츠 폭 넘는 그룹이 없다(재계산 확인은 check-frontend.sh)"; fail=1; }
  want=""
  for part in $(grep '^| WBS-2.12 |' "$wbs" | awk -F"|" '{gsub(/ /,"",$5); print $5}'); do for i in $(rangenums "$part"); do want="$want,$i"; done; done
  idset=$(awk '/^## 11\./,/^## 12\./' "$fe" | grep -E '^\| [A-Za-z0-9~,-]+ \|' | awk -F"|" '{gsub(/ /,"",$2); print $2}' | tr ',' '\n' | while read -r i; do for r in $(rangenums "$i"); do echo "$r"; done; done | sort | tr '\n' ',')
  [ "$idset" = "$(echo "$want" | sed 's/^,//' | tr ',' '\n' | sort | tr '\n' ',')" ] || { echo "클라이언트 설계 ID 집합 대조: 문서($idset) / WBS-2.12($want)"; fail=1; }
  aset=$(awk '/^## 3\. 규칙표/,/^## 4\./' docs/design/06-permission.md | grep -E '^\| [^|]+ \| [a-z_, ]+ \|' | awk -F"|" '{gsub(/ /,"",$3); print $3}' | tr ',' '\n' | tr -d ' ' | sort -u | tr '\n' ',')
  dact=$(awk '/^## 4\. actions 표시/,/^## 5\./' "$fe" | grep -E '^\| [a-z_]+ \| ' | awk -F"|" '{gsub(/ /,"",$2); print $2}' | sort | tr '\n' ',')
  [ "$dact" = "$aset" ] || { echo "actions 값 집합 대조: 문서($dact) / API($aset)"; fail=1; }
  flds=$(awk '/^## 3\. Payload/,/^## 4\./' "$api" | grep -E '^\| UC-' | awk -F"|" '{gsub(/ /,"",$4); if ($4 != "없음" && $4 !~ /^[0-9]+$/) print $4}' | sort -u | tr '\n' ',')
  dlbl=$(awk '/^### 5\.2 항목 라벨/,/^### 5\.3/' "$fe" | grep -E '^\| [a-z_]+ \| ' | awk -F"|" '{gsub(/ /,"",$2); print $2}' | sort | tr '\n' ',')
  [ "$dlbl" = "$flds" ] || { echo "라벨 표와 API §3 요청 필드 대조: 문서($dlbl) / API($flds)"; fail=1; }
  cset=$(awk '/^## 5\. 응답 구분/,/^## 6\./' "$api" | grep -oE '`[a-z_]+`' | tr -d '`' | sort | tr '\n' ',')
  dcs=$(awk '/^### 5\.1 문구 규격/,/^### 5\.2/' "$fe" | grep -E '^\| [a-z_/]+ \| [0-9]{3} \|' | awk -F"|" '{gsub(/ /,"",$2); print $2}' | sort | tr '\n' ',')
  [ "$dcs" = "$cset" ] || { echo "code 문구 표와 API §5 code 집합 대조: 문서($dcs) / API($cset)"; fail=1; }
  grep -q "이미지 업로드는 지원하지 않습니다" "$req" && grep -q "이미지 업로드는 지원하지 않습니다" "$fe" || { echo "FR-POST-09 요구 문구가 클라이언트 설계에 없다"; fail=1; }
  npaste=$(awk '/^### 7\.2 붙여 넣기와 끌어 놓기/,/^## 8\./' "$fe" | grep -cE '^\| D[0-9] \|')
  [ "$npaste" -eq 6 ] || { echo "FR-POST-09 붙여 넣기·끌어 놓기 케이스 $npaste개 / 6개 아님"; fail=1; }
  for p in "붙여 넣기" "끌어 놓기"; do awk '/^### 7\.2 붙여 넣기와 끌어 놓기/,/^## 8\./' "$fe" | grep -qE "^\| D[0-9] \| $p \|" || { echo "FR-POST-09 경로 빠짐: $p"; fail=1; }; done
  ndirty=$(awk '/^## 9\. 경고/,/^## 10\./' "$fe" | grep -cE '^\| C[0-9] \|')
  [ "$ndirty" -eq 8 ] || { echo "경고 케이스 $ndirty개 / 8개 아님"; fail=1; }
  grep -q "bash tools/check-frontend.sh" "$fe" || { echo "클라이언트 설계 확인 명령에 check-frontend.sh 없음"; fail=1; }
  [ -f tools/check-frontend.sh ] || { echo "확인 harness 없음: tools/check-frontend.sh"; fail=1; }
  [ -f tools/check-frontend.cjs ] || { echo "확인 harness JS 없음: tools/check-frontend.cjs"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$fe" && { echo "클라이언트 설계 문서에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-frontend.sh tools/check-frontend.cjs && { echo "확인 harness에 비밀번호 값"; fail=1; }
  echo "클라이언트 설계: 화면 $nscreen + 중단점 $nrows + 순서 대조 + 폭 섹션(360/336, 그룹 $ng개, 넘는 그룹 $over) + ID $(echo "$idset" | tr -cd ',' | wc -c | tr -d ' ') + actions $dact + 라벨 + code + dirty $ndirty + paste $npaste + 확인 harness"
else
  echo "클라이언트 설계(docs/design/10-frontend.md) 없음 — WBS-2.12에서 확인"
fi

# 23) 설치·운영 설계(WBS-2.13): 섹션 + ID별 책임 5행 + 값 출처 섹션 + 명령 대응 5행 + exit code 8행 + 카테고리 표 5행 + secret + .gitignore
ops="docs/design/11-operations.md"
if [ -f "$ops" ]; then
  for secname in "값 출처 판별 순서와 판정 단위" "값 출처 항목과 형식" "↔ 실행 명령" "실행 종료 상태와 운영 기록 형식" "준비 단계와 두 커밋" "FR-ADM-01 다섯 항목" "초기 카테고리 확정 실행" "재실행 멱등과 확인 가능" "프로세스·포트·실행 위치" "요구사항 ID별 이 문서의 책임" "확인 명령" "남은 의문"; do
    grep -qF "$secname" "$ops" || { echo "설치·운영 설계 섹션 없음: $secname"; fail=1; }
  done
  for id in NFR-OPS-01 FR-ADM-05 C-03 FR-CAT-07 FR-ADM-01; do
    grep -q "$id" "$ops" || { echo "설치·운영 설계에 ID 없음: $id"; fail=1; }
    grep -qE "^\| $id \|" "$ops" || { echo "설치·운영 설계 ID별 책임 행 없음: $id"; fail=1; }
  done
  nrow=$(grep -cE '^\| (NFR-OPS-01|FR-ADM-05|C-03|FR-CAT-07|FR-ADM-01) \|' "$ops")
  [ "$nrow" -eq 5 ] || { echo "ID별 책임 행 $nrow개 / 5개 아님"; fail=1; }
  grep -qF '설정 파일 또는 환경 변수' "$ops" || { echo "값 출처 섹션에 '설정 파일 또는 환경 변수'가 없다(AGENTS·FR-ADM-05 확인 기준)"; fail=1; }
  grep -qE 'BOARD_INSTALL_EMAIL|BOARD_INSTALL_PASSWORD' "$ops" || { echo "환경 변수 이름 섹션이 없다(값이 아니다 — 이름만)"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$ops" && { echo "설치·운영 설계에 비밀번호 값"; fail=1; }
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-operations.sh && { echo "확인 harness에 비밀번호 값"; fail=1; }
  grep -qF 'install.settings.json' .gitignore || { echo ".gitignore에 설정 값 파일 패턴이 없다"; fail=1; }
  git ls-files install.settings.json | grep -q . && { echo "설정 값 파일이 저장소에 있다(AGENTS 규칙 위반)"; fail=1; }
  n5=$(awk '/^## 3\./,/^## 4\./' "$ops" | grep -cE '^\| (설치|첫 관리자 생성|개발 실행|운영 실행|테스트) \|')
  [ "$n5" -eq 5 ] || { echo "NFR-OPS-01 다섯 항목 대응 행 $n5개 / 5개 아님"; fail=1; }
  cmd=$(awk '/^## 3\./,/^## 4\./' "$ops" | grep -E '^\| (설치|첫 관리자 생성|개발 실행|운영 실행|테스트) \|' | awk -F"|" '{gsub(/^ +| +$/,"",$3); n=split($3,a," "); c=0; for(i=1;i<=n;i++) if(a[i] ~ /^`(npm|node)/) c++; print c}' | awk '{s+=$1} END{print s}')
  [ "$cmd" -ge 5 ] || { echo "설계 명령 $cmd개 / 5개 미만(NFR-OPS-01: README home WBS-4.1에서 확인)"; fail=1; }
  nex=$(grep -cE '^\| (성공 종료|실패 종료)' "$ops")
  [ "$nex" -eq 8 ] || { echo "실행 종료 상태 행 $nex개 / 8개 아님(UC-ADM-05 A1~A8 + A6 정리)"; fail=1; }
  nd=$(grep -cE '^\| D[0-9] \|' "$ops")
  [ "$nd" -eq 5 ] || { echo "표시 이름 기본값 케이스 $nd개 / 5개 아님"; fail=1; }
  nc=$(grep -cE '^\| [1-5] \| [가-힣]+ \|' "$ops")
  [ "$nc" -eq 5 ] || { echo "초기 카테고리 표 행 $nc개 / 5개 아님(FR-CAT-07 이름 다섯 개)"; fail=1; }
  grep -rl '카테고리 4개' docs/design docs/usecase | grep -q . && { echo "카테고리 개수 값이 요구사항(FR-CAT-07 이름 다섯 개)와 갈린 문서가 있다"; fail=1; }
  grep -qF 'INSERT category 5' "$tx" || { echo "트랜잭션 문서의 P5 저장 값 개수가 요구사항과 같지 않다"; fail=1; }
  grep -qF '순서: UC-ADM-01-P5 → UC-ADM-05-P1' "$api" || { echo "API §3 실행 순서 home과 이 문서가 대조되지 않는다"; fail=1; }
  grep -qF 'bash tools/check-operations.sh' "$ops" || { echo "설치·운영 설계에 실행 확인 명령이 없다"; fail=1; }
  [ -f tools/check-operations.sh ] || { echo "확인 harness 없음: tools/check-operations.sh"; fail=1; }
  echo "설치·운영 설계: 섹션 12개 / ID 행 5개 / 값 출처 섹션 / 명령 $cmd개(항목 5행) / exit code $nex행 / 케이스 $nd행 / 카테고리 $nc행 / .gitignore + secret"
else
  echo "설치·운영 설계(docs/design/11-operations.md) 없음 — WBS-2.13에서 확인"
fi

# 24) 설계 종결 확인(WBS-2.14): DESIGN-DONE 섹션 + 표 행 수 + §1 실행 값 재계산 대조
dd="docs/DESIGN-DONE.md"
if [ -f "$dd" ]; then
  declare -A dp
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    wid=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}')
    dp[$wid]=$(echo "$line" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}' | tr ',' ' ' | tr '+' ' ' | awk '{print $1}' | sed 's/(.*//')
  done < <(grep "^| WBS-" "$wbs")
  for secname in "확인 방법과 실행 결과" "설계 문서 목록" "문서별 home ID 목록" "주요 결정" "열린 의문" "요구사항 ID 추적 확인" "다음 작업"; do
    grep -q "^## .*$secname" "$dd" || { echo "DESIGN-DONE 섹션 없음: $secname"; fail=1; }
  done
  sec2=$(awk '/^## 2\. /{f=1;next} /^## /{f=0} f' "$dd")
  sec3=$(awk '/^## 3\. /{f=1;next} /^## /{f=0} f' "$dd")
  sec5=$(awk '/^## 5\. /{f=1;next} /^## /{f=0} f' "$dd")
  r2=$(echo "$sec2" | grep -c '^| docs/design/'); r3=$(echo "$sec3" | grep -c '^| docs/design/'); r5=$(echo "$sec5" | grep -c '^| docs/design/')
  [ "$r2" = 12 ] || { echo "DESIGN-DONE §2 행 $r2개 / 12개 아님(11개 설계 문서 + 인덱스)"; fail=1; }
  [ "$r3" = "$r2" ] || { echo "DESIGN-DONE §3 행 $r3개 / §2와 같지 않다"; fail=1; }
  [ "$r5" = 23 ] || { echo "DESIGN-DONE §5 열린 의문 행 $r5개 / 23개 아님"; fail=1; }
  h=$(echo "$sec2" | awk -F"|" '{gsub(/^ +| +$/,"",$3); s+=$3} END{print s}')
  cq=$(echo "$sec2" | awk -F"|" '{gsub(/^ +| +$/,"",$4); s+=$4} END{print s}')
  co=$(echo "$sec2" | awk -F"|" '{gsub(/^ +| +$/,"",$5); s+=$5} END{print s}')
  grep -qF "합계 home $h 의문 $cq 열린 $co" "$dd" || { echo "DESIGN-DONE §1 실행 값이 §2 표 합계와 갈린다(home $h 의문 $cq 열린 $co)"; fail=1; }
  grep -qF "닫힌 $((cq-co))개" "$dd" || { echo "DESIGN-DONE §1 닫힌 의문 산수 §2 표와 갈린다($cq-$co)"; fail=1; }
  for w in $(grep -E '^\| WBS-2\.' "$wbs" | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}'); do
    d=${dp[$w]}
    case "$d" in docs/WBS.md|docs/DESIGN-DONE.md) continue ;; esac
    grep -q "^\| $d |" "$dd" || { echo "DESIGN-DONE §2에 설계 문서 행 없음: $d ($w)"; fail=1; }
  done
  for id in $(grep -oE '\b(FR|NFR)-[A-Z]+-[0-9]{2}\b|\bC-[0-9]{2}\b' "$req" | sort -u); do
    row=$(grep "^| $id |" "$idx" | head -1)
    dcell=$(echo "$row" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}')
    home=$(wbsnums "$dcell" | head -1)
    grep -q "^\| ${dp[$home]} |" "$dd" || { echo "DESIGN-DONE §2에 home 문서 행 없음: ${dp[$home]} ($id)"; fail=1; }
  done
  grep -qF 'bash tools/check-design-done.sh' "$dd" || { echo "DESIGN-DONE 확인 명령에 종결 harness 없음"; fail=1; }
  [ -f tools/check-design-done.sh ] || { echo "확인 harness 없음: tools/check-design-done.sh"; fail=1; }
  grep -qF '50개' "$dd" || { echo "DESIGN-DONE §1 테스트 이름 실행 값(50개) 없음"; fail=1; }
  grep -qF '예외 7개' "$dd" || { echo "DESIGN-DONE §1 테스트 열 예외 기록(7개) 없음"; fail=1; }
  echo "설계 종결 확인(§24): 섹션 7개 / §2 $r2행 / §3 $r3행 / §5 $r5행 / 합계 home $h 의문 $cq 열린 $co / work-order §2 항목과 home 문서 대조 통과"
else
  echo "설계 종결 확인(docs/DESIGN-DONE.md) 없음 — WBS-2.14에서 확인"
fi
echo
[ "$fail" -eq 0 ] && echo "통과" || echo "실패"
exit $fail
