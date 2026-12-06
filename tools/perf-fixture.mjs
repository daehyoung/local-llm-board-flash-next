// WBS-2.11 픽스처 생성기(확인 전용). S6 준비 규칙 부분집합으로 준비 값을 만든다(기준 규칙은 WBS-2.10 §5 — 확인 harness의 부분집합 generator다).
// SQL을 stdout으로 낸다. 결정순서(seed 고정)로 같은 픽스처를 다시 만든다.
const seed = 20261024;
let s = seed;
const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

// S6 준비 규칙 부분집합(generator 전용): 기호 제외, 링크 라벨만, 이미지 노드 제외, 코드 내용 포함, 블록 경계 = 빈 줄, NFC
function contentText(src) {
  const out = [];
  for (const b of src.split("\n\n")) {
    const lines = b.split("\n").filter((l) => l !== "");
    if (lines.length === 0) continue;
    if (/^```/.test(lines[0])) {
      const end = lines.length > 1 && /^```/.test(lines[lines.length - 1]) ? lines.length - 1 : lines.length;
      out.push(lines.slice(1, end).join("\n").trim()); continue;
    }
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

const SENT = [
  "서버 응답이 느린 구간을 확인했다", "데이터베이스 연결 풀을 정리한다", "네트워크 경로를 다시 그린다",
  "테스트 데이터를 백업에서 복원했다", "로그 기록에서 원인을 찾았다", "인지된 문제를 해결한다",
  "캐시 무효화 기준을 정리한다", "배포 순서를 다시 확인한다", "권한 판정을 두 층으로 나누었다",
  "발췌 단위 경계를 문장으로 둔다", "검색어에 특수문자를 넣어도 확인한다", "목록 페이지 크기는 20이다",
  "카테고리 순서 교환을 확인한다", "글 레코드 보존과 삭제 표시가 같다", "작성일과 수정일을 함께 표시한다",
  "작가 표시 이름은 대소문자를 무시한다", "기간 필터는 한국 시간 날짜로 둔다", "동률 정렬은 식별값 순으로 안정 둔다",
  "이미지 업로드는 지원하지 않는다", "외부 링크는 본문 값으로 남는다"
];
const SYM = ["**", "# ", "- ", "> ", "`", "[label](https://example.com)", "![alt](https://x/y.png)", "|", "[](", "*별표"];
const TERMS = ["서버", "데이터", "네트워크", "검색", "목록", "권한", "카테고리", "확인", "문제", "기준"];

const esc = (t) => "'" + String(t).replace(/\\/g, "\\\\").replace(/'/g, "''") + "'";
const sqlval = (v) => (v === null ? "null" : esc(v));

const CATS = [ // (id 순서대로 insert) FR-CAT-07의 5개 + 분포용 5개
  { n: "공지사항", p: null, o: 1, r: "admin" },
  { n: "자유게시판", p: null, o: 2, r: "member" },
  { n: "질문답변", p: null, o: 3, r: "member" },
  { n: "프론트엔드", p: 3, o: 1, r: "member" },
  { n: "백엔드", p: 3, o: 2, r: "member" },
  { n: "리뷰", p: null, o: 4, r: "member" },
  { n: "보드게임", p: 6, o: 1, r: "member" },
  { n: "책", p: 6, o: 3, r: "member" },
  { n: "공지사항 하위", p: null, o: 5, r: "member" },
  { n: "시험 카테고리", p: null, o: 6, r: "admin" },
];
const MEM = []; for (let i = 1; i <= 20; i++) MEM.push({ e: `user${i}@example.com`, n: i === 1 ? "관리자A" : `회원${String.fromCharCode(65 + i)}` });

const out = [];
out.push("begin;");
for (let i = 0; i < MEM.length; i++) {
  out.push(`insert into member(id,email,display_name,password_hash,role,status,created_at) OVERRIDING SYSTEM VALUE values (${i + 1},${esc(MEM[i].e)},${esc(MEM[i].n)},'scrypt$v1$16384$8$1$abcdefgh$0123456789abcdef0123456789abcdef0123456789abcdef','${i === 0 ? "admin" : "member"}','${i % 7 === 6 ? "inactive" : "active"}', timestamptz '2026-06-01T09:00:00+09:00' + interval '${i} day');`);
}
for (let i = 0; i < CATS.length; i++) {
  const c = CATS[i];
  out.push(`insert into category(id,name,parent_id,sort_order,min_role,created_at) OVERRIDING SYSTEM VALUE values (${i + 1},${esc(c.n)},${c.p === null ? "null" : c.p},${c.o},${esc(c.r)},timestamptz '2026-06-02T09:00:00+09:00' + interval '${i} day');`);
}
// post 10,000 행. 기준 값(문서 §2): 삭제 표시 500, 준비 값 캐시 부재 40, 본문 길이 분포(짧음 10%/medium 60%/길음 25%), 최대 길이 10행(FR-POST-07 상한)
const rows = [];
let maxlenCount = 0;
for (let i = 1; i <= 10000; i++) {
  const cat = 1 + (i % CATS.length);
  const author = 1 + (i % MEM.length);
  const created = `2026-06-03T09:00:00+09:00 + interval '${i % 140} day + ${(i * 7) % 86400} second'`;
  const del = i % 20 === 0 ? `timestamptz '2026-10-20T10:00:00+09:00' + interval '${i % 40} day'` : "null";
  const cacheMiss = i % 250 === 0;
  let body;
  if (cacheMiss) body = "**#** []() ![]()"; // 내용 텍스트가 남지 않는다 → 준비 값 NULL
  else if (maxlenCount < 10 && i % 1000 === 1) { maxlenCount++; body = "서버 확인 ".repeat(16666).trimEnd(); } // FR-POST-07 상한(100,000자)
  else {
    const frac = rnd();
    const units = frac < 0.10 ? 1 + Math.floor(rnd() * 3) : frac < 0.70 ? 4 + Math.floor(rnd() * 8) : 15 + Math.floor(rnd() * 25);
    const blocks = [];
    const nb = 1 + Math.floor(rnd() * 4);
    for (let b = 0; b < nb; b++) {
      const parts = [];
      if (b === 0 && rnd() < 0.4) parts.push("# " + pick(TERMS));
      for (let k = 0; k < units; k++) {
        let sent = pick(SENT);
        if (rnd() < 0.25) sent = pick(TERMS) + " " + sent;
        if (rnd() < 0.15) sent = "**" + sent + "**";
        if (rnd() < 0.10) sent = pick(SYM) + " " + sent;
        if (rnd() < 0.30 && k < units) sent = sent + ".";
        parts.push(sent);
      }
      blocks.push(parts.join(" "));
    }
    body = blocks.join("\n\n");
    if (body.length > 100000) body = body.slice(0, 100000);
  }
  let title = pick(TERMS) + " " + pick(["목록", "정리", "확인", "기록", "요약", "안내", "질문", "후기"]);
  if (rnd() < 0.15) title = "**" + title + "**";
  if (title.length > 200) title = title.slice(0, 200);
  const st = contentText(title).toLowerCase(), sb = contentText(body).toLowerCase();
  const updated = i % 5 === 0 ? `timestamptz '2026-10-21T12:00:00+09:00' + interval '${i % 30} day'` : "null";
  rows.push(`(${i},${cat},${author},${sqlval(title)},${sqlval(body)},${sqlval(st)},${cacheMiss ? "null" : sqlval(sb)},timestamptz ${sqlval("2026-06-03T09:00:00+09:00")} + interval '${i % 140} day + ${(i * 7) % 86400} second',${updated},${del})`);
}
for (let i = 0; i < rows.length; i += 1000) out.push(`insert into post(id,category_id,author_id,title,body_markdown,search_title,search_text,created_at,updated_at,deleted_at) OVERRIDING SYSTEM VALUE values ${rows.slice(i, i + 1000).join(",")};`);
// login_attempt(FR-AUTH-05): rolling 창 판정 확인 대상. 시도 기록 10,000 행(같은 기준에서 확인하지 않는다 — 문서 §11)
for (let i = 0; i < 2000; i++) {
  const e = `user${1 + (i % 20)}@example.com`;
  out.push(`insert into login_attempt(id,email,origin,result,attempted_at) OVERRIDING SYSTEM VALUE values (${i + 1},${esc(e)},'127.0.0.1','${i % 4 === 0 ? "success" : "failure"}', timestamptz '2026-10-24T09:00:00+09:00' - interval '${i % 900} minute');`);
}
out.push("commit;");
out.push("analyze;");
console.log(out.join("\n"));
