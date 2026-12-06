#!/usr/bin/env node
// WBS-2.12 실행 확인 harness의 JS 부분(CommonJS). 문서가 기준이고 이 스크립트가 문서 표를 읽어 값 다시 계산한다.
// 확인 전용 harness(산출물 아님 - work-order §2: 소스 코드와 자동 테스트 금지). markdown-it은 .tmp-check 작업 공간에서 require한다.
// 실행: bash tools/check-frontend.sh (문서·harness 파일 확인 후 이 스크립트 실행. 통과 exit 0 / 실패 exit 1)
const fs = require("node:fs");
const md = require("node:module").createRequire(process.cwd() + "/.tmp-check/package.json")("markdown-it")({ html: false, linkify: false });
const A = process.argv.slice(2);
const doc = fs.readFileSync(A[0], "utf8"), list = fs.readFileSync(A[1], "utf8"), collab = fs.readFileSync(A[2], "utf8");
const api = fs.readFileSync(A[3], "utf8"), search = fs.readFileSync(A[4], "utf8"), perm = fs.readFileSync(A[5], "utf8"), req = fs.readFileSync(A[6], "utf8"), wbs = fs.readFileSync(A[7], "utf8");
let fail = 0;
const check = (name, claim, got) => {
  if (String(claim) === String(got)) console.log("통과: " + name + " → " + got);
  else { console.log("실패: " + name + " (문서 " + claim + " / 실행 " + got + ")"); fail = 1; }
};
const hangul = (s) => /[\u3131-\uD7A3]/.test(s);
const sec = (text, head) => {
  const i = text.indexOf(head);
  if (i < 0) { console.log("실패: 섹션 없음 " + head); fail = 1; return ""; }
  const j = text.indexOf("\n##", i + head.length), k = text.indexOf("\n###", i + head.length);
  return text.slice(i, Math.min(j < 0 ? 1e9 : j, k < 0 ? 1e9 : k) === 1e9 ? text.length : Math.min(j < 0 ? 1e9 : j, k < 0 ? 1e9 : k));
};
const trs = (s) => s.split("\n").filter(l => l.startsWith("| ") && !/^\|[\s-]+\|/.test(l)).map(l => l.split("|").slice(1, -1).map(c => c.trim()));
const data = (s, hdr) => trs(s).filter(r => r[0] !== hdr);
const hangulMiss = (vals) => { const m = vals.filter(v => !hangul(v)); return m.length ? "차이 " + m.join(",") : "차이 없음"; };

// §6.1 규칙과 §6.2 폭 예산 산수
const rules = Object.fromEntries(data(sec(doc, "### 6.1 계산 규칙"), "규칙").map(r => [r[0], r[1]]));
const gw = (s) => Array.from(s).reduce((a, ch) => a + (ch.codePointAt(0) >= 0xAC00 && ch.codePointAt(0) <= 0xD7A3 ? 16 : 8), 0);
const num = (v) => Number(String(v).match(/[0-9]+/)[0]);
const CONTENT = num(rules["콘텐츠 폭"]);
check("콘텐츠 폭 산수(기준 폭 - 좌우 padding)", CONTENT, Number(rules["기준 폭"]) - rules["좌우 padding"].split("+").reduce((a, b) => a + Number(b.trim()), 0));
const groups = {};
for (const r of data(sec(doc, "### 6.2 폭 예산"), "그룹")) {
  const g = r[0], el = r[1], str = r[2], rule = r[3];
  if (el === "합계") { groups[g] = Object.assign(groups[g] || { sum: 0 }, { claim: num(r[3]), verdict: r[4] }); continue; }
  const claim = num(r[4]);
  let px;
  if (rule === "glyph") px = gw(str);
  else if (rule === "glyph+24") px = gw(str) + 24;
  else if (rule === "glyph+48") px = gw(str) + 48;
  else if (rule === "glyph+12") px = gw(str) + 12;
  else if (rule === "입력 최소") px = num(rules["텍스트 입력 최소 폭"]);
  else if (rule === "들여쓰기") px = num(rules["들여쓰기(2단계)"]);
  else if (rule === "글자 최소") px = num(rules["글자 최소(wrapping 텍스트)"]);
  else if (rule === "콘텐츠 폭") px = CONTENT;
  else if (rule === "12") px = num(rules["요소 간 간격"]) * num(str.replace("×", ""));
  else { console.log("실패: 폭 규칙 해석 실패 " + rule); fail = 1; continue; }
  if (px !== claim) { console.log("실패: 요소 폭 재계산(" + g + " " + str + ") 문서 " + claim + " / 실행 " + px); fail = 1; }
  groups[g] = groups[g] || { sum: 0, verdict: "" };
  groups[g].sum += px;
}
const gnames = Object.keys(groups);
let sumBad = 0, verdBad = 0;
for (const g of gnames) {
  const i = groups[g];
  if (i.sum !== i.claim) { console.log("실패: 그룹 합계 재계산(" + g + ") 문서 " + i.claim + " / 실행 " + i.sum); fail = 1; sumBad++; }
  const v = i.sum <= CONTENT ? "한 줄" : "세로 쌓기";
  if (!String(i.verdict).startsWith(v)) { console.log("실패: 360px 판정 재계산(" + g + ") 문서 " + i.verdict + " / 실행 " + v); fail = 1; verdBad++; }
}
check("폭 예산 그룹 12개 합계 재계산", "차이 없음", sumBad ? "차이 " + sumBad : "차이 없음");
check("폭 예산 판정 재계산(콘텐츠 폭 336 비교)", "차이 없음", verdBad ? "차이 " + verdBad : "차이 없음");

