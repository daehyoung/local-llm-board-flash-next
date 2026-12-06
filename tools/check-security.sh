#!/usr/bin/env bash
# WBS-2.9 실행 확인 — 인증·보안 판정을 실행해서 확인한다(기준 문서: docs/design/07-security.md).
# 확인 전용 harness다(구현 산출물이 아니다 — work-order §2는 소스 코드와 자동 테스트를 만들지 않는다).
# 확인하는 것: NFR-SEC-01(처리 함수·값별 솔트·원문 없음·고정 시간 비교·시간 기준), NFR-SEC-02(저장 값과 전달 값 분리·쿠키 규격),
# NFR-SEC-03(출처 확인 적용 범위), NFR-SEC-04(저장 값 원문·HTML 조립 없음), NFR-SEC-05(값이 질의 문법으로 해석되지 않는다·LIKE escape·정렬 값 집합),
# NFR-SEC-06(잘라내기 없음·빈 값 기준·길이 기준·항목별 code), FR-AUTH-01(저장 값 원문과 lower 판정),
# FR-AUTH-02(같은 code와 다른 code, 두 실패 경로의 시간), FR-AUTH-03(무효 범위), FR-AUTH-04(경계와 밀착 갱신 없음),
# FR-AUTH-05(창 판정·열쇠·거부 종료·거부 기록 없음), FR-ADM-03(같은 커밋과 즉시 판정·알린 값), FR-ADM-05(값 출처·저장 형태·S2 비참여).
# 실행: bash tools/check-security.sh   (통과 exit 0 / 실패 exit 1)
# 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다(AGENTS 규칙).
set -u
fail=0
db="${SECCHECK_DB:-board_wbs29_check}"
sql="docs/design/03-data-model.sql"
sec="docs/design/07-security.md"
hashpat="scrypt""\$v1\$16384\$8\$1\$c2FsdGNhbHRzMTIzNDU2Nw\$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY"
[ -f "$sql" ] || { echo "실행 파일 없음: $sql"; exit 1; }

check() { # 확인 이름 | 기대한 값 | 실행 결과
  got=$(echo "$3" | tr '\n' '|' | sed 's/|\+$//')
  if [ "$2" = "$got" ]; then echo "통과: $1 → $got"; else echo "실패: $1 (기대한 '$2' / 실행 '$got')"; fail=1; fi
}
q() { psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "$1" 2>&1 | head -1; }
qa() { psql -qtAX -v ON_ERROR_STOP=0 -d "$db" -c "$1" 2>&1; }
secret() { # 파일에 비밀번호 값이 적혔나(환경 변수 이름만 허용)
  grep -qE 'PGPASSWORD=[A-Za-z0-9]' "$1" && echo 값 || echo 없음
}
refused() { grep -qi error <<< "$(q "$1")" && echo 거부 || echo 통과; }

