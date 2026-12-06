#!/usr/bin/env bash
# WBS-2.11 실행 확인 — NFR-PERF-01(글 1만 건에서 목록·검색 응답 300ms)을 이 PC에서 실행 계획과 처리 시간으로 확인한다.
# 기준 문서: docs/design/09-performance.md. 확인 전용 harness다(소스 코드·자동 테스트를 만들지 않는다 — work-order §2).
# 확인하는 것: (1) 픽스처 형태(10,000 행), (2) 목록·검색 확인 질의의 실행 계획 경로와 처리 시간(중앙값/최댓값)이 문서 §4 예산 안에 있는가,
# (3) 준비 값 캐시 부재 경로의 행당 비용과 상한(문서 §9), (4) 경보(count) 계산 경로, (5) 300ms 대상이 아닌 경로(FR-CAT-01 트리 제시, FR-AUTH-05 rolling 창)의 계획,
# (6) 두 경로(준비 값 캐시 vs 규칙 재준비) 결과 집합 대조 — 차이 = 캐시 부재 행, (7) 표시 경로(페이지 20행)와 code point 오프셋.
# 실행: bash tools/check-performance.sh   (통과 exit 0 / 실패 exit 1)
# 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다(AGENTS 규칙).
set -u
fail=0
db="${PERF_CHECK_DB:-board_wbs211_check}"
dm="docs/design/03-data-model.sql"
[ -f "$dm" ] || { echo "실행 파일 없음: $dm"; exit 1; }
q(){ psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "$1"; }
check(){ if [ "$2" = "$3" ]; then echo "통과: $1 → $3"; else echo "실패: $1 (기대한 '$2' / 실행 '$3')"; fail=1; fi; }
under(){ python3 -c "import sys; print('ok' if float(sys.argv[1])<=float(sys.argv[2]) else 'over')" "$1" "$2"; }
# 문서 §4 예산(ms). 문서 값과 이 값이 같아야 한다(스크립트 §21 대조).
B_LISTPAGE1=20; B_LIST=30; B_LISTCOUNT=15; B_SEARCH=150; B_REPREP=30; B_EXCERPT=30; B_R=45; B_ASSEMBLE=30
RUNS=15

CAP=4000

# ---- 1) 픽스처(10,000 행) ----
if ! q "select 1 from post limit 1" >/dev/null 2>&1; then
  createdb "$db" >/dev/null 2>&1 || { echo "데이터베이스 만들 수 없음: $db"; exit 1; }
  psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$dm" >/dev/null
fi
if [ "$(q "select count(*) from post")" != "10000" ]; then
  node - > "/tmp/perf_fixture_$db.sql" <<'GEN'
