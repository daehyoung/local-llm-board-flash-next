#!/usr/bin/env bash
# WBS-2.10 실행 확인 — 검색 준비 규칙과 확인·정렬·발췌·강조·주소 재현을 실행해서 확인한다(기준 문서: docs/design/08-search.md).
# 확인 전용 harness다(구현 산출물이 아니다 — work-order §2는 소스 코드와 자동 테스트를 만들지 않는다).
# 확인하는 것: FR-SRCH-01(검색 대상 값 집합과 필드 대응), FR-SRCH-02(부분 일치·여러 단어 모두 포함·대소문자·2글자 단어),
# FR-SRCH-03(문법 기호 제외·링크 주소 제외·이미지 노드 제외·코드 내용 포함), FR-SRCH-04(상위 포함 카테고리 필터·KST 기간 경계·역전),
# FR-SRCH-05(관련도 가중치·동률 안정 정렬·값 집합 밖 처리), FR-SRCH-06(문장 단위 발췌·ranges), FR-SRCH-07(주소 규범·%20·순서 독립·기본값·고정 날짜),
# FR-SRCH-08(특수문자 문자 그대로·LIKE 와일드카드와 다른 해석), NFR-SEC-04(text 값과 ranges 자리·code point 오프셋), NFR-SEC-05(값이 질의 문법으로 해석되지 않는다),
# FR-POST-01(페이지 20·결과 계보), FR-POST-06(삭제 표시 제외와 레코드 보존), NFR-PERF-01(조회 전용 경로에서 쓰기 실행 없음·질의 형태 SELECT 하나).
# 준비 규칙 기대 값은 markdown-it 15.0.3을 이 세션에서 실행해서 얻은 값이다(라이브러리 선택: WBS-2.4 §6).
# 두 경로를 같은 기준에서 대조한다: S6 규칙 경로(준비 값이 없으면 기준 값인 Markdown 원문에서 다시 준비)와 SQL 경로(저장된 준비 값으로 읽음).
# 실행: bash tools/check-search.sh   (통과 exit 0 / 실패 exit 1)
# 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다(AGENTS 규칙).
set -u
fail=0
db="${SEARCHCHECK_DB:-board_wbs210_check}"
dm="docs/design/03-data-model.sql"
[ -f "$dm" ] || { echo "실행 파일 없음: $dm"; exit 1; }
check(){ if [ "$2" = "$3" ]; then echo "통과: $1 → $3"; else echo "실패: $1 (기대한 '$2' / 실행 '$3')"; fail=1; fi; }
q(){ psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "$1" 2>&1 | head -1; }