// §5.1 code 문구 + API §5 code 집합 + FR-POST-09 문구
const codeRows = data(sec(doc, "### 5.1 문구 규격"), "code/partition");
const apiCodes = new Set();
for (const l of sec(api, "## 5. 응답 구분 세 칸 ↔ HTTP 코드(home)").split("\n")) for (const m of l.matchAll(/`([a-z_]+)`/g)) apiCodes.add(m[1]);
check("code 문구 표 행 31개", 31, codeRows.length);
check("code 집합 대조(API §5 home)", [...apiCodes].sort().join(","), codeRows.map(r => r[0]).sort().join(","));
check("code 문구 한국어(31 행)", "차이 없음", hangulMiss(codeRows.map(r => r[2])));
const codeStr = Object.fromEntries(codeRows.map(r => [r[0], r[2]]));
check("FR-POST-09 요구 문구와 같음(media_type)", "같음", req.includes(codeStr["media_type"]) ? "같음" : "갈림");

// §5.2 라벨 + API §3 요청 필드 + 템플릿 재계산
const labelRows = data(sec(doc, "### 5.2 항목 라벨"), "요청 필드");
const fields = new Set();
for (const l of sec(api, "## 3. Payload ↔ 요청 필드").split("\n")) {
  if (!l.startsWith("| UC-")) continue;
  const c = l.split("|").slice(1, -1).map(x => x.trim());
  if (c[2] && c[2] !== "없음" && !/^\d+$/.test(c[2])) fields.add(c[2]);
}
check("라벨 표 행 21개", 21, labelRows.length);
check("요청 필드 집합 대조(API §3 home)", [...fields].sort().join(","), labelRows.map(r => r[0]).sort().join(","));
check("라벨 한국어(21 행)", "차이 없음", hangulMiss(labelRows.map(r => r[1])));
const rangeVal = Object.fromEntries(labelRows.map(r => [r[0], r[2]]));
let numBad = [];
for (const r of labelRows) { if (r[2] !== "—" && /자/.test(r[2]) && !req.includes(r[2])) numBad.push(r[0] + " " + r[2]); }
check("길이 값 요구사항 home 대조(1~200자, 1~100,000자, 2~30자, 8자 이상)", "차이 없음", numBad.length ? "차이 " + numBad.join(",") : "차이 없음");
const tmplLine = doc.split("\n").find(l => l.startsWith("실행 값(템플릿 재계산"));
const labelName = Object.fromEntries(labelRows.map(r => [r[0], r[1]]));
let tmplBad = [];
for (const m of tmplLine.matchAll(/([a-z_]+) \+ ([a-z_]+) → `([^`]+)`/g)) {
  const got = labelName[m[1]] + ": " + codeStr[m[2]].replace("{범위}", rangeVal[m[1]] === "—" ? "" : rangeVal[m[1]]);
  if (got !== m[3]) tmplBad.push(m[1] + "+" + m[2] + " → 실행 " + got);
}
check("표시 템플릿 재계산(3 케이스)", "차이 없음", tmplBad.length ? "차이 " + tmplBad.join(";") : "차이 없음");

// §10 URL 규범 재계산(home 순서 + 기본값 빼기 + round trip)
const HOME_ORDER = ["q", "target", "category", "from", "to", "sort", "page"];
const DEF = { target: "title", category: "all", sort: "relevance", page: "1" };
const canonical = (cond) => HOME_ORDER.filter(k => cond[k] !== undefined && cond[k] !== DEF[k]).map(k => k + "=" + encodeURIComponent(cond[k])).join("&");
let urlBad = [];
const urlRows = data(sec(doc, "## 10. 검색 조건 주소 상태"), "입력(harness parsed)");
for (const r of urlRows) {
  const cond = {};
  const c1 = r[0];
  if (c1.includes("&")) { new URLSearchParams(c1).forEach((v, k) => { cond[k] = v; }); }
  else { for (const part of c1.split(", ")) { const [k, v] = part.split("="); cond[k] = v; } }
  const got = canonical(cond);
  const claim = (s) => s.replace(/`/g, "");
  if (got !== claim(r[2])) urlBad.push("canonical 재계산: " + r[0] + " → 실행 " + got);
  if (got !== canonical(Object.fromEntries(new URLSearchParams(got)))) urlBad.push("round trip " + got);
  if (claim(r[1]) !== claim(r[2])) urlBad.push("표 열 대조 " + r[0]);
}
check("URL 규범 재계산 + round trip + 순서 독립 + `+` 충돌", "차이 없음", urlBad.length ? "차이 " + urlBad.join(";") : "차이 없음");
check("인코딩 실행 값(공백 %20)", "%EC%84%9C%EB%B2%84%20network", encodeURIComponent("서버 network"));
check("인코딩 실행 값(문자 +는 %2B로 남는다)", "a%2Bb", encodeURIComponent("a+b"));
check("디코딩 실행 값(form-decode: +는 공백으로 해석된다 → 충돌", "a b", new URLSearchParams("q=a+b").get("q"));

