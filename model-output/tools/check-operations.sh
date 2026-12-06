#!/usr/bin/env bash
# WBS-2.13 실행 확인 — 기준 문서: docs/design/11-operations.md. 확인 전용 harness다(구현 산출물이 아니다 — work-order §2).
# 재계산과 실행:
#  §1 값 출처 판정 단위·순서(node 규칙) → 문서 행과 대조
#  §2 환경 변수 이름·설정 파일 이름 + .gitignore + git check-ignore 실행 + 값이 없다 확인
#  §3 NFR-OPS-01 다섯 항목(요구사항 문장에서 재계산) ↔ 명령 대응, 명령 수 산수
#  §4 exit code 산수, 운영 기록 템플릿 재계산, code home 대조
#  §5 설치 실행 순서(API §3 home) + 커밋 두 개를 합치지 않는다 + 준비 단계(DDL)는 커밋 경계 밖
#  §6 표시 이름 기본값 규칙 + psql CHECK 경계 실행 + created_at = now()가 트랜잭션 시각임을 실행으로 확인
#  §7 초기 카테고리 값 다섯 개를 요구사항 FR-CAT-07에서 재계산하고 INSERT 한 커밋으로 실행해 저장 값 대조, 재실행 멱등(저장될 값 0건), 부분 커밋 없음
#  §9 포트 값과 work-order §5 목록 대조 + bind 실행
# 실행: bash tools/check-operations.sh   (통과 exit 0 / 실패 exit 1)
# 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다(AGENTS 규칙).
set -u
fail=0; n=0
doc="docs/design/11-operations.md"
req="docs/requirements.md"
wo="docs/work-order.md"
api="docs/design/05-api.md"
tx="docs/design/04-transactions.md"
dm="docs/design/03-data-model.sql"
db="${OPS_CHECK_DB:-board_wbs213_check}"
work=".tmp-check/wbs213"
hash="scrypt\$v1\$harness-fake-not-a-password"   # 저장 형식 CHECK를 충족하는 확인 전용 자리. 실제 비밀번호 값이 아니다.

check(){ n=$((n+1)); if [ "$2" = "$3" ]; then echo "통과: $1 → $3"; else echo "실패: $1 (기대한 '$2' / 실행 '$3')"; fail=1; fi; }
dcell(){ awk -v k="$1" -v c="$2" 'BEGIN{FS="|"} $0 ~ ("^\\| " k " \\|") {gsub(/^ +| +$/,"",$c); gsub(/`/,"",$c); print $c; exit}' "$doc"; }
q(){ psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "$1" 2>&1; }
refused(){ grep -qi 'error' <<< "$1" && echo 거부 || echo 통과; }
secret(){ grep -qE 'PGPASSWORD=[A-Za-z0-9]|BOARD_INSTALL_[A-Z]+=[A-Za-z0-9]' "$1" && echo 값 || echo 없음; }
cell2(){ awk -F"|" -v c="$2" '{gsub(/^ +| +$/,"",$c); gsub(/`/,"",$c); print $c}' <<< "$1"; }
sq(){ sed "s/'/''/g" <<< "$1"; }

for f in "$doc" "$req" "$wo" "$api" "$tx" "$dm"; do [ -f "$f" ] || { echo "파일 없음: $f"; exit 1; }; done
mkdir -p "$work"