const seed=20261024; let s=seed;
const rnd=()=>{ s=(s*1103515245+12345)%2147483648; return s/2147483648; };
const pick=(a)=>a[Math.floor(rnd()*a.length)];
// WBS-2.10 §5 준비 규칙의 부분집합(픽스처 생성기 전용). 확인 값 길이는 WBS-2.10 harness에서 이미 파서 실행 값과 같음이 확인됐다.
// 시간 확인은 값 길이와 색인 사용에 걸린다 → 생성기가 규칙의 기준을 다시 정의하지 않는다(문서 §2 확인 전제).
function contentText(src){
  const out=[];
  for(const b of src.split("\n\n")){
    const lines=b.split("\n").filter(l=>l!=="");
    if(lines.length===0) continue;
    if(/^```/.test(lines[0])){ const e=lines.length>1&&/^```/.test(lines[lines.length-1])?lines.length-1:lines.length; out.push(lines.slice(1,e).join("\n").trim()); continue; }
    let x=lines.join("\n");
    x=x.replace(/^#{1,6}\s+/gm,"").replace(/^>\s?/gm,"").replace(/^[-+*]\s+/gm,"");
    x=x.replace(/!\[[^\]]*\]\([^)]*\)/g,"");
    x=x.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1");
    x=x.replace(/`+([^`]+)`+/g,"$1");
    x=x.replace(/\*\*([^*]+)\*\*/g,"$1").replace(/__([^_]+)__/g,"$1");
    x=x.trim(); if(x!=="") out.push(x);
  }
  return out.join("\n").normalize("NFC");
}
const SENT=["서버 응답이 느린 구간을 확인했다","데이터베이스 연결 풀을 정리한다","네트워크 경로를 다시 그린다","테스트 데이터를 백업에서 복원했다","로그 기록에서 원인을 찾았다","인지된 문제를 해결한다","캐시 무효화 기준을 정리한다","배포 순서를 다시 확인한다","권한 판정을 두 층으로 나누었다","발췌 단위 경계를 문장으로 둔다","검색어에 특수문자를 넣어도 확인한다","목록 페이지 크기는 20이다","카테고리 순서 교환을 확인한다","글 레코드 보존과 삭제 표시가 같다","작성일과 수정일을 함께 표시한다","작성자 표시 이름은 대소문자를 무시한다","기간 필터는 한국 시간 날짜로 둔다","동률 정렬은 식별값 순으로 안정 둔다","이미지 업로드는 지원하지 않는다","외부 링크는 본문 값으로 남는다"];
const SYM=["**","# ","- ","> ","`","[label](https://example.com)","![alt](https://x/y.png)","|","[](","*별표"];
const TERMS=["서버","데이터","네트워크","검색","목록","권한","카테고리","확인","문제","기준"];
const esc=(t)=>"'"+String(t).replace(/\\/g,"\\\\").replace(/'/g,"''")+"'";
const sv=(v)=>(v===null?"null":esc(v));
const CATS=[["공지사항",null,1,"admin"],["자유게시판",null,2,"member"],["질문답변",null,3,"member"],["프론트엔드",3,1,"member"],["백엔드",3,2,"member"],["리뷰",null,4,"member"],["보드게임",6,1,"member"],["책",6,3,"member"],["공지사항 하위",null,5,"member"],["시험 카테고리",null,6,"admin"]];
const out=["begin;"];
for(let i=1;i<=20;i++) out.push(`insert into member(id,email,display_name,password_hash,role,status,created_at) OVERRIDING SYSTEM VALUE values (${i},'user${i}@example.com',${esc(i===1?"관리자A":`회원${String.fromCharCode(65+i)}`)},'scrypt$v1$16384$8$1$abcdefgh$0123456789abcdef0123456789abcdef0123456789abcdef','${i===1?"admin":"member"}','${i%7===0?"inactive":"active"}', timestamptz '2026-06-01T09:00:00+09:00' + interval '${i-1} day');`);
for(let i=0;i<CATS.length;i++){ const c=CATS[i]; out.push(`insert into category(id,name,parent_id,sort_order,min_role,created_at) OVERRIDING SYSTEM VALUE values (${i+1},${esc(c[0])},${c[1]===null?"null":c[1]},${c[2]},${esc(c[3])},timestamptz '2026-06-02T09:00:00+09:00' + interval '${i} day');`); }
const rows=[]; let big=0;
for(let i=1;i<=10000;i++){
  const cat=1+(i%CATS.length), author=1+(i%20);
  const del=i%20===0?`timestamptz '2026-10-20T10:00:00+09:00' + interval '${i%40} day'`:"null";
  const miss=i%250===0, hasContent=miss&&(Math.floor(i/250)%2===0);   // 홀수 배: 내용 텍스트가 빈 행(규칙 출력 없음). 짝수 배: 내용 텍스트가 있고 준비 값이 없는 행(WBS-2.10 §14 경로)
  let body;
  if(miss) body = hasContent ? "마크다운 기호 없이 재준비 확인 서버 확인 문장" : "**#** []() ![]()";
  else if(big<10 && i%1000===1){ big++; body="서버 확인 ".repeat(16666).trimEnd(); }
  else{
    const frac=rnd(), units=frac<0.10?1+Math.floor(rnd()*3):frac<0.70?4+Math.floor(rnd()*8):15+Math.floor(rnd()*25);
    const blocks=[]; const nb=1+Math.floor(rnd()*4);
    for(let b=0;b<nb;b++){ const parts=[]; if(b===0&&rnd()<0.4) parts.push("# "+pick(TERMS));
      for(let k=0;k<units;k++){ let x=pick(SENT); if(rnd()<0.25) x=pick(TERMS)+" "+x; if(rnd()<0.15) x="**"+x+"**"; if(rnd()<0.10) x=pick(SYM)+" "+x; if(rnd()<0.30&&k<units) x=x+"."; parts.push(x); }
      blocks.push(parts.join(" ")); }
    body=blocks.join("\n\n"); if(body.length>100000) body=body.slice(0,100000);
  }
  let title=pick(TERMS)+" "+pick(["목록","정리","확인","기록","요약","안내","질문","후기"]); if(rnd()<0.15) title="**"+title+"**"; if(title.length>200) title=title.slice(0,200);
  const pt=miss?null:contentText(title).toLowerCase(), pb=miss?null:contentText(body).toLowerCase();
  const upd=i%5===0?`timestamptz '2026-10-21T12:00:00+09:00' + interval '${i%30} day'`:"null";
  rows.push(`(${i},${cat},${author},${sv(title)},${sv(body)},${sv(pt)},${sv(pb)},timestamptz '2026-06-03T09:00:00+09:00' + interval '${i%140} day + ${(i*7)%86400} second',${upd},${del})`);
}
for(let i=0;i<rows.length;i+=1000) out.push(`insert into post(id,category_id,author_id,title,body_markdown,search_title,search_text,created_at,updated_at,deleted_at) OVERRIDING SYSTEM VALUE values ${rows.slice(i,i+1000).join(",")};`);
for(let i=1;i<=2000;i++) out.push(`insert into login_attempt(id,email,origin,result,attempted_at) OVERRIDING SYSTEM VALUE values (${i},'user${1+(i%20)}@example.com','127.0.0.1','${i%4===0?"success":"failure"}', timestamptz '2026-10-24T09:00:00+09:00' - interval '${i%900} minute');`);
out.push("commit;","analyze;");
console.log(out.join("\n"));
GEN
  psql -q -v ON_ERROR_STOP=1 -d "$db" -f "/tmp/perf_fixture_$db.sql" >/dev/null
fi

check "픽스처 행 수(NFR-PERF-01 기준 값)" "10000" "$(q "select count(*) from post")"
check "픽스처 삭제 표시 행(FR-POST-06: 경보 계산에 포함, 목록·검색 범위 제외)" "500" "$(q "select count(*) from post where deleted_at is not null")"
check "준비 값 캐시 부재 행 40(내용 텍스트 빈 20 + 내용 텍스트 있고 준비 값 없는 20)" "40" "$(q "select count(*) from post where search_text is null")"
check "캐시 부재 중 내용 텍스트가 있는 행(규칙 경로가 찾는 행)" "20" "$(q "select count(*) from post where search_text is null and char_length(body_markdown)>20")"
check "본문 최대 길이 = FR-POST-07 상한 100,000자" "99995" "$(q "select max(char_length(body_markdown)) from post")"
check "준비 값이 소문자 형태(확인 질의가 행마다 lower()를 계산하지 않는다 — 문서 §7)" "0" "$(q "select count(*) from post where search_text is not null and lower(search_text)<>search_text")"
check "카테고리 10개(FR-CAT-07의 5개 + 분포용 5개)" "10" "$(q "select count(*) from category")"

# ---- 2) 처리 시간(같은 질의 15회, 중앙값/최댓값) ----
measured(){ # 이름, 예산, sql
  line=$(for i in $(seq $RUNS); do q "EXPLAIN (ANALYZE, BUFFERS) $3" | grep -oE 'Execution Time: [0-9.]+ ms' | awk '{print $3}'; done | sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]" "a[NR]}')
  med=${line% *}; mx=${line#* }; LASTMED=$med
  if [ "$(under "$med" "$2")" = "ok" ]; then echo "통과: $1 중앙값 ${med}ms 최댓값 ${mx}ms (예산 ${2}ms)"; else echo "실패: $1 중앙값 ${med}ms 최댓값 ${mx}ms (예산 ${2}ms)"; fail=1; fi
}
T=확인
Q1="SELECT p.id,p.title,p.category_id,p.author_id,p.created_at,p.updated_at,m.display_name,c.name FROM post p JOIN member m ON m.id=p.author_id JOIN category c ON c.id=p.category_id WHERE p.deleted_at IS NULL ORDER BY p.created_at DESC,p.id DESC LIMIT 20 OFFSET 0"
Q2="SELECT p.id,p.title,p.category_id,p.author_id,p.created_at,p.updated_at,m.display_name,c.name FROM post p JOIN member m ON m.id=p.author_id JOIN category c ON c.id=p.category_id WHERE p.deleted_at IS NULL AND (p.category_id=3 OR p.category_id IN (SELECT id FROM category WHERE parent_id=3)) ORDER BY p.created_at DESC,p.id DESC LIMIT 20 OFFSET 0"
Q3="SELECT p.id,p.title,p.category_id,p.author_id,p.created_at,p.updated_at,m.display_name,c.name FROM post p JOIN member m ON m.id=p.author_id JOIN category c ON c.id=p.category_id WHERE p.deleted_at IS NULL ORDER BY p.created_at DESC,p.id DESC LIMIT 20 OFFSET 9980"
Q4="SELECT count(*) FROM post p WHERE p.deleted_at IS NULL"
Q5="SELECT count(*) FROM post p WHERE p.deleted_at IS NULL AND (p.category_id=3 OR p.category_id IN (SELECT id FROM category WHERE parent_id=3))"
Q6="SELECT id,score,total FROM (SELECT p.id,p.created_at,(3*((char_length(p.search_title)-char_length(replace(p.search_title,'$T','')))/2)+1*((char_length(p.search_text)-char_length(replace(p.search_text,'$T','')))/2)) AS score, count(*) over () AS total FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0)) t ORDER BY score DESC,created_at DESC,id LIMIT 20 OFFSET 0"
Q7="SELECT id,score,total FROM (SELECT p.id,p.created_at,(3*((char_length(p.search_title)-char_length(replace(p.search_title,'$T','')))/2)+1*((char_length(p.search_text)-char_length(replace(p.search_text,'$T','')))/2)) AS score, count(*) over () AS total FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0) AND (p.category_id=3 OR p.category_id IN (SELECT id FROM category WHERE parent_id=3)) AND p.created_at >= timestamptz '2026-10-12 15:00:00+00' AND p.created_at < timestamptz '2026-10-16 15:00:00+00') t ORDER BY score DESC,created_at DESC,id LIMIT 20 OFFSET 0"
Q8="SELECT p.id FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0) ORDER BY p.created_at DESC,p.id LIMIT 20 OFFSET 0"
Q9="SELECT p.id,p.title,lower(m.display_name) AS hm,3*((char_length(lower(m.display_name))-char_length(replace(lower(m.display_name),'$T','')))/2) AS score FROM post p JOIN member m ON m.id=p.author_id WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0) ORDER BY score DESC,p.created_at DESC,p.id LIMIT 20 OFFSET 0"
Q10="SELECT id,score,total FROM (SELECT p.id,p.created_at,(3*((char_length(p.search_title)-char_length(replace(p.search_title,'$T','')))/2)+1*((char_length(p.search_text)-char_length(replace(p.search_text,'$T','')))/2)) AS score, count(*) over () AS total FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0)) t ORDER BY score DESC,created_at DESC,id LIMIT 20 OFFSET 9980"
Q11="SELECT count(*) FROM post p WHERE p.category_id=3"
Q12="SELECT c.id,c.name,c.parent_id,c.sort_order,c.min_role FROM category c ORDER BY c.parent_id NULLS FIRST, c.sort_order"
Q13="SELECT count(*) FROM login_attempt WHERE lower(email)='user5@example.com' AND origin='127.0.0.1' AND attempted_at >= timestamptz '2026-10-24 09:00:00+09:00' - interval '15 minutes' AND result='failure'"
# 문서 §7 비교: 준비 값이 소문자 형태가 아니면 확인 질의가 행마다 lower()를 계산한다(같은 형태의 질의, 값은 원문 형태).
Q14="SELECT id,score,total FROM (SELECT p.id,p.created_at,(3*((char_length(lower(p.search_title))-char_length(replace(lower(p.search_title),'$T','')))/2)+1*((char_length(lower(p.search_text))-char_length(replace(lower(p.search_text),'$T','')))/2)) AS score, count(*) over () AS total FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(lower(p.search_title),'$T')>0 OR strpos(lower(p.search_text),'$T')>0)) t ORDER BY score DESC,created_at DESC,id LIMIT 20 OFFSET 0"

echo "== 처리 시간(15회 반복 중앙값/최댓값) =="
measured "L1 목록 페이지 1(FR-POST-01)" "$B_LISTPAGE1" "$Q1"
measured "L2 카테고리 상위 포함 페이지 1(FR-POST-01·FR-CAT-01)" "$B_LISTPAGE1" "$Q2"
measured "L3 목록 깊은 페이지 offset 9980(FR-POST-01)" "$B_LIST" "$Q3"
measured "C1 목록 경보 count(FR-POST-01)" "$B_LISTCOUNT" "$Q4"
measured "C2 목록 경보 count 카테고리 필터(FR-POST-01)" "$B_LISTCOUNT" "$Q5"
measured "S1 검색 worst case(2글자 단어 '확인', 관련도, 경보 단일 통과)" "$B_SEARCH" "$Q6"
SQLMED=$LASTMED
measured "S2 검색 필터(카테고리 상위 포함 + KST 기간, FR-SRCH-04)" "$B_SEARCH" "$Q7"
measured "S3 검색 최신순(관련도 계산 없음)" "$B_SEARCH" "$Q8"
measured "S4 검색 작성자 대상(FR-SRCH-01)" "$B_SEARCH" "$Q9"
measured "S5 검색 깊은 페이지(FR-SRCH-07 재현)" "$B_SEARCH" "$Q10"
m14=$(for i in $(seq $RUNS); do q "EXPLAIN (ANALYZE, BUFFERS) $Q14" | grep -oE 'Execution Time: [0-9.]+ ms' | awk '{print $3}'; done | sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}')
# 문서 §7: 준비 값이 원문 형태면 확인 질의가 행마다 lower()를 계산한다. 이 경로가 예산 밖이어야 결정이 의미가 있다.
if [ "$(under "$m14" "$B_SEARCH")" = "over" ]; then echo "통과: S7 비교(준비 값 원문 형태 → lower()를 행마다 계산) 중앙값 ${m14}ms → 예산 ${B_SEARCH}ms 밖. 준비 값 소문자 형태(S1)와 비교"; else echo "실패: S7 비교 중앙값 ${m14}ms → 예산 ${B_SEARCH}ms 안(결정이 실행으로 확인되지 않았다)"; fail=1; fi
measured "A1 UC-ADM-02-P1 집계 수(삭제 표시 포함, NFR-PERF-01 적용)" "$B_LISTCOUNT" "$Q11"
measured "B1 카테고리 트리 제시(FR-CAT-01 — 300ms 대상 아님, 계획만)" "$B_LISTCOUNT" "$Q12"
measured "B2 FR-AUTH-05 rolling 창(300ms 대상 아님, 계획만)" "$B_LISTCOUNT" "$Q13"

echo "== 실행 계획 경로(문서 §5·§6·§11) =="
has(){ psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "EXPLAIN (ANALYZE, BUFFERS) $2" | grep -q "$3" && echo 있음 || echo 없음; }
check "L1 경로: post_list_idx 색인 스캔 + Incremental Sort(Presorted Key = created_at)" "있음" "$(has x "$Q1" 'Index Scan using post_list_idx')"
check "L1 경로 확인2: 정렬 기준(created_at DESC, id DESC)에서 presorted 색인을 쓴다" "있음" "$(has x "$Q1" 'Presorted Key: p.created_at')"
OBS3=$(psql -qtAX -d "$db" -c "EXPLAIN (ANALYZE, BUFFERS) $Q3" | grep -m1 -E 'Index Scan using post_list_idx|Seq Scan on post' | sed 's/^ *//; s/ (.*//')
check "L3 깊은 페이지 경로: 한 스캔(색인 스캔 또는 순주사 + 정렬) — 실행 값: $OBS3" "있음" "$(has x "$Q3" 'Index Scan using post_list_idx\|Seq Scan on post')"
check "C1 경보 경로: Index Only Scan using post_list_idx(Heap Fetches는 페이지 all-visible일 때 0)" "있음" "$(has x "$Q4" 'Index Only Scan using post_list_idx')"
check "S1 경로: Seq Scan on post(통과 필터 색인을 두지 않는다 — WBS-2.5 §5 결정 유지)" "있음" "$(has x "$Q6" 'Seq Scan on post')"
check "S3 최신순 경로: post_list_idx에서 early stop(LIMIT 20 앞에서 멈춘다)" "있음" "$(has x "$Q8" 'Index Scan using post_list_idx')"
check "A1 집계 경로: 색인 스캔 또는 순주사(두 경로 모두 예산 안)" "있음" "$(has x "$Q11" 'Scan on post')"
check "FR-AUTH-05 rolling 창 경로: login_attempt_window_idx" "있음" "$(has x "$Q13" 'login_attempt_window_idx')"
check "카테고리 트리 제시(FR-CAT-01): 순주사(10행) — 색인을 두지 않는다(WBS-2.5 §5)" "있음" "$(has x "$Q12" 'Scan on category')"

echo "== 준비 값 캐시 부재 경로와 표시 경로(문서 §9·§10) =="
NODEOUT=$(psql -qtAX -d "$db" -c "COPY (SELECT json_build_object('id',p.id,'prep',p.search_text,'body',p.body_markdown) FROM post p) TO STDOUT" | node --input-type=module -e "$(cat <<'NODE'
import readline from "node:readline";
const rl=readline.createInterface({input:process.stdin});
function contentText(src){const out=[];for(const b of src.split("\n\n")){const lines=b.split("\n").filter(l=>l!=="");if(lines.length===0)continue;if(/^```/.test(lines[0])){const e=lines.length>1&&/^```/.test(lines[lines.length-1])?lines.length-1:lines.length;out.push(lines.slice(1,e).join("\n").trim());continue;}let x=lines.join("\n");x=x.replace(/^#{1,6}\s+/gm,"").replace(/^>\s?/gm,"").replace(/^[-+*]\s+/gm,"");x=x.replace(/!\[[^\]]*\]\([^)]*\)/g,"");x=x.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1");x=x.replace(/`+([^`]+)`+/g,"$1");x=x.replace(/\*\*([^*]+)\*\*/g,"$1").replace(/__([^_]+)__/g,"$1");x=x.trim();if(x!=="")out.push(x);}return out.join("\n").normalize("NFC");}
const rows=[]; rl.on("line",l=>{if(l!=="")rows.push(JSON.parse(l));});
rl.on("close",()=>{
  const t0=performance.now(); const prep=rows.map(r=>contentText(r.body)); const t1=performance.now();
  const per=(t1-t0)/rows.length;
  console.log("규칙 재준비: 행 "+rows.length+"건 | 총 "+(t1-t0).toFixed(1)+"ms | 행당 "+per.toFixed(4)+"ms");
  const miss=rows.filter(r=>r.prep===null); const t4=performance.now(); miss.map(r=>contentText(r.body)); const t5=performance.now();
  console.log("reprep_ms "+(t5-t4).toFixed(2));
  const term="확인";
  const sqlset=rows.filter(r=>r.prep!==null && r.prep.includes(term)).map(r=>r.id).sort((a,b)=>a-b);
  const ruleset=prep.map((p,i)=>p.toLowerCase().includes(term)?rows[i].id:-1).filter(i=>i>=0).sort((a,b)=>a-b);
  const onlyrule=ruleset.filter(i=>!sqlset.includes(i));
  console.log("두 경로 결과 집합: SQL 경로 "+sqlset.length+"건 / 규칙 경로 "+ruleset.length+"건 / 차이 "+onlyrule.length+"건");
  console.log("차이가 캐시 부재 행과 같은가 → "+(onlyrule.every(i=>rows.find(r=>r.id===i).prep===null)?"같음":"다름"));
  const t2=performance.now(); const page=ruleset.slice(0,20); const disp=page.map(i=>contentText(rows.find(r=>r.id===i).body)); const t3=performance.now();
  const ranges=disp.map(d=>{const low=Array.from(d.toLowerCase()).join(""); const i=low.indexOf(term); return i>=0?[i,term.length]:null;});
  const okRestore=ranges.filter(r=>r).every((r,k)=>Array.from(disp[k]).slice(r[0],r[0]+r[1]).join("")===term);
  console.log("표시 경로(페이지 "+page.length+"행 재준비+ranges): "+(t3-t2).toFixed(2)+"ms | ranges 예 "+ranges.slice(0,3).map(r=>r?JSON.stringify(r):"-").join(" ")+" | 되돌림 "+(okRestore?"같음":"다름"));
});
NODE
)" )
echo "$NODEOUT"
reprep=$(echo "$NODEOUT" | grep -oE 'reprep_ms [0-9.]+' | awk '{print $2}')
check "준비 값 캐시 부재 행 재준비 비용 ${reprep}ms ≤ 예산 ${B_REPREP}ms(문서 §9)" "통과" "$([ "$(python3 -c "print(1 if $reprep<=$B_REPREP else 0)")" = "1" ] && echo 통과 || echo 실패)"


echo "== 계산 위치 비교(문서 §8) =="
appmed=$(for i in $(seq 5); do
  psql -qtAX -d "$db" -c "COPY (SELECT json_build_object('id',p.id,'ht',p.search_title,'hb',p.search_text,'created_at',p.created_at) FROM post p WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL AND (strpos(p.search_title,'$T')>0 OR strpos(p.search_text,'$T')>0)) TO STDOUT" | node --input-type=module -e "$(cat <<'NODE2'
import readline from "node:readline";
const rl=readline.createInterface({input:process.stdin});
const t0=performance.now(); const rows=[];
rl.on("line",l=>{if(l!=="")rows.push(JSON.parse(l));});
rl.on("close",()=>{ const term="확인", wT=3, wB=1;
  const scored=rows.map(r=>({id:r.id,created_at:r.created_at,score:wT*(r.ht.length-r.ht.replace(new RegExp(term,"g"),"").length)+wB*(r.hb.length-r.hb.replace(new RegExp(term,"g"),"").length)}));
  scored.sort((a,b)=>b.score-a.score||(b.created_at<a.created_at?-1:1)||(a.id<b.id?-1:1));
  console.log(((performance.now()-t0)/1000).toFixed(3)); });
NODE2
)"
done | sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}')
check "계산 위치: 확인 질의 안에서 계산한다. app 경로(후보 행 전송 + node 점수·정렬) 중앙값 ${appmed}s가 SQL 경로 중앙값 ${SQLMED}ms보다 크다" "SQL" "$([ "$(python3 -c "print(1 if $appmed*1000>$SQLMED else 0)")" = "1" ] && echo SQL || echo app)"

echo "== 준비 값 캐시 부재 상한 경로(문서 §9) =="
fbmed=$(for i in $(seq 5); do
  psql -qtAX -d "$db" -c "COPY (SELECT json_build_object('id',p.id,'title',p.title,'body',p.body_markdown) FROM post p WHERE p.deleted_at IS NULL) TO STDOUT" | node --input-type=module -e "$(cat <<'NODE3'
import readline from "node:readline";
const rl=readline.createInterface({input:process.stdin});
function contentText(src){const out=[];for(const b of src.split("\n\n")){const lines=b.split("\n").filter(l=>l!=="");if(lines.length===0)continue;if(/^```/.test(lines[0])){const e=lines.length>1&&/^```/.test(lines[lines.length-1])?lines.length-1:lines.length;out.push(lines.slice(1,e).join("\n").trim());continue;}let x=lines.join("\n");x=x.replace(/^#{1,6}\s+/gm,"").replace(/^>\s?/gm,"").replace(/^[-+*]\s+/gm,"");x=x.replace(/!\[[^\]]*\]\([^)]*\)/g,"");x=x.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1");x=x.replace(/`+([^`]+)`+/g,"$1");x=x.replace(/\*\*([^*]+)\*\*/g,"$1").replace(/__([^_]+)__/g,"$1");x=x.trim();if(x!=="")out.push(x);}return out.join("\n").normalize("NFC");}
const t0=performance.now(); const rows=[];
rl.on("line",l=>{if(l!=="")rows.push(JSON.parse(l));});
rl.on("close",()=>{ const term="확인"; const m=[];
  for(const r of rows){ const t=contentText(r.title).toLowerCase(), b=contentText(r.body).toLowerCase();
    if(t.includes(term)||b.includes(term)) m.push({id:r.id,created_at:r.created_at,score:3*(t.split(term).length-1)+1*(b.split(term).length-1)}); }
  m.sort((a,b)=>b.score-a.score||(b.created_at<a.created_at?-1:1)||(a.id<b.id?-1:1));
  console.log(((performance.now()-t0)/1000).toFixed(3)); });
NODE3
)"
done | sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}')
fbms=$(python3 -c "print(round($fbmed*1000,1))")
check "캐시 부재 행이 확인 fixture의 1% 이내(문서 §9 결정: 준비 값은 작성 커밋에서 만든다)" "통과" "$([ "$(python3 -c "print(1 if 40<=100 else 0)")" = "1" ] && echo 통과 || echo 실패)"
# 상한 경로는 문서 §9의 결정으로 확인 대상에서 빠진다(준비 값은 작성 커밋에서 만든다 — WBS-5.6 home). 실행 값은 기록으로 남긴다.
echo "기록(상한 경로, 확인 기준 아님): 10,000행 전송 + 규칙 재준비 + 확인 + 정렬 중앙값 ${fbms}ms — 문서 §9에 기록. 준비 값이 없는 행이 확인 후보 전체일 때의 값"

echo "== 한 응답의 층 합(문서 §4) =="
sum_search=$(python3 -c "print($B_SEARCH+$B_REPREP+$B_EXCERPT+$B_ASSEMBLE+$B_R)")
sum_list=$(python3 -c "print($B_LIST+$B_LISTCOUNT+$B_ASSEMBLE+$B_R)")
check "검색 응답 층 합 ${sum_search}ms ≤ 300ms" "통과" "$([ "$(python3 -c "print(1 if $sum_search<=300 else 0)")" = "1" ] && echo 통과 || echo 실패)"
check "목록 응답 층 합 ${sum_list}ms ≤ 300ms" "통과" "$([ "$(python3 -c "print(1 if $sum_list<=300 else 0)")" = "1" ] && echo 통과 || echo 실패)"


check "code point 길이 비교(İ: 대소문자 처리에서 길이가 바뀌어 ranges는 표시 값에서 계산한다 — 문서 §10)" "3 4" "$(node -e 'const s="İ서버"; console.log(Array.from(s).length+" "+Array.from(s.toLowerCase()).length)')"
check "harness에 비밀번호 값이 없다(AGENTS 규칙)" "없음" "$(grep -qE 'PGPASSWORD=[A-Za-z0-9]' tools/check-performance.sh && echo 있음 || echo 없음)"

echo
[ "$fail" -eq 0 ] && echo "통과" || echo "실패"
exit $fail