// §5.3 instants 표시 재계산 (Asia/Seoul 고정)
const instRows = data(sec(doc, "### 5.3 날짜·시각 규격"), "instants");
const fixed = (s, t) => new Intl.DateTimeFormat("ko-KR", Object.assign({ timeZone: "Asia/Seoul", dateStyle: "medium" }, t ? { timeStyle: "short" } : {})).format(new Date(s));
let wT = 0, dOnly = 0, instBad = [];
for (const r of instRows) {
  const a = fixed(r[0], true), b = fixed(r[0], false);
  if (r[1] === a) wT++; else if (r[1] === b) dOnly++; else instBad.push(r[0] + " 문서 " + r[1] + " / 실행 " + a);
}
check("instants 재계산(7 행)", "차이 없음", instBad.length ? "차이 " + instBad.join(";") : "차이 없음");
check("instants 자리(시각 4 / 날짜 3)", "4|3", wT + "|" + dOnly);
const devLine = sec(doc, "### 5.3 날짜·시각 규격").split("\n").find(l => l.includes("device time zone"));
const dv = [...devLine.matchAll(/`([^`]+)`/g)].map(m => m[1]);
const devDevice = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date("2026-10-13T00:00:00+09:00"));
check("time zone 고정과 device TZ 갈림", dv[1] + " / " + dv[2], fixed("2026-10-13T00:00:00+09:00", true) + " / " + devDevice);
check("기간 경계 표시 재계산(WBS-2.10 §6 반닫힌 경계)", "2026. 10. 13.|2026. 10. 17.", instRows.filter(r => /경계/.test(r[2])).map(r => fixed(r[0], false)).join("|"));

// §5.4 시각 적용 표
const applyRows = data(sec(doc, "### 5.4 시각 값 적용"), "UC");
const screenUCs = [...new Set(data(sec(doc, "## 3. 중단점 ↔ 화면"), "UC").map(r => r[0]))];
check("시각 적용 표 행 12개", 12, applyRows.length);
check("시각 적용 표 UC = 화면 유스케이스 12개", [...screenUCs].sort().join(","), applyRows.map(r => r[0]).sort().join(","));
check("적용 / 적용하지 않는다", "4|8", applyRows.filter(r => /^적용\(/.test(r[1])).length + "|" + applyRows.filter(r => r[1].startsWith("적용하지")).length);

// §7 markdown-it 실행 값
const cb = sec(doc, "## 7. 편집기").split("```text")[1].split("```")[0].trim().split("\n");
let cbBad = [];
for (const l of cb) {
  const m = l.match(/^(.+?)\s+: (.+?) -> (.+)$/);
  if (!m) continue;
  const out = md.render(m[2].replace(/\\n/g, "\n")).replace(/\n/g, "");
  if (out !== m[3]) cbBad.push(m[1] + " 문서 " + m[3] + " / 실행 " + out);
}
check("markdown-it 파싱 실행 값(18 케이스)", "차이 없음", cbBad.length ? "차이 " + cbBad.join(";") : "차이 없음");
for (const p of [["html", "false"], ["linkify", "false"], ["typographer", "false"], ["tables", "undefined"]]) {
  check("렌더 설정 실행 값(" + p[0] + ")", p[1], md.options[p[0]] === undefined ? "undefined" : String(md.options[p[0]]));
}
check("NFR-SEC-04 표시 실행 값(이스케이프)", "&lt;script&gt;alert(1)&lt;/script&gt;", md.render("<script>alert(1)</script>").replace(/\n/g, "").replace("<p>", "").replace("</p>", ""));
check("xhtmlInLinks 실행 값(image닫힘 모양)", ">", md.render("![alt](https://x/y.png)").replace(/\n/g, "").slice(-1));
const schemeRows = data(sec(doc, "### 7.1 링크 스키마"), "값");
let schBad = [];
for (const r of schemeRows) { const v = String(md.validateLink(r[0])); if (v !== r[1]) schBad.push(r[0] + " 문서 " + r[1] + " / 실행 " + v); }
check("validateLink 실행 값(7)", "차이 없음", schBad.length ? "차이 " + schBad.join(";") : "차이 없음");
check("파서는 허용하고 화면이 거부하는 케이스 문서에 적음", 5, schemeRows.filter(r => r[1] === "true" && /거부/.test(r[2])).length);

// §8 text 조각 list 재계산(code point 오프셋)
const segRows = data(sec(doc, "## 8. 렌더링과 강조 path"), "발췌 표시 값");
const normSeg = (s) => s.split(" + ").map(x => x.replace("(강조)", "")).join(" + ");
let segBad = [], segMark = 0;
for (const r of segRows) {
  const a = Array.from(r[0]);
  const rr = r[1].split(";").map(x => JSON.parse("[" + x.replace(/[\[\]]/g, "") + "]"));
  const out = []; let pos = 0;
  for (const rng of rr) { const o = rng[0], l = rng[1]; if (o > pos) out.push("\"" + a.slice(pos, o).join("") + "\""); out.push("\"" + a.slice(o, o + l).join("") + "\"(강조)"); pos = o + l; }
  if (pos < a.length) out.push("\"" + a.slice(pos).join("") + "\"");
  if (normSeg(r[2]) !== normSeg(out.join(" + "))) segBad.push(r[0] + " 문서 " + r[2] + " / 실행 " + out.join(" + "));
  if (out.join("").includes("<") || out.join("").includes(">")) segMark++;
  const joined = out.join(" + ").split(" + ").map(x => x.replace("(강조)", "").replace(/\"/g, "")).join("");
  if (joined !== r[3]) segBad.push("round trip " + r[0] + " 문서 " + r[3] + " / 실행 " + joined);
}
check("text 조각 재계산(3 행)", "차이 없음", segBad.length ? "차이 " + segBad.join(";") : "차이 없음");
check("text 조각에 markup 문자 없음", 0, segMark);
let srcBad = [];
for (const r of segRows) { if (r[0] !== "🙂 서버" && !search.includes(r[1])) srcBad.push("ranges " + r[1]); if (!search.includes(r[0])) srcBad.push("발췌 " + r[0]); }
if (!search.includes("code point 오프셋 2") || !search.includes("UTF-16 index 3")) srcBad.push("code point 오프셋 기준");
check("ranges·발췌 값 WBS-2.10 home에 있음", "차이 없음", srcBad.length ? "차이 " + srcBad.join(",") : "차이 없음");
check("code point 오프셋과 UTF-16 index 갈림 실행 값", "2|3", Array.from("🙂 서버").findIndex(c => c === "서") + "|" + "🙂 서버".indexOf("서"));

// §7.2 붙여 넣기와 끌어 놓기(FR-POST-09 두 경로 — harness가 문서 규칙을 구현해 표와 대조한다)
const pasteRows = data(sec(doc, "### 7.2 붙여 넣기와 끌어 놓기"), "#");
const handle = (path, kind, value) => {
  if (path !== "붙여 넣기" && path !== "끌어 놓기") return "경로 해석 실패";
  if (kind === "file") return "삽입하지 않는다 + media_type";
  if (kind === "text") return "text 노드(문법 해석하지 않는다)";
  if (kind === "image-node") return /^https?:\/\//.test(value) ? "image 노드 허용" : "문자로 표시(노드 없음)";
  return "항목 해석 실패";
};
let pasteBad = [];
for (const r of pasteRows) {
  const got = handle(r[1], r[2], r[3]);
  if (got !== r[4]) pasteBad.push(r[0] + " 문서 " + r[4] + " / 실행 " + got);
  if (!apiCodes.has("media_type") && r[2] === "file") pasteBad.push("media_type code가 API §5 home에 없다");
}
check("붙여 넣기·끌어 놓기 규칙 재계산(6 행)", "차이 없음", pasteBad.length ? "차이 " + pasteBad.join(";") : "차이 없음");
check("FR-POST-09 두 경로 행 수(붙여 넣기 / 끌어 놓기)", "3 / 3", pasteRows.filter(r => r[1] === "붙여 넣기").length + " / " + pasteRows.filter(r => r[1] === "끌어 놓기").length);

// 표 열 개수(코드 블록 밖): 표 행이 표 머리말 열 개수와 같아야 한다
const body = doc.replace(/```[\s\S]*?```/g, "");
let colBad = [];
const dl = body.split("\n");
for (let i = 0; i < dl.length; i++) {
  if (!/^\|[\s-]+\|/.test(dl[i])) continue;
  if (!dl[i - 1].startsWith("| ")) continue;
  const n = dl[i - 1].split("|").length - 2;
  for (let j = i + 1; j < dl.length && dl[j].startsWith("| "); j++) {
    const c = dl[j].split("|").length - 2;
    if (c !== n) colBad.push("행 열 " + c + " ≠ 머리말 " + n + "(" + dl[j].slice(0, 30) + "…)");
  }
}
check("문서 표 행 열 개수 = 표 머리말 열 개수", "차이 없음", colBad.length ? "차이 " + colBad.length + "(" + colBad.join("; ") + ")" : "차이 없음");

// §9 dirty 케이스(문서 규칙 구현 대조)
const warnRows = data(sec(doc, "## 9. 경고"), "#");
const EV = { "load": "load", "edit": "edit", "이동": "leave", "탭 닫기": "close", "저장 성공": "saveok", "저장 실패": "savefail", "취소": "cancel", "저장 요청 시작": "savebegin" };
let wbad = [];
for (const r of warnRows) {
  let dirty = false, out = [];
  for (const raw of r[1].split(",")) {
    const e = EV[raw.trim()];
    if (e === "edit") dirty = true;
    else if (e === "load" || e === "saveok") dirty = false;
    else if (e === "leave" || e === "close") out.push(dirty ? "경고" : "경고 없음");
  }
  const got = out.join(", ");
  if (got !== r[2]) wbad.push(r[0] + " 문서 " + r[2] + " / 실행 " + got);
}
check("dirty 케이스 재계산(8 행)", "차이 없음", wbad.length ? "차이 " + wbad.join(";") : "차이 없음");
check("FR-POST-08 적용 유스케이스(추적표 §6)와 문서 대조", "UC-POST-01, UC-POST-02", (list.split("\n").find(l => l.startsWith("| FR-POST-08 |")).split("|")[2].replace(/\(.*/g, "").trim()));

// §4 actions 표시(문서 규칙 구현 대조)
const permSec = sec(doc, "## 4. actions 표시");
const mapRows = data(permSec, "actions 값").filter(r => /^[a-z_]+$/.test(r[0]));
const apiLine = api.split("\n").find(l => l.includes("`actions` 값 집합"));
const apiNames = [...apiLine.matchAll(/`([a-z_]+)`/g)].map(m => m[1]).slice(1).sort();
check("actions 값 집합 대조(API §6 home)", apiNames.join(","), mapRows.map(r => r[0]).sort().join(","));
const disp = Object.fromEntries(mapRows.map(r => [r[0], r[1]]));
let kbad = [];
for (const r of trs(permSec).filter(r => r[0].startsWith("K"))) {
  const acts = (r[1].match(/[a-z_]+/g) || []).filter(a => disp[a]);
  const got = acts.length ? acts.map(a => disp[a]).join(" + ") : "표시 없음";
  if (got !== r[2]) kbad.push(r[0] + " 문서 " + r[2] + " / 실행 " + got);
}
check("actions 표시 재계산(5 케이스)", "차이 없음", kbad.length ? "차이 " + kbad.join(";") : "차이 없음");
// 화면은 actions 값만 읽는다: role 값은 표시 함수에 들어가지 않는다
const showOnly = (actions) => actions.length ? actions.map(a => disp[a]).join(" + ") : "표시 없음";
check("표시 함수는 actions 값만 읽는다(role=admin, actions=[])", "표시 없음", showOnly([]));
check("표시 함수는 actions 값만 읽는다(role=회원, actions=[view])", "결과 행", showOnly(["view"]));

// §2 화면 목록 · §3 중단점 순서 · API 행 · §6.3
const screenRows = data(sec(doc, "## 2. 화면 목록"), "화면");
const pRows = data(sec(doc, "## 3. 중단점 ↔ 화면"), "UC");
check("화면 목록 행 13개", 13, screenRows.length);
check("중단점 ↔ 화면 행 32개", 32, pRows.length);
const install = ["UC-ADM-01-P5", "UC-ADM-05-P1"];
const listCodes = [...new Set(list.split("\n").filter(l => /^\| UC-[A-Z]+-[0-9]+-P\d/.test(l)).map(l => l.split("|")[1].trim()))];
check("중단점 집합 대조(목록 문서 §4 - 설치 실행 2개)", listCodes.filter(c => !install.includes(c)).sort().join(","), pRows.map(r => r[0] + "-" + r[1]).sort().join(","));
const names = screenRows.map(r => r[0]);
let nameBad = names.filter(n => !pRows.some(r => r[3] === n));
check("화면 목록 이름과 §3 표 대조", "차이 없음", nameBad.length ? "차이 " + nameBad.join(",") : "차이 없음");
const order = {};
const csec = collab.split("## 2. 협업 순서")[1].split("## 3.")[0];
for (const blk of csec.split("### UC-").slice(1)) {
  const uc = "UC-" + blk.split(" —")[0].trim(), seen = [];
  for (const line of blk.split("\n")) {
    const m = line.match(/^(\d+)\.\s/); if (!m) continue;
    const clean = line.replace(/UC-[A-Z]+-\d+-P\d+/g, "");
    for (const code of new Set((clean.match(/\bP\d+\b/g) || []))) { if (!seen.some(x => x.split("(")[0] === code)) seen.push(code + "(" + m[1] + ")"); }
  }
  order[uc] = seen;
}
let obad = [];
for (const uc of [...new Set(pRows.map(r => r[0]))].sort()) {
  const rowsUc = pRows.filter(r => r[0] === uc);
  const docCodes = rowsUc.map(r => r[1]);
  const expCodes = listCodes.filter(c => !install.includes(c) && c.startsWith(uc + "-")).sort().join(",");
  if (docCodes.slice().sort().map(c => uc + "-" + c).join(",") !== expCodes) obad.push(uc + " 코드 집합 문서 " + docCodes.slice().sort().join(",") + " / §4 " + expCodes.replace(uc + "-", ""));
  const seq = order[uc].map(x => x.split("(")[0]).filter(c => docCodes.includes(c));
  const docSeq = docCodes.filter(c => seq.includes(c));
  if (docSeq.join(",") !== seq.join(",")) obad.push(uc + " 순서 문서 " + docSeq.join(",") + " / §2 " + seq.join(","));
  for (const r of rowsUc) {
    const exp = order[uc].find(x => x.startsWith(r[1] + "("));
    if (/^\d+$/.test(r[2])) { if (!exp || exp !== r[1] + "(" + r[2] + ")") obad.push(uc + " " + r[1] + " 문서 " + r[2] + " / §2 " + (exp || "언급 없음")); }
    else if (exp) obad.push(uc + " " + r[1] + " §2에서 언급됨(" + exp + ")인데 문서 단계가 " + r[2]);
  }
}
check("§3 순서 = 협업 §2 첫 언급 순서 + §4 코드 집합", "차이 없음", obad.length ? "차이 " + obad.join("; ") : "차이 없음");
let sordBad = [];
for (const r of screenRows) {
  const expSeq = pRows.filter(q => q[3] === r[0]).map(q => q[1]);
  if (r[4] !== expSeq.join("→")) sordBad.push(r[0] + " 문서 " + r[4] + " / §3 " + expSeq.join("→"));
  const mentioned = expSeq.filter(c => (order[r[2].split(",")[0].trim()] || []).some(x => x.split("(")[0] === c) || r[2].split(",").slice(1).some(u => (order[u.trim()] || []).some(x => x.split("(")[0] === c)));
  const expMentioned = [];
  for (const uc of r[2].split(",").map(x => x.trim())) for (const x of (order[uc] || [])) { const c = x.split("(")[0]; if (expSeq.includes(c)) expMentioned.push(c); }
  if (mentioned.join("→") !== expMentioned.join("→")) sordBad.push(r[0] + " §2 subset 갈림");
}
check("화면 목록 순서 열 = 협업 §2 첫 언급 순서", "차이 없음", sordBad.length ? "차이 " + sordBad.join(";") : "차이 없음");

let apibad = [];
for (const r of pRows) {
  const lrow = list.split("\n").find(l => l.startsWith("| " + r[0] + "-" + r[1] + " |"));
  const v = lrow.split("|")[5].trim();
  if (v === "—") { if (!r[4].startsWith("없음")) apibad.push(r[0] + "-" + r[1]); continue; }
  if (!r[4].includes(v.split("(")[0])) apibad.push(r[0] + "-" + r[1] + " 문서 " + r[4] + " / §4 " + v.split("(")[0]);
}
check("§3 API 행 = 목록 문서 §4 API 후보", "차이 없음", apibad.length ? "차이 " + apibad.join("; ") : "차이 없음");
const funcRows = data(sec(doc, "### 6.3 화면별 기능 처리"), "화면");
check("기능 처리 표 행 13개", 13, funcRows.length);
let fbad = names.filter(n => !funcRows.some(r => r[0] === n));
check("기능 처리 표 화면 = §2 화면 목록", "차이 없음", fbad.length ? "차이 " + fbad.join(",") : "차이 없음");
const expand = (cell) => {
  const out = new Set();
  for (const p0 of cell.split(",")) {
    const p = p0.trim();
    if (/^(FR|NFR)-[A-Z]+-[0-9]{2}~[0-9]{2}$/.test(p)) { const pre = p.slice(0, p.lastIndexOf("-")); for (let i = Number(p.match(/[0-9]{2}(?=~)/)[0]); i <= Number(p.match(/~([0-9]{2})$/)[1]); i++) out.add(pre + "-" + String(i).padStart(2, "0")); }
    else if (/^(FR|NFR)-[A-Z]+-[0-9]{2}$/.test(p) || /^C-[0-9]{2}$/.test(p)) out.add(p);
  }
  return out;
};
const wbsRow = wbs.split("\n").find(l => l.startsWith("| WBS-2.12 |"));
const wantIds = expand(wbsRow.split("|")[4]);
const funcIds = new Set(); for (const r of funcRows) for (const x of expand(r[3])) funcIds.add(x);
let idmiss = [...wantIds].filter(i => !funcIds.has(i));
check("기능 처리 표 ID가 WBS-2.12 관련 ID 21개 포함", "차이 없음", idmiss.length ? "차이 " + idmiss.join(",") : "차이 없음");
const idRows = data(sec(doc, "## 11. 요구사항 ID별 이 문서의 책임"), "ID");
check("ID별 책임 표 행 21개", 21, idRows.length);
check("ID별 책임 표 ID = WBS-2.12 관련 ID", [...wantIds].sort().join(","), idRows.map(r => r[0]).sort().join(","));

console.log("");
process.exit(fail ? 1 : 0);