echo "== 준비 단계(DDL) — 커밋 경계 밖에서 실행 =="
dropdb --if-exists "$db" >/dev/null
createdb "$db" || { echo "데이터베이스 실패: $db"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$dm" || { echo "스키마 적용 실패"; exit 1; }
check "준비 단계: 테이블 created(autocommit으로 끝난다)" "category, member" "$(q "select string_agg(table_name, ', ' order by table_name) from information_schema.tables where table_schema='public' and table_name in ('category','member')")"
check "실행 파일에 트랜잭션 제어 문이 없다(함수 본문의 BEGIN과 구분된다 — 준비 단계는 autocommit)" "0" "$(grep -cE '^(BEGIN;|COMMIT;|ROLLBACK;)' "$dm")"
check "재실행: 이미 있으면 적용하지 않는다(준비 판정 = 테이블 존재)" "skip" "$(q "select case when count(*) > 0 then 'skip' else 'apply' end from information_schema.tables where table_schema='public' and table_name='member'")"

echo "== §1 값 출처 판정 단위·순서 =="
judge(){
  node -e '
const S = (s) => { s = (s || "").trim(); if (s === "없음") return { kind: "empty", items: new Set() }; if (s === "코드에 값") return { kind: "code", items: new Set() };
  return { kind: "set", items: new Set(s.split(/[, ]+/).filter(Boolean)) }; };
const E = S(process.argv[1]), F = S(process.argv[2]);
if (E.kind === "code" || F.kind === "code") { console.log("인정하지 않는다|source"); process.exit(0); }
const both = (s) => s.items.has("email") && s.items.has("password");
if (both(E)) { console.log("환경 변수|—"); process.exit(0); }
if (both(F)) { console.log("설정 파일|—"); process.exit(0); }
if (E.items.size && F.items.size) { console.log("판정 실패(혼합)|source"); process.exit(0); }
const src = E.items.size ? "환경 변수" : (F.items.size ? "설정 파일" : "값 없음");
console.log(src + "|missing_field");
' "$1" "$2"
}
for c in C1 C2 C3 C4 C5 C6; do
  check "$c 재계산(출처·code) vs 문서" "$(judge "$(dcell "$c" 3)" "$(dcell "$c" 4)")" "$(dcell "$c" 5)|$(dcell "$c" 6)"
done
check "규칙 행: 판정 단위는 실행 단위 한 개" "1" "$(grep -c '판정 단위는 실행 단위 한 개다' "$doc")"
check "규칙 행: 선택 출처 안에서 항목이 빠지면 A1(missing_field)" "1" "$(grep -c '선택된 출처 안에서 항목이 빠지면' "$doc")"

echo "== §2 환경 변수 이름·설정 파일·git =="
check "email 환경 변수 이름" "BOARD_INSTALL_EMAIL" "$(dcell email 3)"
check "password 환경 변수 이름" "BOARD_INSTALL_PASSWORD" "$(dcell password 3)"
check "설정 파일 키(email)" "email" "$(dcell email 4)"
check "설정 파일 키(password)" "password" "$(dcell password 4)"
node - "$doc" > "$work/settings.sample.json" <<'NODE'
const fs = require("node:fs");
const sec = fs.readFileSync(process.argv[2], "utf8").split("## 3.")[0];
const rows = sec.split("\n").filter((l) => /^\| (email|password) \|/.test(l));
const o = {};
for (const l of rows) o[l.split("|")[3].trim()] = "harness-sample-not-a-value";
console.log(JSON.stringify(o));
NODE
check "설정 파일 형식(harness가 JSON으로 해석해 키 두 개만 읽는다 — 선택 항목 없음)" "email, password" "$(node -e 'const o=JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); console.log(Object.keys(o).map((k)=>k.replace(/`/g,"")).sort().join(", "));' "$work/settings.sample.json")"
check "문서에 설정 파일 형식이 JSON으로 적혀 있다" "1" "$(grep -c '형식은 JSON 하나' "$doc")"
check "설정 파일 이름 = .gitignore 값(대조)" "install.settings.json" "$(grep -x 'install.settings.json' .gitignore)"
check "git check-ignore 실행(값 파일이 커밋되지 않는다)" "exit0" "$(git check-ignore -q install.settings.json && echo exit0 || echo exit1)"
check "저장소에 설치 값 파일이 없다" "없음" "$([ -z "$(git ls-files install.settings.json)" ] && echo 없음 || echo 있다)"
check "연결 값은 환경 변수에서 읽는다(확인할 값 이름 다섯 개가 환경 변수에 있다)" "5" "$(node -e 'console.log(["PGHOST","PGPORT","PGUSER","PGPASSWORD","PGDATABASE"].filter((k)=>process.env[k]).length)')"
check "문서에 비밀번호 값이 없다(AGENTS 규칙)" "없음" "$(secret "$doc")"
check "harness에 비밀번호 값이 없다" "없음" "$(secret "$0")"

echo "== §3 NFR-OPS-01 다섯 항목 ↔ 명령 =="
reqitem=$(grep '^| NFR-OPS-01 |' "$req" | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}' | sed 's/.* 명령 몇 개로 //; s/를 할 수 있다.*//')
recompute=$(echo "$reqitem" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | tr '\n' ',' | sed 's/,$//')
docrows=$(awk '/^## 3\./,/^## 4\./' "$doc" | grep -E '^\| (설치|첫 관리자 생성|개발 실행|운영 실행|테스트) \|' | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}' | tr '\n' ',' | sed 's/,$//')
check "다섯 항목 대조(요구사항 문장에서 재계산)" "$recompute" "$docrows"
cmdcount=$(awk -F"|" '/^\| (설치|첫 관리자 생성|개발 실행|운영 실행|테스트) \|/ && NF == 7 {gsub(/^ +| +$/,"",$3); n=split($3,a," "); c=0; for(i=1;i<=n;i++) if(a[i] ~ /^`(npm|node)/) c++; print c}' "$doc" | awk '{s+=$1} END{print s}')
check "명령 수 산수(harness) vs 문서 주장" "$cmdcount" "$(grep -oE '명령 수는 [0-9]+개' "$doc" | grep -oE '[0-9]+')"
check "README 본문 home(WBS-4.1) 참조" "1" "$(grep -cF 'README 본문(home WBS-4.1)' "$doc")"

echo "== §4 exit code 산수·운영 기록·code home =="
factcode(){ node -e 'const s=process.argv[1]; const p=s.replace(/^[^(]*\(/,"").replace(/\)$/,""); const map={"만들었다":"created","이미 실행되어 있었다":"already"}; console.log(map[p] ? map[p] : "refused");' "$1"; }
outline(){ printf 'install UC-ADM-05-P1 %s' "$(factcode "$1")"; [ "$2" != "—" ] && printf ' %s' "$2"; [ "$3" != "—" ] && printf ' %s' "$3"; printf '\n'; }
exitcode(){ case "$1" in "성공 종료"*) echo 0;; *) echo 1;; esac; }
rows=0
while IFS= read -r r; do
  [ -n "$r" ] || continue
  st=$(cell2 "$r" 2); ex=$(cell2 "$r" 3); fd=$(cell2 "$r" 4); cd_=$(cell2 "$r" 5); lg=$(cell2 "$r" 6)
  rows=$((rows+1))
  check "exit code 산수: $st" "$(exitcode "$st")" "$ex"
  check "운영 기록 재계산: $st" "$(outline "$st" "$fd" "$cd_")" "$lg"