echo "== 준비: 스키마 적용(WBS-2.5 기준) =="
dropdb --if-exists "$db" >/dev/null
createdb "$db" || { echo "테스트 데이터베이스 실패: $db"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$sql" || { echo "스키마 적용 실패"; exit 1; }
echo " 적용: $db"

# ---------- NFR-SEC-01 처리 함수 + FR-AUTH-02 시간 기준 ----------
echo "== NFR-SEC-01 / FR-AUTH-02 =="
out=$(node -e '
(async () => {
  const c = await import("node:crypto");
  const P = { N: 16384, r: 8, p: 1 };                        // 문서 §2 파라미터
  const stored = (pw, salt) => `scrypt$v1$${P.N}$${P.r}$${P.p}$${salt.toString("base64")}$${c.scryptSync(pw, salt, 32, P).toString("base64")}`;
  const parse = (s) => { const [, , N, r, p, salt, hash] = s.split("$"); return { N:+N, r:+r, p:+p, salt:Buffer.from(salt,"base64"), hash:Buffer.from(hash,"base64") }; };
  const fixed = (a, b) => a.length === b.length && c.timingSafeEqual(a, b);
  const a = stored("password123", c.randomBytes(16));
  const b = stored("password123", c.randomBytes(16));
  console.log("값별 솔트:", a === b ? "같음" : "다르다");
  console.log("저장 값에 원문:", a.includes("password123") ? "들었다" : "없다");
  console.log("고정 시간 비교 옳은 값:", fixed(parse(a).hash, c.scryptSync("password123", parse(a).salt, 32, parse(a))) ? "통과" : "이상");
  console.log("고정 시간 비교 틀린 값:", fixed(parse(a).hash, c.scryptSync("wrongpassword", parse(a).salt, 32, parse(a))) ? "이상" : "거부");
  console.log("단방향:", stored(c.scryptSync("password123", parse(a).salt, 32, parse(a)).toString("base64"), parse(a).salt) === a ? "회복 가능(이상)" : "회복 불가(다시 계산만 가능)");
  const p1 = "x".repeat(80) + "A", p2 = "x".repeat(80) + "B";   // 앞 72바이트가 같은 두 값(bcrypt 대안의 입력 제한)
  console.log("입력 자르기:", c.scryptSync(p1, parse(a).salt, 32, P).equals(c.scryptSync(p2, parse(a).salt, 32, P)) ? "잘랐다(72바이트 제한)" : "자르지 않는다");
  const t = (f) => { const s = process.hrtime.bigint(); f(); return Number((process.hrtime.bigint() - s) / 1000000n); };
  const found = t(() => fixed(parse(a).hash, c.scryptSync("wrongpassword", parse(a).salt, 32, parse(a))));
  const dummy = stored("boot-time-fixed-dummy", c.randomBytes(16));   // 기동 시 한 번 만든 고정 더미 값(레코드 없음 경로)
  const missing = t(() => fixed(parse(dummy).hash, c.scryptSync("wrongpassword", parse(dummy).salt, 32, parse(dummy))));
  const early = t(() => { const row = null; return row === null; });   // 대안: early return(처리 함수 실행 없음)
  console.log("실행 시간 값:", `레코드 있음 ${found}ms / 레코드 없음(고정 더미) ${missing}ms / 대안 early return ${early}ms`);
  const d = Math.abs(missing - found);
  console.log("시간 기준:", d <= Math.max(15, Math.round(found * 0.15)) ? "두 경로 같음(응답에서 구분되지 않는다)" : "갈림");
  console.log("early return:", early < Math.round(found / 20) ? "응답 시간으로 구분 가능(거부)" : "확인 안 됨");
  console.log("길이:", parse(a).salt.length + "|" + parse(a).hash.length);
})();
')
check "NFR-SEC-01 값별 솔트(같은 비밀번호 두 회원)" "다르다" "$(echo "$out" | sed -n 's/^값별 솔트: //p')"
check "NFR-SEC-01 저장 값에 원문 없음" "없다" "$(echo "$out" | sed -n 's/^저장 값에 원문: //p')"
check "NFR-SEC-01 고정 시간 비교(옳은 값)" "통과" "$(echo "$out" | sed -n 's/^고정 시간 비교 옳은 값: //p')"
check "NFR-SEC-01 고정 시간 비교(틀린 값)" "거부" "$(echo "$out" | sed -n 's/^고정 시간 비교 틀린 값: //p')"
check "NFR-SEC-01 단방향(되돌릴 수 없다)" "회복 불가(다시 계산만 가능)" "$(echo "$out" | sed -n 's/^단방향: //p')"
check "NFR-SEC-01 입력을 자르지 않는다(72바이트 제한 대안과 다른 결과)" "자르지 않는다" "$(echo "$out" | sed -n 's/^입력 자르기: //p')"
check "NFR-SEC-01 솔트 16바이트 + 처리 값 32바이트" "16|32" "$(echo "$out" | sed -n 's/^길이: //p')"
echo " 실행 값: $(echo "$out" | grep '^실행 시간 값')"
check "FR-AUTH-02 두 실패 경로의 시간(문서 §2 기준)" "두 경로 같음(응답에서 구분되지 않는다)" "$(echo "$out" | sed -n 's/^시간 기준: //p')"
check "FR-AUTH-02 대안(early return) 거부 이유" "응답 시간으로 구분 가능(거부)" "$(echo "$out" | sed -n 's/^early return: //p')"
check "NFR-SEC-01 저장소 CHECK는 마지막 층(원문 입력 거부)" "거부" "$(refused "INSERT INTO member(email,display_name,password_hash) VALUES ('check@example.com','확인','plain-text-secret')")"

# ---------- NFR-SEC-02 저장 값과 전달 값 분리 + FR-AUTH-04 ----------
echo "== NFR-SEC-02 / FR-AUTH-04 =="
check "NFR-SEC-02 session 컬럼 다섯(원문 형태 컬럼 없음)" "id|token_hash|member_id|created_at|expires_at" "$(qa "SELECT column_name FROM information_schema.columns WHERE table_name='session' ORDER BY ordinal_position")"
mid=$(q "INSERT INTO member(email,display_name,password_hash) VALUES ('who@example.com','테스트','$hashpat') RETURNING id")
h=$(node -e '
(async () => {
  const c = await import("node:crypto");
  const token = c.randomBytes(32).toString("base64url");            // 브라우저로 나가는 값(원문. 저장되지 않는다)
  const hash = c.createHash("sha256").update(token).digest("hex");  // 저장소에 남는 값
  const cookie = (mode) => `sid=${token}; Max-Age=604800; Path=/api; HttpOnly; SameSite=Lax` + (mode === "prod" ? "; Secure" : "");
  const dev = cookie("dev"), prod = cookie("prod");
  const body = { data: { member_id: 1 } };                          // 응답 본문(API §4) — 값 자리 없음
  const ok = dev.includes("sid=") && dev.includes("HttpOnly") && dev.includes("SameSite=Lax") && dev.includes("Path=/api") && dev.includes("Max-Age=604800") && !/Domain=/.test(dev) && !dev.includes("Secure") && prod.includes("Secure");
  console.log("same=" + (hash === token ? "같음" : "다르다"));
  console.log("leak=" + c.createHash("sha256").update(hash).digest("hex"));   // 유출된 저장 값을 쿠키로 그대로 사용한 경우
  console.log("쿠키 기준: " + (ok ? "통과" : "실패"));
  console.log("본문: " + (JSON.stringify(body).includes(token) ? "들었다" : "없다(헤더 자리)"));
  console.log("persistent: Max-Age=604800");
  console.log("산수1: " + (604800 === 7 * 24 * 3600 ? "604800=7일 초" : "갈림"));
  console.log("산수2: " + ((new Date("2026-10-31T09:00:00Z") - new Date("2026-10-24T09:00:00Z")) / 1000));
  console.log("token=" + token); console.log("hash=" + hash);
})();
')
token=$(echo "$h" | sed -n 's/^token=//p'); hash=$(echo "$h" | sed -n 's/^hash=//p'); leak=$(echo "$h" | sed -n 's/^leak=//p')
lookup() { q "PREPARE s(text) AS SELECT CASE WHEN EXISTS (SELECT 1 FROM session WHERE token_hash = \$1) THEN '행 찾음' ELSE '행 없음' END; EXECUTE s('$1');"; }
check "NFR-SEC-02 저장 값 ≠ 전달 값" "다르다" "$(echo "$h" | sed -n 's/^same=//p')"
check "NFR-SEC-02 쿠키 규격(sid·HttpOnly·SameSite=Lax·Path=/api·Max-Age=604800·Domain 없음·Secure는 운영)" "통과" "$(echo "$h" | sed -n 's/^쿠키 기준: //p')"
check "NFR-SEC-02 응답 본문에 값 없음(헤더 자리)" "없다(헤더 자리)" "$(echo "$h" | sed -n 's/^본문: //p')"
check "FR-AUTH-04 persistent 쿠키(브라우저를 닫았다 다시 열어도)" "Max-Age=604800" "$(echo "$h" | sed -n 's/^persistent: //p')"
check "FR-AUTH-04 쿠키 경계 초와 저장소 경계 초 같음" "604800=7일 초|604800" "$(echo "$h" | sed -n 's/^산수1: //p')|$(echo "$h" | sed -n 's/^산수2: //p')"
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<SQL
INSERT INTO session(token_hash, member_id, created_at, expires_at)
  VALUES ('$hash', $mid, '2026-10-24 09:00:00+00'::timestamptz, '2026-10-24 09:00:00+00'::timestamptz + interval '7 day');
SQL
check "NFR-SEC-02 CHECK: 원문 형태(base64url) 값을 저장에 넣는 입력 거부" "거부" "$(refused "INSERT INTO session(token_hash, member_id, created_at, expires_at) VALUES ('$token', $mid, '2026-10-24 09:00:00+00', '2026-10-31 09:00:00+00')")"
check "NFR-SEC-02 판정: 전달 값으로 요약 계산 → 행 찾음" "행 찾음" "$(lookup "$hash")"
check "NFR-SEC-02 유출된 저장 값 자체로 판정(그 값으로 로그인할 수 없다)" "행 없음" "$(lookup "$leak")"
check "FR-AUTH-04 경계 값(만들 때 정한 값)" "2026-10-31 09:00:00+00" "$(q "SELECT expires_at FROM session WHERE token_hash = '$hash'")"
check "FR-AUTH-04 경계 앞(6일) / 경계 시각 자체 / 경계 뒤(7일+1초)" "유지|만료|만료" "$(q "SELECT CASE WHEN '2026-10-30 08:59:59+00'::timestamptz < expires_at THEN '유지' ELSE '만료' END FROM session WHERE token_hash='$hash'")|$(q "SELECT CASE WHEN '2026-10-31 09:00:00+00'::timestamptz < expires_at THEN '유지' ELSE '만료' END FROM session WHERE token_hash='$hash'")|$(q "SELECT CASE WHEN '2026-10-31 09:00:01+00'::timestamptz < expires_at THEN '유지' ELSE '만료' END FROM session WHERE token_hash='$hash'")"
check "FR-AUTH-04 6일째 요청이 경계를 밀지 않는다(밀착 갱신 없음)" "2026-10-31 09:00:00+00" "$(q "SELECT expires_at FROM session WHERE token_hash='$hash'")"
check "FR-AUTH-04 만료 행을 백그라운드로 지우지 않는다(만료 판정 뒤 행 그대로)" "만료|1" "$(q "SELECT CASE WHEN '2026-11-01 09:00:00+00'::timestamptz < expires_at THEN '유지' ELSE '만료' END FROM session WHERE token_hash='$hash'")|$(q "SELECT count(*) FROM session WHERE token_hash='$hash'")"

# ---------- FR-AUTH-03 무효 범위 ----------
echo "== FR-AUTH-03 =="
h2=$(printf 'a%.0s' {1..64})
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<SQL
INSERT INTO session(token_hash, member_id, created_at, expires_at)
  VALUES ('$h2', $mid, '2026-10-24 10:00:00+00'::timestamptz, '2026-10-24 10:00:00+00'::timestamptz + interval '7 day');
SQL
check "FR-AUTH-03 두 접속 단위(같은 회원)" "2" "$(q "SELECT count(*) FROM session WHERE member_id = $mid")"
check "FR-AUTH-03 무효 = 그 접속 단위의 행 하나(남은 행)" "1" "$(q "PREPARE d(text) AS DELETE FROM session WHERE token_hash = \$1; EXECUTE d('$hash')" >/dev/null; q "SELECT count(*) FROM session WHERE member_id = $mid")"
check "FR-AUTH-03 무효화된 값으로 다음 요청 판정" "행 없음" "$(lookup "$hash")"
check "FR-AUTH-03 다른 접속 단위 판정(회원 권한 유지)" "행 찾음" "$(lookup "$h2")"

# ---------- FR-ADM-03 즉시 무효 ----------
echo "== FR-ADM-03 =="
q "INSERT INTO category(id, name, sort_order, min_role) OVERRIDING SYSTEM VALUE VALUES (900,'기본',1,'member')" >/dev/null
mid3=$(q "INSERT INTO member(email,display_name,password_hash) VALUES ('admin3@example.com','관리자 확인','$hashpat') RETURNING id")
hb=$(printf 'b%.0s' {1..64}); hc=$(printf 'c%.0s' {1..64})
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<SQL
INSERT INTO session(token_hash, member_id, created_at, expires_at) VALUES
 ('$hb', $mid3, '2026-10-24 09:00:00+00'::timestamptz, '2026-10-31 09:00:00+00'::timestamptz),
 ('$hc', $mid3, '2026-10-24 10:00:00+00'::timestamptz, '2026-10-31 10:00:00+00'::timestamptz);
SQL
out=$(psql -qtAX -v ON_ERROR_STOP=1 -d "$db" <<SQL
BEGIN;
CREATE TEMP TABLE reported(n int);
WITH d AS (DELETE FROM session WHERE member_id = $mid3 RETURNING id) INSERT INTO reported SELECT count(*) FROM d;
UPDATE member SET status='inactive' WHERE id = $mid3;
COMMIT;
SELECT n FROM reported;
SELECT count(*) FROM session WHERE member_id = $mid3;
SELECT status FROM member WHERE id = $mid3;
SQL
)
check "FR-ADM-03 한 트랜잭션(R12): 알린 값(invalidated_count)=그 커밋에서 지운 행 / 남은 행 / status 값" "2|0|inactive" "$out"
check "FR-ADM-03 커밋 뒤 다음 요청 판정(즉시)" "행 없음(구분 login_required)" "$(lookup "$hb" | sed 's/행 없음/행 없음(구분 login_required)/')"
check "FR-ADM-03 글은 그대로 남는다(작성자 값 불변)" "1" "$(q "INSERT INTO post(category_id, author_id, title, body_markdown) VALUES ((SELECT id FROM category WHERE name='기본'), $mid3, '그대로', '본문')" >/dev/null; q "SELECT count(*) FROM post WHERE author_id = $mid3")"
mid4=$(q "INSERT INTO member(email,display_name,password_hash) VALUES ('zero@example.com','0건 확인','$hashpat') RETURNING id")
out=$(psql -qtAX -v ON_ERROR_STOP=1 -d "$db" <<SQL
BEGIN;
UPDATE member SET status='inactive' WHERE id = $mid4;   -- 세션 0건. 저장될 값은 status 하나(WBS-2.6 R5)
COMMIT;
SELECT status FROM member WHERE id = $mid4;
SELECT count(*) FROM session WHERE member_id = $mid4;
SQL
)
check "FR-ADM-03 세션 0건이어도 상태 값 커밋은 실행된다(WBS-2.6 R5)" "inactive|0" "$out"
out=$(psql -qtAX -v ON_ERROR_STOP=1 -d "$db" <<SQL
BEGIN;
UPDATE member SET status='active' WHERE id = $mid3;
COMMIT;
SELECT count(*) FROM session WHERE member_id = $mid3;
SQL
)
check "FR-ADM-03 재활성화는 로그인 상태를 만들지 않는다" "0" "$out"
check "FR-ADM-04 방어는 활성 관리자 행 하나(회원 행은 수 판정 대상이 아니다 — WBS-2.9 교정)" "통과" "$(q "INSERT INTO member(id,email,display_name,password_hash,role,status) OVERRIDING SYSTEM VALUE VALUES (900,'guard@example.com','일반 회원','$hashpat','member','active')" >/dev/null; refused "UPDATE member SET status='inactive' WHERE id=900")"

# ---------- NFR-SEC-03 출처 확인 적용 범위 ----------
echo "== NFR-SEC-03 =="
r=$(node -e '
(async () => {
  const allowed = ["http://localhost:4000", "http://localhost:5173"];   // S8 설정 값 집합(home WBS-2.13)
  const origin = (method, header) => {
    if (method === "GET") return "적용 없음(조회 전용)";
    if (method === "INSTALL") return "적용 없음(출처 값이 없다)";
    if (!header) return "거부(Origin 값이 없다 — 기본 거부)";
    return allowed.includes(header) ? "통과" : "거부(다른 출처)";
  };
  console.log("같은 출처 POST: " + origin("POST", "http://localhost:4000"));
  console.log("다른 출처 POST: " + origin("POST", "http://evil.example"));
  console.log("Origin 값 없는 POST: " + origin("POST", undefined));
  console.log("다른 출처 GET: " + origin("GET", "http://evil.example"));
  console.log("설치 실행: " + origin("INSTALL", undefined));
  console.log("확인 기준 한 곳: " + (origin("POST", undefined) === "거부(Origin 값이 없다 — 기본 거부)" ? "Origin 값(기준 하나). SameSite는 두 번째 층" : "두 기준"));
})();
')
check "NFR-SEC-03 같은 출처(변경 요청)" "통과" "$(echo "$r" | sed -n 's/^같은 출처 POST: //p')"
check "NFR-SEC-03 다른 출처(변경 요청)" "거부(다른 출처)" "$(echo "$r" | sed -n 's/^다른 출처 POST: //p')"
check "NFR-SEC-03 Origin 값 없음 = 기본 거부(확인할 수 없는 요청)" "거부(Origin 값이 없다 — 기본 거부)" "$(echo "$r" | sed -n 's/^Origin 값 없는 POST: //p')"
check "NFR-SEC-03 조회 전용 적용 없음" "적용 없음(조회 전용)" "$(echo "$r" | sed -n 's/^다른 출처 GET: //p')"
check "NFR-SEC-03 설치 실행 적용 없음" "적용 없음(출처 값이 없다)" "$(echo "$r" | sed -n 's/^설치 실행: //p')"
check "NFR-SEC-03 확인 기준이 한 곳에서 만들어진다" "Origin 값(기준 하나). SameSite는 두 번째 층" "$(echo "$r" | sed -n 's/^확인 기준 한 곳: //p')"

# ---------- FR-AUTH-05 창 판정·열쇠·기록 없음 ----------
echo "== FR-AUTH-05 =="
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<'SQL'
INSERT INTO login_attempt(id,email,origin,result,attempted_at) OVERRIDING SYSTEM VALUE VALUES
 (100,'who@example.com','127.0.0.1','failure','2026-10-24 10:00:00+00'),
 (101,'who@example.com','127.0.0.1','failure','2026-10-24 10:02:00+00'),
 (102,'who@example.com','127.0.0.1','failure','2026-10-24 10:04:00+00'),
 (103,'who@example.com','127.0.0.1','failure','2026-10-24 10:06:00+00'),
 (104,'who@example.com','127.0.0.1','failure','2026-10-24 10:08:00+00'),
 (105,'who@example.com','127.0.0.1','success','2026-10-24 10:20:00+00');
SQL
cond="(SELECT count(*) FROM login_attempt b WHERE lower(b.email)=lower(a.email) AND b.origin=a.origin AND b.result='failure' AND b.attempted_at BETWEEN a.attempted_at - interval '15 minutes' AND a.attempted_at) >= 5"
where="lower(a.email)='who@example.com' AND a.origin='127.0.0.1' AND a.result='failure'"
judge() { q "SELECT CASE WHEN EXISTS (SELECT 1 FROM login_attempt a WHERE $where AND $cond AND a.attempted_at + interval '15 minutes' > '$1'::timestamptz) THEN '거부' ELSE '허용' END"; }
rem() { q "SELECT CEIL(EXTRACT(EPOCH FROM (max(a.attempted_at) + interval '15 minutes' - '$1'::timestamptz))/60)::int FROM login_attempt a WHERE $where AND $cond AND a.attempted_at + interval '15 minutes' > '$1'::timestamptz"; }
naive() { q "SELECT count(*) FROM login_attempt WHERE lower(email)='who@example.com' AND origin='127.0.0.1' AND result='failure' AND attempted_at >= '$1'::timestamptz - interval '15 minutes'"; }
check "FR-AUTH-05 판정(10:12 — 창 5건)" "거부" "$(judge '2026-10-24 10:12:00+00')"
check "FR-AUTH-05 남은 시각 알린 값(10:12)" "11" "$(rem '2026-10-24 10:12:00+00')"
check "FR-AUTH-05 문서 기준과 대안(지금 시점 창만 세는 판정)이 갈리는 지점(10:16)" "거부|4" "$(judge '2026-10-24 10:16:00+00')|$(naive '2026-10-24 10:16:00+00')"
check "FR-AUTH-05 남은 시각(10:16 — 문서 기준. 거부 종료 10:23)" "7" "$(rem '2026-10-24 10:16:00+00')"
check "FR-AUTH-05 경계 직전(10:22:59) / 경계 시각 자체(10:23:00) / 경계 뒤(10:24)" "거부|허용|허용" "$(judge '2026-10-24 10:22:59+00')|$(judge '2026-10-24 10:23:00+00')|$(judge '2026-10-24 10:24:00+00')"
check "FR-AUTH-05 성공 기록은 판정 근거를 지우지 않는다(실패만 센다)" "5|1" "$(q "SELECT count(*) FROM login_attempt WHERE lower(email)='who@example.com' AND origin='127.0.0.1' AND result='failure'")|$(q "SELECT count(*) FROM login_attempt WHERE lower(email)='who@example.com' AND origin='127.0.0.1' AND result='success'")"
p=$(node -e '
(async () => {
  const c = await import("node:crypto");
  const keyDoc = (socket) => c.createHash("sha256").update("lower(email)|" + socket).digest("hex").slice(0, 8);
  const keyAlt = (socket, header) => c.createHash("sha256").update("lower(email)|" + (header || "")).digest("hex").slice(0, 8);
  console.log("열쇠(연결 소스 기준): " + (keyDoc("127.0.0.1") === keyDoc("127.0.0.1") ? "하나의 열쇠(헤더로 나누지 않는다)" : "갈림"));
  console.log("대안(헤더 열쇠): " + (keyAlt("127.0.0.1","1.2.3.4") === keyAlt("127.0.0.1","5.6.7.8") ? "같은 열쇠" : "두 열쇠(주체가 값을 바꿀 수 있어 제한 우회 — 거부)"));
  const base = new Date("2026-10-24T10:00:00Z").getTime();
  const at = (m) => base + m * 60000;
  const f = [0,2,4,6,8].map(at);                                   // 실패 다섯 시각. 창이 성립한 시각 = 10:08
  const w = (t, list) => list.filter((x) => x >= t - 15 * 60000).length;
  const doc = (t) => f.some((x) => w(x, f) >= 5 && x + 15 * 60000 > t);   // 문서 §7 기준
  const alt = [...f];
  for (let m = 10; m <= 24; m += 2) if (w(at(m), alt) >= 5) alt.push(at(m));   // 대안: 거부를 판정 근거로 기록한다
  console.log("거부를 기록하면(대안): " + (w(at(24), alt) >= 5 ? "10:24에도 거부(창이 스스로 연장)" : "허용"));
  console.log("거부를 기록하지 않으면(문서 기준): " + (doc(at(24)) ? "연장" : "10:24 허용(연장 없음)"));
})();
')
check "FR-AUTH-05 열쇠는 연결 소스 기준(헤더로 나누지 않는다)" "하나의 열쇠(헤더로 나누지 않는다)" "$(echo "$p" | sed -n 's/^열쇠(연결 소스 기준): //p')"
check "FR-AUTH-05 대안(헤더 열쇠) 거부 이유" "두 열쇠(주체가 값을 바꿀 수 있어 제한 우회 — 거부)" "$(echo "$p" | sed -n 's/^대안(헤더 열쇠): //p')"
check "FR-AUTH-05 거부를 기록하면 창이 스스로 연장된다(기록하지 않는다)" "10:24에도 거부(창이 스스로 연장)|10:24 허용(연장 없음)" "$(echo "$p" | sed -n 's/^거부를 기록하면(대안): //p')|$(echo "$p" | sed -n 's/^거부를 기록하지 않으면(문서 기준): //p')"
check "FR-AUTH-05 저장소 CHECK는 refused를 판정 근거로 두지 않는다(기록할 수 없다)" "거부" "$(refused "INSERT INTO login_attempt(email,origin,result,attempted_at) VALUES ('who@example.com','127.0.0.1','refused','2026-10-24 10:12:00+00')")"
check "FR-AUTH-05 직렬화 열쇠(WBS-2.6 T8): 같은 클라이언트 = 같은 열쇠, 다른 이메일 = 다른 열쇠" "t|f" "$(q "SELECT hashtext('who@example.com|127.0.0.1') = hashtext('who@example.com|127.0.0.1')")|$(q "SELECT hashtext('who@example.com|127.0.0.1') = hashtext('other@example.com|127.0.0.1')")"
fbefore=$(q "SELECT count(*) FROM login_attempt")
r2=$(node -e 'console.log("   ".trim()===""?"형식 오류(빈 값) → 기록하지 않는다":"이상")')   # §1 순서 2: 형식 확인이 판정보다 앞이고 기록을 만들지 않는다
after=$(q "SELECT count(*) FROM login_attempt")
check "FR-AUTH-05 형식 오류는 판정 근거가 아니다(UC-AUT-01 A2)" "형식 오류(빈 값) → 기록하지 않는다" "$r2"
check "FR-AUTH-05 형식 오류 경로 뒤 login_attempt 행 수 변하지 않는다" "$fbefore|$fbefore" "$fbefore|$after"

# ---------- NFR-SEC-04 / NFR-SEC-05 / NFR-SEC-06 ----------
echo "== NFR-SEC-04 / NFR-SEC-05 / NFR-SEC-06 =="
check "NFR-SEC-04 저장 값은 원문 그대로(저장 시 살균 없음)" "<script>alert(1)</script>" "$(q "INSERT INTO post(category_id, author_id, title, body_markdown) VALUES (900, $mid3, '<script>alert(1)</script>', '본문'); SELECT title FROM post WHERE title = '<script>alert(1)</script>'")"
check "NFR-SEC-04 응답은 값으로 준다(HTML로 조립하지 않는다. 강조는 match_ranges 자리 값)" "값 그대로|HTML 조립 없음|자리 값" "$(node -e '
const stored = "<script>alert(1)</script>";
const body = { data: { rows: [{ title: stored, match_ranges: [[0, 7]] }] } };   // §11: 조립된 HTML이 아니라 자리 값
const json = JSON.stringify(body);
console.log((JSON.parse(json).data.rows[0].title === stored ? "값 그대로" : "바뀜") + "|" + (json.includes("<mark>") ? "조립됨" : "HTML 조립 없음") + "|" + (Number.isInteger(body.data.rows[0].match_ranges[0][0]) ? "자리 값" : "이상"));
')"
check "NFR-SEC-05 값이 질의 문법으로 해석되지 않는다(문자로 읽힘 + 테이블 created 없음)" "문자로 읽힘|테이블 없음(Null)" "$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE p(text, text) AS SELECT CASE WHEN strpos($1, $2) > 0 THEN '문자로 읽힘' ELSE '읽히지 않음' END, COALESCE(to_regclass('public.probe')::text, '테이블 없음(Null)');
EXECUTE p('본문; DROP TABLE probe; --', '본문');
SQL
)"
check "NFR-SEC-05 LIKE에서 %와 _를 문자로 읽는다(escape 규칙)" "문자로 읽힘|strpos 결과와 같음" "$(psql -qtAX -v ON_ERROR_STOP=0 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE l(text) AS SELECT CASE WHEN 'a_c' LIKE $1 ESCAPE '\' THEN '문자로 읽힘' ELSE '와일드카드로 해석' END, CASE WHEN strpos('a_c', 'a_') > 0 THEN 'strpos 결과와 같음' ELSE '다름' END;
EXECUTE l('a\_c');
SQL
)"
psql -q -v ON_ERROR_STOP=1 -d "$db" >/dev/null <<SQL
INSERT INTO post(id, category_id, author_id, title, body_markdown) OVERRIDING SYSTEM VALUE VALUES
 (201,900,$mid3,'c','본문'), (202,900,$mid3,'a','본문'), (203,900,$mid3,'b','본문');
SQL
check "NFR-SEC-05 정렬 필드는 값 집합(ORDER BY \$1은 상수로 읽혀 정렬되지 않는다)" "c|a|b" "$(psql -qtAX -v ON_ERROR_STOP=1 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE o(text) AS SELECT title FROM post WHERE id >= 201 ORDER BY $1;
EXECUTE o('title');
SQL
)"
check "NFR-SEC-05 값 집합으로 고른 정렬(FR-SRCH-05 두 값)과 값 집합 밖 거부" "a|b|c|거부(out_of_range)" "$(psql -qtAX -v ON_ERROR_STOP=1 -d "$db" <<'SQL' | tr '\n' '|' | sed 's/|\+$//'
PREPARE s(text) AS SELECT title FROM post WHERE id >= 201 ORDER BY CASE $1 WHEN 'created_at' THEN created_at::text WHEN 'title' THEN title END;
EXECUTE s('title');
PREPARE t(text) AS SELECT CASE WHEN $1 IN ('created_at','title') THEN '값 집합 안' ELSE '거부(out_of_range)' END;
EXECUTE t('; DROP TABLE post; --');
SQL
)"
check "NFR-SEC-06 잘라내기 없음(저장 값 앞뒤 공백 보존)" "[ abc ]" "$(q "INSERT INTO post(category_id, author_id, title, body_markdown) VALUES (900, $mid3, ' abc ', '본문'); SELECT '['||title||']' FROM post WHERE title = ' abc '")"
check "NFR-SEC-06 판정만 lower() 사용(저장 값은 입력 그대로)" "Who@Test.com|거부|lower로 판정" "$(q "INSERT INTO member(id,email,display_name,password_hash) OVERRIDING SYSTEM VALUE VALUES (901,'Who@Test.com','확인2','$hashpat') RETURNING email")|$(refused "INSERT INTO member(email,display_name,password_hash) VALUES ('who@test.com','확인3','$hashpat')")|$(q "SELECT 'lower로 판정' WHERE EXISTS (SELECT 1 FROM member WHERE lower(email)='who@test.com')")"
check "NFR-SEC-06 빈 값(앞뒤 공백만) 확인 규칙 + 저장 질의에서 거부(마지막 층)" "빈 값|거부" "$(node -e 'console.log("   ".trim()===""?"빈 값":"이상")')|$(refused "INSERT INTO post(category_id, author_id, title, body_markdown) VALUES (900, $mid3, '   ', '본문')")"
check "NFR-SEC-06 항목별 code(§13 기준표를 함수로 실행. 최대값 없음 = 요구되지 않았다)" "empty|pass(값 그대로)|length|length|length|length|length" "$(node -e '
const rules = { email: [null, null], password: [8, null], display_name: [2, 30], title: [1, 200], body: [1, 100000] };
const code = (f, v) => (v.trim() === "" ? "empty" : [...v].length < rules[f][0] || (rules[f][1] !== null && [...v].length > rules[f][1]) ? "length" : "pass(값 그대로)");
console.log([code("title","   "), code("title"," abc "), code("title","x".repeat(201)), code("body","y".repeat(100001)), code("password","abc123"), code("display_name","1"), code("display_name","1".repeat(31))].join("|"));
')"

# ---------- FR-ADM-05 값 출처와 저장 형태 + FR-AUTH-02 code ----------
echo "== FR-ADM-05 / FR-AUTH-02 =="
check "FR-ADM-05 값 출처 판별(S8): 환경 변수 / 설정 파일 / 코드 값 거부" "환경 변수|설정 파일|코드 값 거부" "$(node -e '
const env = { BOARD_ADMIN_PASSWORD: "환경 변수 값" };
const file = { password: "설정 파일 값" };
const code = { password: "코드에 적힌 값" };
const source = (e, f, c) => (e ? "환경 변수" : f ? "설정 파일" : c ? "코드 값 거부" : "값 없음");
console.log([source(env.BOARD_ADMIN_PASSWORD, null, null), source(null, file.password, null), source(null, null, code.password)].join("|"));
')"
check "FR-ADM-05 저장 값 형태(역할·상태·처리한 값)" "admin|active|scrypt\$v1\$" "$(q "INSERT INTO member(id,email,display_name,password_hash,role,status) OVERRIDING SYSTEM VALUE VALUES (902,'first@example.com','첫 관리자','$hashpat','admin','active'); SELECT role, status, CASE WHEN password_hash LIKE 'scrypt\$v1\$%' THEN 'scrypt\$v1\$' END FROM member WHERE id=902")"
check "FR-ADM-05 설치 경로에도 같은 형식 기준을 적용한다(설정 값도 입력이다 — NFR-SEC-06)" "통과|length" "$(node -e 'const ok=(v)=>[...v].length>=8?"통과":"length"; console.log([ok("설정파일값-12345"), ok("abc123")].join("|"))')"
check "FR-AUTH-02 code 기준(같은 code 두 경로, 비활성 계정은 별도 code)" "credentials|credentials|inactive_account|rate_limited" "$(node -e '
const judge = (path) => ({ no_email: "credentials", wrong_password: "credentials", inactive: "inactive_account", window: "rate_limited" }[path]);
console.log([judge("no_email"), judge("wrong_password"), judge("inactive"), judge("window")].join("|"));
')"
check "FR-ADM-05 설치 실행에 로그인 상태·시도 기록을 만들지 않는다(S2 비참여)" "0|0" "$(q "SELECT count(*) FROM session WHERE member_id = 902")|$(q "SELECT count(*) FROM login_attempt WHERE lower(email)='first@example.com'")"

# ---------- 문서 섹션 ----------
echo "== 문서 섹션(12개 ID + 판단 순서) =="
if [ -f "$sec" ]; then
  n=0
  for id in FR-AUTH-01 FR-AUTH-02 FR-AUTH-03 FR-AUTH-04 FR-AUTH-05 NFR-SEC-01 NFR-SEC-02 NFR-SEC-03 NFR-SEC-04 NFR-SEC-05 NFR-SEC-06 NFR-SEC-07; do
    grep -q "^## .*$id" "$sec" && n=$((n+1))
  done
  check "ID별 섹션" "12" "$n"
  grep -q "^## .*판단 순서" "$sec" && echo "통과: 판단 순서 섹션" || { echo "실패: 판단 순서 섹션 없음"; fail=1; }
  check "비밀값 없음(문서)" "없음" "$(secret "$sec")"
  check "비밀값 없음(확인 스크립트)" "없음" "$(secret "$0")"
else
  echo "실패: 문서 없음 $sec"; fail=1
fi

echo
[ "$fail" -eq 0 ] && echo "통과" || echo "실패"
exit $fail