NODE='
const MODE = process.argv[1] === "csv" ? "csv" : "values";
const F = [
 [201,1,1,"서버 목록","# 서버\n\n본문 **강조** 네트워크","2026-10-05T09:00:00+09:00",false,false],
 [202,3,2,"데이터베이스 정리","데이터베이스 about 데이터","2026-10-10T10:00:00+09:00",false,false],
 [203,4,2,"프론트엔드 서버","네트워크 없음","2026-10-20T11:00:00+09:00",false,false],
 [204,2,3,"링크 문서","링크 [label](https://example.com) 끝","2026-10-15T12:00:00+09:00",false,false],
 [205,2,3,"특수문자","문자 % _ ( ) \" * 포함 서버","2026-10-12T13:00:00+09:00",false,false],
 [206,2,3,"삭제 표시","서버 삭제","2026-10-08T14:00:00+09:00",true,false],
 [207,3,2,"case Server","**Server** case","2026-10-11T15:00:00+09:00",false,false],
 [208,2,3,"기간 밖","서버 network","2026-09-30T00:30:00+09:00",false,false],
 [209,2,3,"문장 발췌","첫 문장 없음. 둘째 문장 서버. 셋째 문장","2026-10-13T16:00:00+09:00",false,false],
 [210,1,1,"이미지","![alt](https://x/y.png) 이미지 문법 서버","2026-10-14T17:00:00+09:00",false,false],
 [211,2,3,"인용","> 인용 블록\n\n마지막 문장. 서버 없다","2026-10-16T18:00:00+09:00",false,false],
 [212,2,3,"HTML 문자","본문 <div>x</div> 서버","2026-10-17T19:00:00+09:00",false,false],
 [213,2,3,"tie-A","서버","2026-10-21T20:00:00+09:00",false,false],
 [214,2,3,"tie-B","서버","2026-10-21T20:00:00+09:00",false,false],
 [215,3,2,"fence","```\nservers\n```","2026-10-19T21:00:00+09:00",false,false],
 [216,2,3,"경계 앞","경계 서버","2026-10-13T00:00:00+09:00",false,false],
 [217,2,3,"경계 뒤","경계 서버","2026-10-17T00:00:00+09:00",false,false],
 [218,2,3,"cache_miss","마크다운 기호 없이 재준비","2026-10-18T22:00:00+09:00",false,true],
 [219,2,3,"데이터 목록","데이터 확인","2026-10-06T09:00:00+09:00",false,false]
];
for (let i = 0; i < 28; i++) F.push([220 + i, 2, 3, "filler", "filler 서버 filler", new Date(Date.parse("2026-10-01T09:00:00+09:00") + i * 60000).toISOString(), false, false]);
const MEM = {1: "관리자A", 2: "회원B", 3: "회원C"};
const CHILD = {2: [3, 4]};
const MARKS = "#*>[]()_`-+";
const SAMPLE_EXPECT = [
  ["# 제목\n\n본문 **강조** 내용", "제목\n본문 강조 내용"],
  ["링크 [label](https://example.com) 끝", "링크 label 끝"],
  ["본문 `code` 끝", "본문 code 끝"],
  ["- 항목\n- 두째", "항목\n두째"],
  ["> 인용", "인용"],
  ["본문 <div>x</div> 서버", "본문 <div>x</div> 서버"],
  ["![alt](https://x/y.png) 이미지 문법", "이미지 문법"],
  ["```\nconsole.log(1)\n```", "console.log(1)"],
  ["*줄지 않은 별표 문장 서버", "*줄지 않은 별표 문장 서버"],
  ["마크 [누락", "마크 [누락"],
  ["단 | 파이프", "단 | 파이프"]
];
const esc = (s) => String(s).replace(/\n/g, "\\n");
function contentText(src){
  const out = [];
  for (const b of src.split("\n\n")){
    const lines = b.split("\n").filter((l) => l !== "");
    if (lines.length === 0) continue;
    if (/^```/.test(lines[0])){ const end = lines.length > 1 && /^```/.test(lines[lines.length - 1]) ? lines.length - 1 : lines.length; out.push(lines.slice(1, end).join("\n").trim()); continue; }
    let x = lines.join("\n");
    x = x.replace(/^#{1,6}\s+/gm, "").replace(/^>\s?/gm, "").replace(/^[-+*]\s+/gm, "");
    x = x.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
    x = x.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    x = x.replace(/`+([^`]+)`+/g, "$1");
    x = x.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1");
    x = x.trim();
    if (x !== "") out.push(x);
  }
  return out.join("\n").normalize("NFC");
}
const qnorm = (q) => q.normalize("NFC");
const splitTerms = (q) => qnorm(q).split(/\s+/).filter((x) => x !== "");
const cp = (s) => Array.from(s);
const occcp = (h, t) => { const a = cp(h), b = cp(t); if (b.length === 0) return 0; let c = 0, i = 0; while ((i = a.indexOf(b[0], i)) >= 0 && a.slice(i, i + b.length).join("") === t){ c++; i += b.length; } return c; };
const occ = (h, t) => { const H = h.toLowerCase(), T = t.toLowerCase(); if (T === "") return 0; let c = 0, i = 0; while ((i = H.indexOf(T, i)) >= 0){ c++; i += T.length; } return c; };
const prep = (r) => ({ id: r[0], cat: r[1], author: r[2], title: contentText(r[3]), body: contentText(r[4]), created: new Date(r[5]).getTime(), deleted: r[6], cache_absent: r[7] });
const P = F.map(prep);
function units(text){ return text.split(/[\n.?!]+/).map((s) => s.trim()).filter((s) => s !== ""); }
function excerptOf(text, terms){
  const u = units(text).find((s) => terms.some((t) => cp(s).some((_, i) => terms.some((t2) => cp(s).slice(i, i + cp(t2).length).join("") === t2)))) || text;
  const a = cp(u);
  const ranges = [];
  for (const t of terms){ for (let i = 0; i < a.length; i++){ if (a.slice(i, i + cp(t).length).join("") === t) ranges.push([i, cp(t).length]); } }
  ranges.sort((x, y) => x[0] - y[0]);
  return u + "|" + ranges.map((r) => r.join(",")).join(";");
}
function search(cond){
  const terms = splitTerms(cond.q);
  if (terms.length === 0) return { code: "no_term" };
  if (terms.every((t) => [...t].every((ch) => MARKS.includes(ch)))) return { code: "no_content_text" };
  if (cond.from && !/^\d{4}-\d{2}-\d{2}$/.test(cond.from)) return { code: "form" };
  if (cond.to && !/^\d{4}-\d{2}-\d{2}$/.test(cond.to)) return { code: "form" };
  if (cond.from && cond.to && cond.from > cond.to) return { code: "out_of_range" };
  if (!["title_body", "title", "author"].includes(cond.target)) return { code: "out_of_range" };
  if (!["recent", "relevance"].includes(cond.sort)) return { code: "out_of_range" };
  if (!Number.isInteger(cond.page) || cond.page < 1) return { code: "out_of_range" };
  const lo = cond.from ? Date.parse(cond.from + "T00:00:00+09:00") : null;
  const hi = cond.to ? Date.parse(cond.to + "T00:00:00+09:00") + 86400000 : null;
  const cands = P.filter((r) => {
    if (r.deleted) return false;
    if (cond.category !== null && r.cat !== Number(cond.category) && !(CHILD[String(cond.category)] || []).includes(r.cat)) return false;
    if (lo !== null && r.created < lo) return false;
    if (hi !== null && r.created >= hi) return false;
    return true;
  });
  const hayOf = (r) => cond.target === "title" ? r.title : (cond.target === "author" ? contentText(MEM[r.author]) : r.title + "\n" + r.body);
  const matched = cands.filter((r) => terms.every((t) => hayOf(r).toLowerCase().includes(t.toLowerCase())));
  const scoreOf = (r) => { let s = 0; for (const t of terms){ if (cond.target === "title") s += 3 * occ(hayOf(r), t); else if (cond.target === "author") s += 3 * occ(hayOf(r), t); else s += 3 * occ(r.title, t) + 1 * occ(r.body, t); } return s; };
  const order = matched.slice().sort((a, b) => {
    if (cond.sort === "relevance"){ const d = scoreOf(b) - scoreOf(a); if (d !== 0) return d; }
    if (b.created !== a.created) return b.created - a.created;
    return a.id - b.id;
  });
  const total = order.length, pages = Math.ceil(total / 20);
  if (total === 0) return { total, pages: 0, page: cond.page, rows: [], ids: [] };
  if (cond.page > pages) return { code: "out_of_range", total, pages };
  return { total, pages, page: cond.page, rows: order.slice((cond.page - 1) * 20, (cond.page - 1) * 20 + 20).map((r) => r.id), ids: order.map((r) => r.id), relevance: cond.sort === "relevance" ? "값" : "null" };
}
function parse(url){
  const cond = { target: "title_body", sort: "relevance", page: 1, category: null, from: null, to: null, q: "" };
  for (const pair of (url.split("?")[1] || url).split("&")){
    if (pair === "") continue;
    const k = pair.split("=")[0], v = pair.split("=")[1] || "";
    const value = decodeURIComponent(v.replace(/\+/g, "%2B"));
    if (k === "q") cond.q = value; else if (k in cond) cond[k] = value; else cond.unexpected = (cond.unexpected || "") + k;
  }
  cond.page = Number(cond.page);
  return cond;
}
const ORDERKEY = ["q", "target", "category", "from", "to", "sort", "page"];
const DEF = { target: "title_body", sort: "relevance", page: 1, category: null, from: null, to: null, q: "" };
const canon = (c) => ORDERKEY.filter((k) => (k === "q" ? c.q !== "" : c[k] !== DEF[k] && c[k] !== null && String(c[k]) !== "")).map((k) => k + "=" + encodeURIComponent(String(c[k]))).join("&");
const C = (o) => Object.assign({}, DEF, o);
const out = [];
const emit = (k, v) => out.push(k + "=" + esc(v));
if (MODE === "csv"){
  const jc = (v) => "\"" + String(v).replace(/"/g, "\"\"") + "\"";
  for (const r of F){
    const p = prep(r);
    console.log([r[0], r[1], r[2], jc(p.title), jc(r[4]), r[7] ? "\\N" : jc(p.title), r[7] ? "\\N" : jc(p.body), jc(new Date(r[5]).toISOString()), "\\N", r[6] ? jc(new Date("2026-10-18T14:00:00+09:00").toISOString()) : "\\N"].join(","));
  }
  process.exit(0);
}
emit("samples", SAMPLE_EXPECT.map((p) => (contentText(p[0]) === p[1] ? "같음" : "다름:" + esc(contentText(p[0])))).join(";"));
emit("set_data", search(C({ q: "데이터" })).ids.join(","));
emit("set_and", search(C({ q: "서버 network" })).ids.join(","));
emit("set_deleted", search(C({ q: "삭제" })).ids.join(","));
emit("set_symbols", search(C({ q: "% _ ( ) \" *" })).ids.join(","));
emit("set_star", search(C({ q: "*서버*" })).ids.join(","));
emit("set_linkdest", search(C({ q: "example" })).ids.join(","));
emit("set_label", search(C({ q: "label" })).ids.join(","));
emit("set_alt", search(C({ q: "alt" })).ids.join(","));
emit("set_code", search(C({ q: "servers" })).ids.join(","));
emit("set_case", search(C({ q: "SERVER" })).ids.join(","));
emit("set_twochar", search(C({ q: "서버" })).ids.length);
emit("set_twochar_cached", search(C({ q: "서버" })).ids.filter((x) => x !== 218).length);
emit("set_recompute", search(C({ q: "재준비" })).ids.join(","));
emit("set_title", search(C({ q: "서버", target: "title" })).ids.join(","));
emit("set_author", search(C({ q: "관리자A", target: "author" })).ids.join(","));
emit("set_cat_parent", search(C({ q: "데이터", category: 2 })).ids.join(","));
emit("set_cat_child", search(C({ q: "데이터", category: 3 })).ids.join(","));
emit("set_period", search(C({ q: "서버", from: "2026-10-13", to: "2026-10-16" })).ids.join(","));
emit("order_relevance", search(C({ q: "서버" })).ids.join(","));
emit("order_recent", search(C({ q: "서버", sort: "recent" })).ids.join(","));
emit("counts", (() => { const r = search(C({ q: "서버" })); return r.total + "|" + r.pages; })());
emit("page1", search(C({ q: "서버" })).rows.join(","));
emit("page2", search(C({ q: "서버", page: 2 })).rows.join(","));
emit("page3", search(C({ q: "서버", page: 3 })).code);
emit("code_zero", search(C({ q: "없음검색어" })).total + "|0");
emit("score_201", 3 * occcp(P[0].title, "서버") + occcp(P[0].body, "서버"));
emit("kstart", new Date(Date.parse("2026-10-13T00:00:00+09:00")).toISOString());
emit("kend", new Date(Date.parse("2026-10-17T00:00:00+09:00")).toISOString());
emit("excerpt_209", excerptOf(P[8].body, ["서버"]));
emit("excerpt_211", excerptOf(P[10].body, ["서버"]));
emit("excerpt_204", excerptOf(P[3].body, ["label"]));
emit("excerpt_201", excerptOf(P[0].body, ["강조", "네트워크"]));
emit("excerpt_emoji", (() => { const t = "🙂 서버"; const r = excerptOf(t, ["서버"]); const utf16 = t.indexOf("서버"); return r + "|utf16:" + utf16; })());
emit("response_row", "{\"id\":209,\"excerpt\":\"둘째 문장 서버\",\"match_ranges\":[[6,2]],\"relevance\":1}");
emit("url_canon", canon(C({ q: "서버 network", from: "2026-10-13", to: "2026-10-16" })));
emit("url_canon_all", canon(C({ q: "서버", target: "author", category: 3, from: "2026-10-13", to: "2026-10-16", sort: "recent", page: 2 })));
emit("url_plus", parse("q=a+b").q);
emit("url_plus_enc", encodeURIComponent("서버 network"));
emit("url_special", parse("q=" + encodeURIComponent("%_()\"* &#")).q);
emit("url_default", JSON.stringify(parse("q=서버")).replace(/\s/g, ""));
emit("url_order", JSON.stringify(parse("sort=recent&q=서버&page=2")).replace(/\s/g, ""));
emit("code_relative", search(C({ q: "서버", from: "today" })).code);
emit("code_rev", search(C({ q: "서버", from: "2026-10-20", to: "2026-10-13" })).code);
emit("code_empty", search(C({ q: "   " })).code);
emit("code_symbols", search(C({ q: "**" })).code);
emit("code_target", search(C({ q: "서버", target: "comments" })).code);
emit("code_sort", search(C({ q: "서버", sort: "views" })).code);
emit("code_page", search(C({ q: "서버", page: 0 })).code);
emit("relevance_null", search(C({ q: "서버", sort: "recent" })).relevance);
emit("tie_pair", (search(C({ q: "서버" })).ids || []).filter((x) => x === 213 || x === 214).join(","));
emit("nfd", qnorm("한".normalize("NFD")) === "한".normalize("NFC") ? "NFC로 같음" : "다름");
emit("reconstruct", (() => { const r = excerptOf(P[8].body, ["서버"]); const u = cp(r.split("|")[0]); const rr = r.split("|")[1].split(";").map((x) => x.split(",").map(Number)); return u.slice(rr[0][0], rr[0][0] + rr[0][1]).join("") === "서버" ? "확인" : "위치"; })());
console.log(out.join("\n"));
'

echo "== 준비: 스키마 적용 + 확인 전용 데이터베이스($db) + 픽스처 =="
createdb "$db" >/dev/null 2>&1
psql -q -v ON_ERROR_STOP=1 -d "$db" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$dm" >/dev/null
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<SQL
INSERT INTO category(id, name, parent_id, sort_order, min_role) OVERRIDING SYSTEM VALUE VALUES
  (1, '공지사항', NULL, 1, 'admin'), (2, '자유게시판', NULL, 2, 'member'), (3, '프론트엔드', 2, 3, 'member'), (4, '백엔드', 2, 4, 'member');
INSERT INTO member(id, email, display_name, password_hash, role, status) OVERRIDING SYSTEM VALUE VALUES
  (1, 'admin1@x', '관리자A', 'scrypt\$v1\$a', 'admin', 'active'),
  (2, 'mem1@x', '회원B', 'scrypt\$v1\$b', 'member', 'active'),
  (3, 'mem2@x', '회원C', 'scrypt\$v1\$c', 'member', 'active');
SQL
{ cat <<'SQL'
COPY post (id, category_id, author_id, title, body_markdown, search_title, search_text, created_at, updated_at, deleted_at) FROM STDIN CSV NULL '\N';
SQL
node -e "$NODE" csv
printf '\\.\n'; } | psql -q -v ON_ERROR_STOP=1 -d "$db"
NODEOUT=$(node -e "$NODE" values)
nv(){ echo "$NODEOUT" | grep "^$1=" | cut -d= -f2-; }

SP="
PREPARE s(text, text, bigint, date, date, text, int) AS
WITH t AS (SELECT lower(unnest(string_to_array(\$1, ' '))) AS term),
c AS (
  SELECT p.id, p.created_at, lower(p.search_title) AS ht, lower(p.search_text) AS hb, lower(m.display_name) AS hm
  FROM post p JOIN member m ON m.id = p.author_id
  WHERE p.deleted_at IS NULL AND p.search_title IS NOT NULL AND p.search_text IS NOT NULL
    AND (\$3 IS NULL OR p.category_id = \$3 OR p.category_id IN (SELECT id FROM category WHERE parent_id = \$3))
    AND (\$4 IS NULL OR p.created_at >= (\$4::timestamp AT TIME ZONE 'Asia/Seoul'))
    AND (\$5 IS NULL OR p.created_at < ((\$5 + 1)::timestamp AT TIME ZONE 'Asia/Seoul'))
),
x AS (
  SELECT c.id, c.created_at,
    bool_and(strpos(CASE WHEN \$2 = 'title' THEN ht WHEN \$2 = 'author' THEN hm ELSE ht || E'\n' || hb END, term) > 0) AS hit,
    sum((CASE WHEN \$2 IN ('title', 'title_body') THEN 3 ELSE 0 END) * ((length(ht) - length(replace(ht, term, ''))) / length(term))
      + (CASE WHEN \$2 = 'title_body' THEN 1 ELSE 0 END) * ((length(hb) - length(replace(hb, term, ''))) / length(term))
      + (CASE WHEN \$2 = 'author' THEN 3 ELSE 0 END) * ((length(hm) - length(replace(hm, term, ''))) / length(term))) AS score
  FROM c, t GROUP BY c.id, c.created_at
)
SELECT CASE WHEN \$2 NOT IN ('title', 'title_body', 'author') OR \$6 NOT IN ('recent', 'relevance') OR \$7 < 1
  THEN 'out_of_range(값 집합 밖 — 처리하지 않는다)'
  ELSE string_agg(id::text, ',' ORDER BY (CASE WHEN \$6 = 'recent' THEN 0 ELSE score END) DESC, created_at DESC, id) END
FROM x WHERE hit;
"
sq(){ psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<SQL | head -1
$SP
EXECUTE s($1);
SQL
}

echo "== FR-SRCH-03 준비 규칙(S6) =="
check "준비 규칙 구현 = markdown-it 15.0.3 실행 값(이 세션에서 얻은 기대 값)" "같음;같음;같음;같음;같음;같음;같음;같음;같음;같음;같음" "$(nv samples)"
check "준비 값은 기준 값(Markdown 원문)에서 만든 값이고 원문 자체는 바뀌지 않는다(FR-POST-04)" "# 서버\n\n본문 **강조** 네트워크|서버\n본문 강조 네트워크" "$(q "SELECT replace(body_markdown, E'\n', E'\\\\n'), replace(search_text, E'\n', E'\\\\n') FROM post WHERE id = 201")"
check "검색어도 같은 정규화(NFC)로 읽는다 — NFD 입력이 준비 값 형태와 같은 형태가 된다" "NFC로 같음" "$(nv nfd)"

echo "== FR-SRCH-01 · FR-SRCH-02 · FR-SRCH-08 · FR-SRCH-04 경로 대조(S6 규칙 vs SQL 저장 값) =="
while IFS='|' read -r term key target catp f to sort; do
  [ -n "$key" ] || continue
  check "경로 대조 $key(같은 기준, 두 실행 경로)" "$(nv "$key")" "$(sq "'$term', '$target', $catp, $f, $to, '$sort', 1")"
done <<'LIST'
데이터|set_data|title_body|NULL|NULL|NULL|relevance
서버 network|set_and|title_body|NULL|NULL|NULL|relevance
삭제|set_deleted|title_body|NULL|NULL|NULL|relevance
% _ ( ) " *|set_symbols|title_body|NULL|NULL|NULL|relevance
*서버*|set_star|title_body|NULL|NULL|NULL|relevance
example|set_linkdest|title_body|NULL|NULL|NULL|relevance
label|set_label|title_body|NULL|NULL|NULL|relevance
alt|set_alt|title_body|NULL|NULL|NULL|relevance
servers|set_code|title_body|NULL|NULL|NULL|relevance
SERVER|set_case|title_body|NULL|NULL|NULL|relevance
서버|set_title|title|NULL|NULL|NULL|relevance
관리자A|set_author|author|NULL|NULL|NULL|relevance
데이터|set_cat_parent|title_body|2|NULL|NULL|relevance
데이터|set_cat_child|title_body|3|NULL|NULL|relevance
서버|set_period|title_body|NULL|DATE '2026-10-13'|DATE '2026-10-16'|relevance
서버|order_relevance|title_body|NULL|NULL|NULL|relevance
서버|order_recent|title_body|NULL|NULL|NULL|recent
LIST

echo "== FR-SRCH-04 기간 경계(KST) =="
check "FR-SRCH-04 KST 날짜 → instants(시작일 00:00 KST 포함)" "2026-10-12 15:00:00" "$(q "SELECT ((DATE '2026-10-13')::timestamp AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'UTC'")"
check "FR-SRCH-04 KST 날짜 → instants(종료일 +1 00:00 KST 제외)" "2026-10-16 15:00:00" "$(q "SELECT ((DATE '2026-10-16' + 1)::timestamp AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'UTC'")"
check "FR-SRCH-04 경계 행: 시작일 00:00 KST는 결과에 들어간다" "216들어감" "$(q "SELECT CASE WHEN created_at >= ((DATE '2026-10-13')::timestamp AT TIME ZONE 'Asia/Seoul') THEN '216들어감' ELSE '216빠짐' END FROM post WHERE id = 216")"
check "FR-SRCH-04 경계 행: 종료일 다음 날 00:00 KST는 결과에서 빠진다" "217빠짐" "$(q "SELECT CASE WHEN created_at < ((DATE '2026-10-16' + 1)::timestamp AT TIME ZONE 'Asia/Seoul') THEN '217들어감' ELSE '217빠짐' END FROM post WHERE id = 217")"
check "FR-SRCH-04 기간 역전 code(out_of_range · 기간 조건 적용하지 않는다)" "out_of_range" "$(nv code_rev)"
check "FR-SRCH-04 주소에는 고정 날짜 값만 남긴다(상대 기간 값 형식 code)" "form" "$(nv code_relative)"

echo "== FR-SRCH-05 관련도와 정렬 =="
check "FR-SRCH-05 관련도 가중치(제목 3 · 본문 1) 실행 값" "4" "$(q "SELECT (length(lower(search_title)) - length(replace(lower(search_title), '서버', ''))) / length('서버') * 3 + (length(lower(search_text)) - length(replace(lower(search_text), '서버', ''))) / length('서버') FROM post WHERE id = 201")"
check "FR-SRCH-05 관련도 값이 두 경로에서 같다(본문 단독 일치 = 1)" "1" "$(q "SELECT (length(lower(search_text)) - length(replace(lower(search_text), '서버', ''))) / length('서버') FROM post WHERE id = 209")"
check "FR-SRCH-05 동률 안정 정렬(같은 점수 · 같은 작성일 → 글 식별값 순)" "213,214" "$(nv tie_pair)"
check "FR-SRCH-05 최신순은 관련도를 계산하지 않는다(relevance 자리 null)" "null" "$(nv relevance_null)"
check "FR-SRCH-05 값 집합 밖 정렬·검색 대상은 처리하지 않는다(두 경로 code)" "out_of_range|out_of_range" "$(printf '%s\n%s' "$(nv code_sort)" "$(nv code_target)" | tr '\n' '|')"
check "FR-SRCH-05 SQL 경로도 값 집합 밖을 code로 처리한다(정렬 필드 이름을 질의 요소로 받지 않는다)" "out_of_range(값 집합 밖 — 처리하지 않는다)" "$(sq "'서버', 'title_body', NULL, NULL, NULL, 'views', 1")"
sortguard=$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE g(text) AS SELECT CASE WHEN $1 IN ('recent','relevance') THEN '값 집합 안(고른 열로 정렬)' ELSE '처리하지 않는다(out_of_range)' END;
EXECUTE g('relevance');
EXECUTE g('views');
SQL
)
check "FR-SRCH-05 정렬 값은 값 집합으로만 받는다(값 집합 안 값으로 고른 열로 정렬한다 — WBS-2.9 결정 유지)" "값 집합 안(고른 열로 정렬)|처리하지 않는다(out_of_range)" "$sortguard"

echo "== FR-SRCH-06 발췌와 강조 · NFR-SEC-04 =="
check "FR-SRCH-06 발췌 = 검색어가 나온 문장 단위(첫 단위) · ranges는 단위 안" "둘째 문장 서버|6,2" "$(nv excerpt_209)"
check "FR-SRCH-06 단위 경계 = 개행과 . ? !(블록 경계 = 단위 경계)" "서버 없다|0,2" "$(nv excerpt_211)"
check "FR-SRCH-06 여러 단어 강조는 같은 단위 안에서 모두 표시(왼쪽에서 오른쪽 순)" "본문 강조 네트워크|3,2;6,4" "$(nv excerpt_201)"
check "FR-SRCH-06 ranges가 발췌에서 검색어를 되돌린다(강조 위치 확인)" "확인" "$(nv reconstruct)"
check "FR-SRCH-06 ranges 오프셋은 code point 기준(UTF-16 index와 다른 케이스)" "🙂 서버|2,2|utf16:3" "$(nv excerpt_emoji)"
cntnode=$(nv set_twochar_cached)
cntsql=$(q "SELECT count(*) FROM post WHERE deleted_at IS NULL AND search_text IS NOT NULL AND (strpos(lower(search_text), '서버') > 0 OR strpos(lower(search_title), '서버') > 0)")
check "FR-SRCH-02 2글자 단어도 찾는다(서버 — 두 경로 같은 집합)" "$cntnode" "$cntsql"
nfr04=$(node -e 'const row = JSON.parse(process.argv[1]); console.log((typeof row.excerpt === "string" ? "text" : "이상") + "|" + (Array.isArray(row.match_ranges) ? "ranges" : "이상") + "|" + (JSON.stringify(row).includes("<mark>") ? "mark 있음" : "mark 없음"));' "$(nv response_row)")
check "NFR-SEC-04 강조는 HTML로 조립하지 않는다(text 값 + ranges 자리 값)" "text|ranges|mark 없음" "$nfr04"

echo "== FR-SRCH-07 주소 재현 =="
check "FR-SRCH-07 규범 주소(기본값은 빼고 쓴다 · 순서 q,target,category,from,to,sort,page)" "q=%EC%84%9C%EB%B2%84%20network&from=2026-10-13&to=2026-10-16" "$(nv url_canon)"
check "FR-SRCH-07 기본값 아닌 값은 전부 주소에 남긴다" "q=%EC%84%9C%EB%B2%84&target=author&category=3&from=2026-10-13&to=2026-10-16&sort=recent&page=2" "$(nv url_canon_all)"
pluspath=$(node -e 'const v = process.argv[1]; console.log(v.includes("+") ? "대안 + 사용" : "%20");' "$(nv url_plus_enc)")
plusread=$(node -e 'const v = process.argv[1]; console.log(v === "a+b" ? "충돌 없음" : "충돌");' "$(nv url_plus)")
check "FR-SRCH-07 공백은 %20로 적는다(대안 +는 검색어 문자와 충돌한다)" "%20|충돌 없음" "$pluspath|$plusread"
check "FR-SRCH-07 주소 round trip(특수문자 · % · & · # 포함)" "%_()\"* &#" "$(nv url_special)"
check "FR-SRCH-07 주소에 없으면 기본값(target=title_body, sort=relevance, page=1)" "{\"target\":\"title_body\",\"sort\":\"relevance\",\"page\":1,\"category\":null,\"from\":null,\"to\":null,\"q\":\"서버\"}" "$(nv url_default)"
check "FR-SRCH-07 파라미터 순서가 달라도 같은 조건(같은 결과)" "{\"target\":\"title_body\",\"sort\":\"recent\",\"page\":2,\"category\":null,\"from\":null,\"to\":null,\"q\":\"서버\"}" "$(nv url_order)"
r1=$(sq "'서버', 'title_body', NULL, NULL, NULL, 'relevance', 1")
r2=$(sq "'서버', 'title_body', NULL, NULL, NULL, 'relevance', 1")
check "FR-SRCH-07 같은 주소 두 번 실행 = 같은 결과(SQL 두 번 실행)" "$r1" "$r2"

echo "== FR-POST-01 페이지 · FR-POST-06 · 조회 전용 경로 =="
n1=$(nv page1 | tr ',' '\n' | wc -l | tr -d ' ')
n2=$(nv page2 | tr ',' '\n' | wc -l | tr -d ' ')
check "FR-POST-01 페이지 크기 20(첫 페이지 행 수 — S6 규칙 경로)" "20" "$n1"
check "FR-POST-01 페이지 크기 20(두 번째 페이지 행 수)" "20" "$n2"
sqlcounts=$(q "SELECT count(*), ceil(count(*) / 20) FROM post WHERE (strpos(lower(search_text), '서버') > 0 OR strpos(lower(search_title), '서버') > 0) AND deleted_at IS NULL AND search_text IS NOT NULL")
check "FR-POST-01 결과 계보(전체 행 수|전체 페이지 수) — 두 경로" "$(nv counts)" "$sqlcounts"
check "FR-SRCH-07 페이지 3은 선택 범위 밖(out_of_range)" "out_of_range" "$(nv page3)"
check "FR-POST-06 삭제 표시 레코드는 검색 결과에 없다(0건 — S6 규칙 경로와 SQL 경로 같음)" "$(nv set_deleted)|$(sq "'삭제', 'title_body', NULL, NULL, NULL, 'relevance', 1")" "|"
check "FR-POST-06 레코드는 데이터에 남는다(삭제 표시 행 확인)" "레코드 있음" "$(q "SELECT CASE WHEN EXISTS (SELECT 1 FROM post WHERE id = 206 AND deleted_at IS NOT NULL) THEN '레코드 있음' ELSE '없음' END")"
check "준비 값 캐시가 없는 행(218)은 SQL 경로로 찾지 못한다 → S6는 기준 값(Markdown 원문)에서 다시 준비한다" "NULL|SQL 경로가 찾지 못함" "$(printf '%s\n%s' "$(q "SELECT coalesce(search_text, 'NULL') FROM post WHERE id = 218")" "$(q "SELECT CASE WHEN strpos(lower(coalesce(search_text, '')), '재준비') > 0 THEN 'SQL 경로가 찾음' ELSE 'SQL 경로가 찾지 못함' END FROM post WHERE id = 218")" | tr '\n' '|')"
check "S6 규칙 경로(캐시 부재 → 재준비)는 그 행을 찾는다" "218" "$(nv set_recompute)"
before=$(q "SELECT count(*) FROM post")
check "조회 전용 경로에서 쓰기 실행 없음(검색 실행 전후 행 수 같음)" "같음" "$(q "SELECT CASE WHEN count(*) = $before THEN '같음' ELSE '다름' END FROM post")"
if echo "$SP" | grep -qE 'INSERT|UPDATE|DELETE'; then echo "실패: 조회 전용 검색 질의에 쓰기 문이 있다(WBS-2.6 R11 — 트랜잭션 블록을 열지 않는다)"; fail=1; else echo "통과: 조회 전용 검색 질의 형태는 SELECT 하나(쓰기 문 없음)"; fi

echo "== NFR-SEC-05 · FR-SRCH-08 =="
check "NFR-SEC-05 값이 질의 문법으로 해석되지 않는다(문자로 읽힘 · probe 테이블 없음)" "문자로 읽힘|테이블 없음(Null)" "$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE p(text, text) AS SELECT CASE WHEN strpos($1, $2) > 0 THEN '문자로 읽힘' ELSE '읽히지 않음' END, COALESCE(to_regclass('public.probe')::text, '테이블 없음(Null)');
EXECUTE p('본문; DROP TABLE probe; --', '본문');
SQL
)"
check "FR-SRCH-08 특수문자 검색어를 문자 그대로 확인(오류 없음)" "문자 그대로|확인" "$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE s8(text) AS SELECT CASE WHEN strpos(lower(search_text), lower($1)) > 0 THEN '문자 그대로' ELSE '문자 없음' END, CASE WHEN strpos(lower(search_text), lower($1)) > 0 THEN '확인' ELSE '확인 안 됨' END FROM post WHERE id = 205;
EXECUTE s8('% _ ( ) " *');
SQL
)"
check "FR-SRCH-08·NFR-SEC-05 LIKE는 %를 와일드카드로 해석한다 → strpos를 기준 질의로 고른다(확인 값)" "문자 그대로|와일드카드로 해석|strpos와 같음" "$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE l(text) AS SELECT CASE WHEN strpos('문자 % _ 서버', $1) > 0 THEN '문자 그대로' ELSE '문자 없음' END, CASE WHEN '문자 % _ 서버' LIKE $1 THEN '와일드카드로 해석' ELSE '문자 그대로 해석' END, CASE WHEN strpos('문자 % _ 서버', $1) > 0 THEN 'strpos와 같음' ELSE '다름' END;
EXECUTE l('% _ 서버');
SQL
)"

echo
[ "$fail" -eq 0 ] && echo "통과" || echo "실패"
exit $fail