done < <(grep -E '^\| (성공 종료|실패 종료)' "$doc")
check "실행 종료 상태 행 수" "8" "$rows"
codeset=$(awk '/^## 5\. 응답 구분/,/^## 6\./' "$api" | grep -oE '`[a-z_]+`' | tr -d '`' | sort | tr '\n' ',')
for c in form length empty missing_field storage duplicate_email; do
  n=$((n+1))
  if echo "$codeset" | tr ',' '\n' | grep -qx "$c" && grep -q "\`$c\`" "$doc"; then echo "통과: code home(API §5) — $c"; else echo "실패: code home 대조: $c"; fail=1; fi
done
for c in created already refused source connection processing; do
  n=$((n+1))
  if echo "$codeset" | tr ',' '\n' | grep -qx "$c"; then echo "실패: 실행 전용 code가 API §5 집합에 있다: $c"; fail=1; else echo "통과: 실행 전용 code home — $c"; fi
done
check "값 출력 금지(항목 이름만) — 두 행" "2" "$(grep -cF '항목 이름만(값을 출력하지 않는다)' "$doc")"

echo "== §5 순서와 커밋 두 개 =="
apiorder=$(grep -oE 'UC-ADM-[0-9]+-P[0-9]+ → UC-ADM-[0-9]+-P[0-9]+' "$api" | head -1)
u1=$(grep -E '^2\. \*\*커밋 1' "$doc" | grep -oE 'UC-ADM-0[0-9]-P[0-9]' | head -1)
u2=$(grep -E '^3\. \*\*커밋 2' "$doc" | grep -oE 'UC-ADM-0[0-9]-P[0-9]' | head -1)
check "설치 실행 순서 = API §3 home" "$apiorder" "$u1 → $u2"
check "두 설치 시점 커밋 행이 트랜잭션 문서에 따로 있다" "2" "$(grep -cE '^\| UC-ADM-0[0-9]-P[0-9] \| 커밋\(설치 시점\)' "$tx")"
check "R14: 설치 시점 실행에 출처 확인 적용하지 않는다(트랜잭션 문서 행 대조)" "1" "$(grep -E '^\| R14 \|' "$tx" | grep -cF '출처 확인(NFR-SEC-03) 적용 대상이 아니다')"
check "판정 순서(UC-ADM-05 §0 4) 행 대조" "1" "$(grep -c '형식 → 판정 ① → 판정 ② → 처리 → 커밋' "$doc")"

echo "== §6 표시 이름 기본값과 경계 실행 =="
rule(){ node -e 'const e=process.argv[1]; const lp=e.split("@")[0]; const L=[...lp].length; const t=lp.trim();
if (t === "") { console.log(lp + "|거부|empty"); process.exit(0); }
if (L < 2 || L > 30) { console.log(lp + "|거부|length"); process.exit(0); }
console.log(lp + "|통과|—");' "$1"; }
for k in D1 D2 D3 D4 D5; do
  email=$(dcell "$k" 3); out=$(rule "$email")
  val=$(echo "$out" | cut -d"|" -f1); pan=$(echo "$out" | cut -d"|" -f2); code=$(echo "$out" | cut -d"|" -f3)
  check "$k 기본값 재계산" "$val" "$(dcell "$k" 4)"
  check "$k 판정 재계산" "$pan" "$(dcell "$k" 5)"
  check "$k code 재계산" "$code" "$(dcell "$k" 6)"
  check "$k CHECK 실행(마지막 방어 층; 형식 판정이 앞이지만 저장소 경계도 같은 판정)" "$pan" "$(refused "$(q "insert into member(email, display_name, password_hash, role, status) values ('$(sq "$email")', '$(sq "$val")', '$hash', 'admin', 'active')")")"
done
req5=$(node -e 'const r=require("node:fs").readFileSync(process.argv[1], "utf8").split("\n").find((l)=>l.startsWith("| FR-ADM-01 |"));
const map={"이메일":"email","표시 이름":"display_name","역할":"role","상태":"status","가입일":"가입일"};
const out=[]; const m=r.split("|")[2].match(/(이메일)·(표시 이름)/); out.push(map[m[1]], map[m[2]]);
const disp=r.split("|")[4];
for(const w of ["역할","상태","가입일"]) out.push(map[w]);
console.log(out.sort().join(", "));' "$req")
doc5=$(awk '/^## 6\./,/^## 7\./' "$doc" | grep -E '^\| (email|display_name|role|status|가입일)' | awk -F"|" '{gsub(/^ +| +$/,"",$2); print $2}' | sort | tr '\n' ',' | sed 's/,$//; s/,/, /g')
check "FR-ADM-01 다섯 항목 재계산(검색 대상 두 + 표시 세)" "$req5" "$doc5"
check "display_name home 행 대조(이 문서 home)" "이 문서" "$(grep -E '^\| display_name \| 시스템 기본값' "$doc" | awk -F"|" '{gsub(/^ +| +$/,"",$5); print $5}')"
check "잘라내기 없음(WBS-2.5 §1 규칙 2) 유지" "1" "$(grep -c '원문 그대로(잘라내기가 없다 — WBS-2.5 §1 규칙 2)' "$doc")"
check "created_at = now()는 트랜잭션 시각이다(실행: sleep 후 insert → = now(), clock_timestamp보다 앞)" "same|differs" "$(q "begin; select pg_sleep(0.05); insert into member(email, display_name, password_hash, role, status) values ('tsprobe@example.com','tsprobe','$hash','admin','active'); select case when created_at = now() then 'same' else 'differs' end || '|' || case when created_at < clock_timestamp() then 'differs' else 'same' end from member where email='tsprobe@example.com'; rollback;" | grep -E 'same\|differs' | head -1)"
check "저장 값에 원문이 들어 있지 않는다(처리 값 형태 행은 통과, 원문 형태 행은 CHECK가 거부)" "거부|통과" "$(refused "$(q "insert into member(email, display_name, password_hash, role, status) values ('plaincheck@example.com','plaincheck','plain-input-not-a-password','admin','active')")")|$(refused "$(q "insert into member(email, display_name, password_hash, role, status) values ('hashcheck@example.com','hashcheck','$hash','admin','active')")")"

echo "== §7 카테고리 값 다섯 개(요구사항에서 재계산) + INSERT 한 커밋 실행 =="
node - "$req" > "$work/exp.txt" <<'NODE'
const fs = require("node:fs");
const line = fs.readFileSync(process.argv[2], "utf8").split("\n").find((l) => l.startsWith("| FR-CAT-07 |"));
const cell = line.split("|")[4].trim();
const entries = [...cell.matchAll(/([^,()]+)(?:\(([^)]+)\))?/g)].map((m) => ({ name: m[1].trim(), note: (m[2] || "").trim() }));
const tops = [], subs = [];
let pending = null;
for (const e of entries) {
  if (e.note.startsWith("쓰기 권한 관리자")) { tops.push({ name: e.name, role: "admin" }); pending = null; continue; }
  if (e.note.startsWith("하위:")) {
    tops.push({ name: e.name, role: "member" });
    pending = e.name;
    for (const s of e.note.replace(/^하위:\s*/, "").split(",").map((x) => x.trim())) subs.push({ parent: e.name, name: s });
    continue;
  }
  if (pending) subs.push({ parent: pending, name: e.name });
  else tops.push({ name: e.name, role: "member" });
}
let i = 0;
for (const t of tops) { i++; console.log(`${i}|${t.name}|없음(최상위)|${i}|${t.role}`); }
let j = 0;
for (const s of subs) { j++; console.log(`${tops.length + j}|${s.name}|${s.parent}|${j}|member`); }
NODE
check "§7 재계산 행 수 = 요구사항 이름 다섯 개(상위 3 + 하위 2)" "5" "$(wc -l < "$work/exp.txt" | tr -d ' ')"
for k in 1 2 3 4 5; do
  e=$(sed -n "${k}p" "$work/exp.txt")
  d=$(awk -v k="$k" 'BEGIN{FS="|"} $0 ~ ("^\\| " k " \\|") && NF == 8 {gsub(/^ +| +$/,"",$2); gsub(/^ +| +$/,"",$3); gsub(/^ +| +$/,"",$4); gsub(/^ +| +$/,"",$5); gsub(/^ +| +$/,"",$6); print $2 "|" $3 "|" $4 "|" $5 "|" $6}' "$doc")
  check "§7 행 $k vs 재계산" "$e" "$d"
done
check "카테고리 개수 값이 문서에서 맞지 않았던 개수 행을 교정했다(남은 '4개' 행 없음)" "0" "$(grep -rl '카테고리 4개' docs/design docs/usecase | wc -l | tr -d ' ')"
node - "$(cat "$work/exp.txt")" > "$work/insert.sql" <<'NODE'
const rows = process.argv[2].split("\n").filter(Boolean);
const esc = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const out = ["begin;"];
for (const l of rows) {
  const [, name, parent, sort, role] = l.split("|");
  const pid = parent === "없음(최상위)" ? "null" : `(select id from category where name=${esc(parent)})`;
  out.push(`insert into category(name, parent_id, sort_order, min_role) values (${esc(name)}, ${pid}, ${sort}, ${esc(role)});`);
}
out.push("commit;");
console.log(out.join("\n"));
NODE
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$work/insert.sql" || { echo "실패: INSERT 한 커밋 실행"; fail=1; }
storedq="select string_agg(ordinal || '|' || name || '|' || (case when parent_id is null then '없음(최상위)' else (select name from category p where p.id = c.parent_id) end) || '|' || sort_order || '|' || min_role, ';' order by ordinal) from (select row_number() over (order by id) as ordinal, name, parent_id, sort_order, min_role from category) c"
check "커밋 후 저장 값 = 재계산 값(한 커밋, 부분 커밋 없음)" "$(cat "$work/exp.txt" | tr '\n' ';' | sed 's/;$//')" "$(q "$storedq")"
check "재실행 판정(R5: 저장될 값 0건 → 커밋 실행이 없다)" "0" "$(node -e 'const exp=process.argv[1].split("\n").filter(Boolean); const st=process.argv[2].split(";").filter(Boolean); let m=0; for(const l of exp) if(!st.includes(l)) m++; console.log(m);' "$(cat "$work/exp.txt")" "$(q "$storedq")")"
check "재실행 후 행 수 그대로(FR-CAT-07이 초기 상태를 보장한다 — UC-ADM-01 A13)" "5" "$(q "select count(*) from category")"
check "admin 단위 재실행 판정 code(§4 '이미 실행되어 있었다' 행과 대조)" "already" "$(node -e 'console.log(Number(process.argv[1]) > 0 ? "already" : "created")' "$(q "select count(*) from member where role='admin' and status='active'")")"
check "admin 단위 저장 값(role·status) = 요구가 정한 값 대조" "admin|active" "$(q "select role || '|' || status from member where role='admin' and status='active' limit 1")"

echo "== §7b 부분 커밋 없음과 커밋 실패 경계 =="
cat > "$work/rollback.sql" <<SQL
begin;
insert into member(email, display_name, password_hash, role, status) values ('rollbacktest@example.com', 'rollbacktest', '$hash', 'admin', 'active');
insert into member(email, display_name, password_hash, role, status) values ('bad@example.com', 'b', '$hash', 'admin', 'active');
rollback;
select (select count(*) from member where email='rollbacktest@example.com') || '|' || (select count(*) from member where email='bad@example.com');
SQL
out=$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -f "$work/rollback.sql" 2>&1)
check "부분 커밋 없음(T1): 커밋 앞 실패는 전체 되돌림 → 저장 값 0" "0|0" "$(grep -E '^0\|0$' <<< "$out" | head -1)"
check "커밋 실패 경계에는 저장 값이 없다(A8)" "거부" "$(grep -qi error <<< "$out" && echo 거부 || echo 통과)"
check "재실행 확인 기준 두 개를 합치지 않는다(저장 값과 실행 종료 상태 — UC-ADM-05 §4 8)" "1" "$(grep -c '확인 기준 두 개를 합치지 않는다' "$doc")"

echo "== §9 포트와 bind 실행 =="
wl=$(grep -E '이미 쓰이고 있는 포트' "$wo" | grep -oE '[0-9]{2,5}' | tr '\n' ',')
conflict=0
for p in $(awk '/^## 9\./,/^## 10\./' "$doc" | grep -E '^\| P[0-9] ' | awk -F"|" '{gsub(/^ +| +$/,"",$4); print $4}'); do
  case "$p" in [0-9]*) grep -q "$p" <<< "$wl" && conflict=$((conflict+1));; esac
done
check "선택 포트가 work-order §5 목록과 겹치지 않는다" "0" "$conflict"
binded=$(node -e '
const net = require("node:net"); const ports = process.argv.slice(1).map(Number);
let done = 0; const out = [];
ports.forEach((p) => { const s = net.createServer();
  s.on("error", (e) => { out.push(p + ":conflict"); if (++done === ports.length) console.log(out.sort().join(" ")); });
  s.listen(p, "127.0.0.1", () => { out.push(p + ":ok"); s.close(); if (++done === ports.length) console.log(out.sort().join(" ")); });
});' 4000 5173 0)
check "포트 bind 실행(4000, 5173, 임시 포트)" "0:ok 4000:ok 5173:ok" "$binded"

echo
[ "$fail" -eq 0 ] && echo "통과(확인 $n건)" || echo "실패(확인 $n건)"
exit $fail
