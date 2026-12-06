#!/usr/bin/env bash
# 통합 스모크 점검(I-3.2, NFR-OPS-01·NFR-QA-01).
#
# **운영 모드 서버가 이미 떠 있어야 한다**(루트에서 `npm run build && npm start`).
# curl 한 흐름으로 가입 → 로그인 → 글 작성 → 첨부 파일(올리기·내려받기·삭제) → 검색 → 삭제 → 검색에서 사라짐을 확인한다.
# 그 사이에 권한(요구사항 §4), Origin(NFR-SEC-03), 입력 검증(NFR-SEC-06)도 같이 본다.
# 하나라도 기대와 다르면 그 자리에서 종료 코드 1로 끝난다.
#
#   npm run build && npm start      # 터미널 하나에서 실행 유지
#   bash scripts/smoke.sh           # 다른 터미널에서 실행
#
# 환경 변수:
#   BASE_URL  서버 주소(기본 http://localhost:4000). PORT를 바꿨으면 그 주소로.
#   ORIGIN    변경 요청에 붙이는 Origin(기본 BASE_URL). 서버의 `APP_ORIGIN`과 **같아야** 403이 나지 않는다(README 6절).
#
# 만드는 데이터: 표시 이름이 `스모크*`인 회원 한 명, 그 회원의 삭제된 글 두 개(둘 중 하나에 첨부 파일 2개).
# 이 스크립트는 화면에서 쓰는 API만 부르고 회원 삭제 API는 없으므로 그 회원은 개발 DB에 남는다(마지막에 지우는 명령을 띄워 준다).

set -u

BASE_URL=${BASE_URL:-http://localhost:4000}
ORIGIN=${ORIGIN:-$BASE_URL}

WORK=$(mktemp -d)
JAR="$WORK/cookies.txt"
RESPONSE="$WORK/response.json"
HEADERS="$WORK/headers.txt"
ATT_DIR="$WORK/attachments"
mkdir -p "$ATT_DIR"
: >"$JAR"

TOTAL_CHECKS=0

cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

# --- 출력 도우미 -------------------------------------------------------------

step() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ok() {
  TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
  printf '  OK   %s\n' "$1"
}
# 기대와 다른 순간 여기에서 끝난다. 이유와 받은 값을 보인다.
fail() {
  printf '\n\033[31m실패\033[0m %s\n' "$1" >&2
  if [[ -n "${2:-}" ]]; then printf '     받은 값: %s\n' "${2:0:400}" >&2; fi
  if [[ -f "$RESPONSE" ]]; then
    local body
    body=$(tr -d '\n' <"$RESPONSE")
    [[ -n "$body" ]] && printf '     응답 본문: %s\n' "${body:0:400}" >&2
  fi
  printf '     확인: 서버가 떠 있는지(`npm run build && npm start`), `server/.env`의 `APP_ORIGIN`이 화면 주소와 같은지(README 6·9절)\n' >&2
  exit 1
}

# --- JSON 값 뽑기(node 22만 쓴다 — README 1절의 요구 환경) -------------------

JSON_JS='
let src = "";
process.stdin.on("data", (d) => (src += d));
process.stdin.on("end", () => {
  let v;
  try {
    v = JSON.parse(src);
  } catch {
    process.exit(3);
  }
  for (const key of process.argv[1].split(".").filter((k) => k !== "")) v = v?.[key];
  if (v === undefined || v === null) process.exit(4);
  process.stdout.write(String(v));
});
'

# json <dot.path> — 마지막 응답에서 값을 읽는다. 없으면 빈 문자열.
json() { printf '%s' "$BODY" | node -e "$JSON_JS" "$1" || true; }

# 주소를 손으로 만들 때: 브라우저는 화면에 보이는 비(非)ASCII 문자를 퍼센트 부호화로 바꾼다.
# node의 HTTP 파서는 요청 줄에 8비트 문자가 들어오면 400(본문 없음)으로 끊으므로 스모크도 같이 바꾼다.
urlencode() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }

# 쓰기 권한이 회원(`user`)인 카테고리 하나를 트리의 두 단계에서 고른다(FR-CAT-01·FR-CAT-07).
WRITE_ROLE_JS='
let src = "";
process.stdin.on("data", (d) => (src += d));
process.stdin.on("end", () => {
  let tree;
  try {
    tree = JSON.parse(src);
  } catch {
    process.exit(3);
  }
  const pick = (nodes, want) => {
    for (const n of nodes || []) {
      if (n.writeRole === want) return n;
      const child = pick(n.children, want);
      if (child) return child;
    }
    return null;
  };
  const found = pick(tree, process.argv[1]);
  if (!found) process.exit(4);
  process.stdout.write(`${found.id}\t${found.name}`);
});
'

# --- 요청 도우미 -------------------------------------------------------------

STATUS=""
BODY=""

# req <METHOD> <path> [JSON 본문] [Origin(빈 값이면 보내지 않는다; 기본은 변경 메서드만 붙인다)]
req() {
  local method=$1 path=$2 body=${3-} origin=${4-__AUTO__}
  local extra=()
  if [[ "$origin" == "__AUTO__" ]]; then
    case "$method" in POST | PUT | PATCH | DELETE) origin=$ORIGIN ;; *) origin="" ;; esac
  fi
  [[ -n "$origin" ]] && extra=(-H "Origin: $origin")

  local args=(-sS --connect-timeout 5 --max-time 30 -o "$RESPONSE" -w '%{http_code}'
    -X "$method" -b "$JAR" -c "$JAR" "${BASE_URL}${path}")
  [[ ${#extra[@]} -gt 0 ]] && args+=("${extra[@]}")
  if [[ -n "$body" ]]; then
    args+=(-H 'Content-Type: application/json' --data "$body")
  fi

  local out
  if ! out=$(curl "${args[@]}" 2>&1); then
    printf '\n요청을 보내지 못했다: %s %s%s\n' "$method" "$BASE_URL" "$path" >&2
    printf '%s\n' "$out" >&2
    fail "서버에 연결할 수 없다. 운영 모드 서버를 먼저 띄우세요: npm run build && npm start"
  fi
  STATUS=$out
  BODY=$(cat "$RESPONSE")
  printf '     %-6s %-46s %s\n' "$method" "$path" "$STATUS"
}

# expect <기대 상태 코드> <설명>
expect() {
  if [[ "$STATUS" != "$1" ]]; then
    if [[ "$STATUS" == "403" && "$BODY" == *"다른 사이트에서 보낸 요청"* ]]; then
      printf '\n\033[31m실패\033[0m %s — Origin이 거부됐다(403).\n' "$2" >&2
      printf '     이 스크립트가 보낸 Origin: %s\n' "$ORIGIN" >&2
      printf '     서버의 `APP_ORIGIN`과 같게 고치거나(README 6절) ORIGIN=서버주소 bash scripts/smoke.sh로 다시 실행하세요.\n' >&2
      exit 1
    fi
    fail "$2 (기대한 상태 코드 $1)" "상태 코드 $STATUS"
  fi
  ok "$2"
}

# expect_json <dot.path> <기대 값> <설명>
expect_json() {
  local got
  got=$(json "$1")
  [[ "$got" == "$2" ]] || fail "$3" "$1 = '$got' (기대한 값 '$2')"
  ok "$3"
}

# expect_contains <dot.path> <들어 있어야 할 문자> <설명>
expect_contains() {
  local got
  got=$(json "$1")
  [[ "$got" == *"$2"* ]] || fail "$3" "$1 = '$got' (기대: '$2' 포함)"
  ok "$3"
}

# 목록 응답(`items`)의 글 id를 한 줄로 잇는다.
ids() {
  printf '%s' "$BODY" | node -e '
    let src = "";
    process.stdin.on("data", (d) => (src += d));
    process.stdin.on("end", () => process.stdout.write((JSON.parse(src).items || []).map((i) => i.id).join(" ")));
  '
}

# expect_id_in_list <글 id> <설명> / expect_id_not_in_list
expect_id_in_list() {
  local list
  list=$(ids)
  [[ " $list " == *" $1 "* ]] || fail "$2" "목록 id: $list"
  ok "$2"
}
expect_id_not_in_list() {
  local list
  list=$(ids)
  [[ " $list " != *" $1 "* ]] || fail "$2" "목록 id: $list"
  ok "$2"
}

# --- 첨부 파일 도우미 (03-api §9) --------------------------------------------

# upload_attachment <글 id> <붙일 파일 이름> <로컬 파일> [anon]
# 본문이 파일 바이트이고 `Content-Type: application/octet-stream`이다(JSON이 아니다).
# `anon`을 붙이면 쿠키를 보내지 않는다(비회원 첨부 올리기 = 요구사항 §4의 첫 칸).
upload_attachment() {
  local post_id=$1 filename=$2 file=$3 anon=${4-}
  local url="${BASE_URL}/api/posts/${post_id}/attachments?filename=$(urlencode "$filename")"
  local args=(-sS --connect-timeout 5 --max-time 30 -o "$RESPONSE" -w '%{http_code}'
    -X POST -H 'Content-Type: application/octet-stream' -H "Origin: $ORIGIN" --data-binary "@$file")
  [[ "$anon" != "anon" ]] && args+=(-b "$JAR" -c "$JAR")

  local out
  if ! out=$(curl "${args[@]}" "$url" 2>&1); then
    printf '\n요청을 보내지 못했다: POST %s\n' "$url" >&2
    printf '%s\n' "$out" >&2
    fail "첨부 파일을 올리지 못했다. 운영 모드 서버를 먼저 띄우세요: npm run build && npm start"
  fi
  STATUS=$out
  BODY=$(cat "$RESPONSE")
  printf '     %-6s %-46s %s\n' POST "/api/posts/$post_id/attachments?filename=$filename" "$STATUS"
}

# download_attachment <글 id> <첨부 id> <저장할 파일> [anon] — 본문은 파일로 저장하고 헤더는 HEADERS에 남긴다.
download_attachment() {
  local post_id=$1 attachment_id=$2 dest=$3 anon=${4-}
  local args=(-sS --connect-timeout 5 --max-time 30 -o "$dest" -D "$HEADERS" -w '%{http_code}')
  [[ "$anon" != "anon" ]] && args+=(-b "$JAR")

  local out
  if ! out=$(curl "${args[@]}" "${BASE_URL}/api/posts/${post_id}/attachments/${attachment_id}" 2>&1); then
    printf '\n요청을 보내지 못했다: GET %s/api/posts/%s/attachments/%s\n' "$BASE_URL" "$post_id" "$attachment_id" >&2
    printf '%s\n' "$out" >&2
    fail "첨부 파일을 내려받지 못했다. 운영 모드 서버를 먼저 띄우세요: npm run build && npm start"
  fi
  STATUS=$out
  BODY="" # 본문은 파일로 저장됐다
  printf '     %-6s %-46s %s\n' GET "/api/posts/$post_id/attachments/$attachment_id" "$STATUS"
}

# header <헤더 이름> — 마지막 내려받기 응답의 헤더 값(줄바꿈·\r 제거).
header() {
  grep -i "^$1:" "$HEADERS" | tail -1 | sed -e "s/^[^:]*:[[:space:]]*//" -e 's/\r$//'
}

# expect_header <헤더 이름> <기대 값> <설명>
expect_header() {
  local got
  got=$(header "$1")
  [[ "$got" == "$2" ]] || fail "$3" "$1 = '$got' (기대한 값 '$2')"
  ok "$3"
}

# 첨부 응답 배열(`attachments`)의 개수 — 마지막 상세 응답에서 센다.
attach_count() {
  printf '%s' "$BODY" | node -e '
    let src = "";
    process.stdin.on("data", (d) => (src += d));
    process.stdin.on("end", () => process.stdout.write(String((JSON.parse(src).attachments || []).length)));
  '
}

# expect_content_disposition <기대한 파일 이름> <설명> — `filename*=UTF-8''…`를 디코딩해 비교한다(FR-ATT-05).
expect_content_disposition() {
  local disp got
  disp=$(header Content-Disposition)
  case "$disp" in
  attachment\;*) ;; *) fail "$2 — Content-Disposition에 attachment가 없다" "disposition = '$disp'" ;;
esac
  got=$(printf '%s' "$disp" | sed -n "s/.*filename\*=UTF-8''\([^;]*\).*/\1/p" | tr -d '\r\n' |
    node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)); process.stdin.on("end", () => process.stdout.write(decodeURIComponent(s)));')
  [[ "$got" == "$1" ]] || fail "$2" "filename* = '$got' (기대한 이름 '$1')"
  ok "$2"
}

# --- 스모크 흐름 -------------------------------------------------------------

step '0) 서버가 떠 있는지(운영 모드 화면 + API) — NFR-OPS-01'
req GET /api/health
expect 200 'GET /api/health가 200'
[[ $(printf '%s' "$BODY" | tr -d ' \n') == '{"ok":true}' ]] || fail 'health 본문이 {"ok":true}가 아니다'
ok '본문이 {"ok":true}'
req GET /
expect 200 '운영 모드 / 가 화면(index.html)을 준다'
grep -qi '<!doctype html' "$RESPONSE" || fail '응답이 HTML이 아니다' "$BODY"
ok '/ 응답이 HTML'
req GET /posts/1
expect 200 '화면 경로를 새로고침해도 화면을 준다(SPA 폴백)'

step '1) 비회원은 글을 쓸 수 없다 — 요구사항 §4, FR-PERM-01'
req POST /api/posts '{"categoryId":1,"title":"비회원 글","bodyMd":"본문"}'
expect 401 '비회원의 글쓰기는 로그인 필요(401 UNAUTHENTICATED)'
expect_json error.code UNAUTHENTICATED '오류 응답에 code가 있다(03-api §1)'

step '2) 다른 사이트에서 보낸 변경 요청은 거부한다 — NFR-SEC-03'
PROBE_EMAIL="probe-$(date +%s)-$$@smoke.invalid"
req POST /api/auth/login "{\"email\":\"${PROBE_EMAIL}\",\"password\":\"smoke-pass-1\"}" "$ORIGIN"
expect 401 '같은 출처의 로그인은 통과해서 자격 검증까지 간다(등록되지 않은 이메일이라 401)'
req POST /api/auth/login "{\"email\":\"${PROBE_EMAIL}\",\"password\":\"smoke-pass-1\"}" ""
expect 403 'Origin이 없는 변경 요청은 403'
req POST /api/auth/login "{\"email\":\"${PROBE_EMAIL}\",\"password\":\"smoke-pass-1\"}" 'http://evil.invalid'
expect 403 '다른 사이트에서 보낸 변경 요청은 403'

step '3) 가입 — FR-AUTH-01, FR-AUTH-04'
SUFFIX=$(date +%s)-$$
SMOKE_EMAIL="smoke-${SUFFIX}@smoke.invalid"
SMOKE_PASSWORD='smoke-pass-2026'
SMOKE_NAME="스모크회원-${SUFFIX}"
KW="스모크${SUFFIX}"
req GET /api/auth/me
expect 401 '가입 전에는 /api/auth/me가 401'
req POST /api/auth/signup "{\"email\":\"${SMOKE_EMAIL}\",\"password\":\"${SMOKE_PASSWORD}\",\"displayName\":\"${SMOKE_NAME}\"}"
expect 201 '가입 성공 201'
expect_json email "$SMOKE_EMAIL" '응답에 가입한 이메일이 있다'
grep -q 'sid' "$JAR" || fail '응답에 sid 쿠키가 없다'
ok 'sid 쿠키가 브라우저에 저장됐다'
grep -q '#HttpOnly_' "$JAR" || fail 'sid 쿠키가 HttpOnly가 아니다' "$(<"$JAR")"
ok 'sid 쿠키는 HttpOnly(스크립트로 읽을 수 없다) — NFR-SEC-02'
req GET /api/auth/me
expect 200 '가입한 바로 그 상태가 로그인 상태다(FR-AUTH-04)'
req POST /api/auth/signup "{\"email\":\"${SMOKE_EMAIL}\",\"password\":\"${SMOKE_PASSWORD}\",\"displayName\":\"${SMOKE_NAME}\"}"
expect 409 '같은 이메일(대소문자 무시)로 다시 가입할 수 없다(FR-AUTH-01)'
req POST /api/auth/signup "{\"email\":\"short-${SUFFIX}@smoke.invalid\",\"password\":\"7자\",\"displayName\":\"스\"}"
expect 400 '비밀번호 7자는 400(NFR-SEC-06)'
expect_json error.code VALIDATION_ERROR '오류에 code와 항목별 이유가 있다'
json error.details.0.path | grep -q 'password' || fail 'details에 비밀번호 항목이 없다' "$BODY"
ok '틀린 항목이 details.path로 알려진다(비밀번호)'

step '4) 로그아웃과 로그인 — FR-AUTH-03, FR-AUTH-02'
req POST /api/auth/logout
expect 204 '로그아웃 204'
req GET /api/auth/me
expect 401 '로그아웃하면 서버에서도 그 로그인 상태가 무효다(FR-AUTH-03)'
req POST /api/auth/login "{\"email\":\"${SMOKE_EMAIL}\",\"password\":\"${SMOKE_PASSWORD}\"}"
expect 200 '이메일·비밀번호로 로그인 200'
req GET /api/auth/me
expect 200 '로그인 상태가 쿠키로 유지된다(/api/auth/me 200)'
req POST /api/auth/login "{\"email\":\"${SMOKE_EMAIL}\",\"password\":\"틀린비밀번호\"}"
expect 401 '비밀번호를 틀리면 401'
WRONG_MSG=$(json error.message)
req POST /api/auth/login "{\"email\":\"nothing-${SUFFIX}@smoke.invalid\",\"password\":\"틀린비밀번호\"}"
expect 401 '등록되지 않은 이메일도 401'
[[ "$WRONG_MSG" == "$(json error.message)" ]] || fail 'FR-AUTH-02: 이메일이 없을 때와 비밀번호가 틀릴 때의 메시지가 다르다' "$WRONG_MSG"
ok '두 경우의 오류 문구가 같다(FR-AUTH-02)'

step '5) 카테고리 트리와 쓰기 권한 — FR-CAT-01, FR-CAT-07, FR-PERM-05'
req GET /api/categories
expect 200 '누구나 카테고리 트리를 본다(FR-CAT-01)'
PICKED=$(printf '%s' "$BODY" | node -e "$WRITE_ROLE_JS" user) || PICKED=''
[[ -n "$PICKED" ]] || fail '쓰기 권한이 회원인 카테고리가 없다. `npm run seed`로 기본 카테고리를 만들었다면 이상하다.' "$BODY"
CATEGORY_ID=${PICKED%%$'\t'*}
CATEGORY_NAME=${PICKED#*$'\t'}
ok "회원 글쓰기용 카테고리: ${CATEGORY_NAME}(id=${CATEGORY_ID})"
ADMIN_CATEGORY_ID=$(printf '%s' "$BODY" | node -e "$WRITE_ROLE_JS" admin | cut -f1)
[[ -n "$ADMIN_CATEGORY_ID" ]] || fail '쓰기 권한이 관리자 카테고리(기본 시드의 공지사항)가 없다' "$BODY"
req POST /api/posts "{\"categoryId\":${ADMIN_CATEGORY_ID},\"title\":\"공지에 글\",\"bodyMd\":\"본문\"}"
expect 403 '쓰기 권한이 관리자 카테고리에는 회원이 글을 쓸 수 없다(FR-PERM-05)'

step '6) 입력 검증 — FR-POST-07, NFR-SEC-06'
LONG_TITLE=$(node -e 'process.stdout.write("가".repeat(201))')
req POST /api/posts "{\"categoryId\":${CATEGORY_ID},\"title\":\"${LONG_TITLE}\",\"bodyMd\":\"본문\"}"
expect 400 '제목 201자는 400(FR-POST-07)'
json error.details.0.path | grep -q 'title' || fail 'details에 제목 항목이 없다' "$BODY"
ok '틀린 항목이 details.path로 알려진다(제목)'

step '7) 글 작성 — FR-POST-03, FR-POST-04'
req POST /api/posts "{\"categoryId\":${CATEGORY_ID},\"title\":\"${KW} 스모크 글\",\"bodyMd\":\"스모크 점검 본문입니다. ${KW} 단어를 본문 한가운데에 넣는다. FR-SRCH-06 발췌 확인용.\"}"
expect 201 '회원이 카테고리에 글을 쓴다(201)'
POST_ID=$(json id)
[[ "$POST_ID" =~ ^[0-9]+$ ]] || fail '응답에 글 id가 없다' "$BODY"
ok "글이 작성됐다(id=${POST_ID})"
expect_contains bodyMd "${KW}" '저장된 본문은 Markdown 원문 그대로(FR-POST-04)'

step '8) 검색으로 찾아지고 발췌에 보인다 — FR-SRCH-02, FR-SRCH-06, FR-POST-02'
req GET "/api/posts?q=$(urlencode "$KW")&size=50"
expect 200 '검색이 200으로 답한다'
TOTAL=$(json total)
[[ "$TOTAL" -ge 1 ]] || fail '방금 쓴 글이 검색되지 않는다(FR-SRCH-02)' "total=$TOTAL"
ok "검색 결과에 방금 쓴 글이 있다(total=${TOTAL})"
MATCH=$(printf '%s' "$BODY" | node -e '
let src = "";
process.stdin.on("data", (d) => (src += d));
process.stdin.on("end", () => {
  const page = JSON.parse(src);
  const hit = (page.items || []).find((i) => i.id === Number(process.argv[1]));
  if (!hit) process.exit(4);
  process.stdout.write(`${hit.title}\t${hit.excerpt ?? ""}`);
});
' "$POST_ID") || MATCH=''
[[ -n "$MATCH" ]] || fail '검색 결과 목록에 작성한 글 id가 없다' "$BODY"
ok '검색 결과 행에 그 글 id가 있다(제목·발췌와 함께)'
[[ "${MATCH#*$'\t'}" == *"$KW"* ]] || fail 'FR-SRCH-06: 발췌에 검색어가 없다' "${MATCH#*$'\t'}"
ok '발췌에 검색어가 들어 있다(FR-SRCH-06)'
req GET "/api/posts?categoryId=${CATEGORY_ID}&size=50"
expect 200 '카테고리로 거른 목록이 200으로 답한다(FR-POST-01)'
expect_id_in_list "$POST_ID" '목록에 방금 쓴 글이 있다(FR-POST-01)'
req GET "/api/posts/${POST_ID}"
expect 200 '누구나 글 상세를 본다(FR-POST-02)'
expect_json title "${KW} 스모크 글" '상세의 제목이 저장한 값과 같다'
expect_json author.displayName "$SMOKE_NAME" '상세에 작성자 표시 이름이 있다'

step '9) 삭제하고 나면 검색에서도 사라진다 — FR-PERM-03, FR-POST-06'
req DELETE "/api/posts/${POST_ID}"
expect 204 '소유자가 자기 글을 삭제한다(204)'
req GET "/api/posts/${POST_ID}"
expect 404 '삭제한 글의 상세는 보이지 않는다(FR-POST-06)'
req GET "/api/posts?q=$(urlencode "$KW")&size=50"
expect 200 '삭제한 뒤 검색이 200으로 답한다'
TOTAL=$(json total)
[[ "$TOTAL" == "0" ]] || fail 'FR-POST-06: 삭제한 글이 검색 결과에 남는다' "total=$TOTAL"
ok '삭제한 글은 검색 결과에 없다(FR-POST-06)'
req GET "/api/posts?categoryId=${CATEGORY_ID}&size=50"
expect_id_not_in_list "$POST_ID" '삭제한 글은 목록에도 없다(FR-POST-06)'
req GET "/api/posts/${POST_ID}"
expect 404 '같은 주소를 다시 열어도 없다'

step '10) 첨부 파일 올리기·내려받기·삭제 — FR-ATT-01~07, FR-PERM-01, NFR-SEC-03'
# 첨부 흐름은 새로 만든 글 하나에서 전부 본다: 형식·권한 → 올리기·상세 → 비회원 내려받기(헤더·바이트) → 삭제 → 삭제된 글의 내려받기.
req POST /api/posts "{\"categoryId\":${CATEGORY_ID},\"title\":\"${KW} 첨부 글\",\"bodyMd\":\"첨부 점검 본문입니다. ${KW} 단어를 본문에 넣는다.\"}"
expect 201 '첨부 점검용 글을 쓴다(201)'
ATT_POST_ID=$(json id)
[[ "$ATT_POST_ID" =~ ^[0-9]+$ ]] || fail '응답에 글 id가 없다' "$BODY"
ok "첨부 점검용 글(id=${ATT_POST_ID})"
req GET "/api/posts/${ATT_POST_ID}"
expect 200 '첨부를 달기 전의 글 상세'
ATT_UPDATED_BEFORE=$(json updatedAt)

# 올릴 파일: 한글과 공백이 들어간 이름(FR-ATT-05), 내용은 무작위 바이트(cmp가 뜻있게 된다).
ATT_NAME="스모크 첨부-${SUFFIX}.txt"
ATT_SRC="$ATT_DIR/$ATT_NAME"
{ printf '스모크 첨부 파일입니다. %s\n' "$KW"; head -c 512 /dev/urandom; } >"$ATT_SRC"
ATT_BYTES=$(wc -c <"$ATT_SRC" | tr -d ' ')
printf '실행 파일이 아닙니다.\n' >"$ATT_DIR/도구.exe"
: >"$ATT_DIR/빈-파일.txt"
printf '  (첨부 이름 %s / 올린 바이트 %sB)\n' "$ATT_NAME" "$ATT_BYTES"

# (10-가) 한도·허용 형식 값(03-api §9 7번). 화면은 이 값으로 안내 문구와 미리 검사를 만든다.
req GET /api/attachments/policy
expect 200 '첨부 한도·허용 형식은 누구나 본다(FR-ATT-03·FR-ATT-04)'
printf '%s' "$BODY" | node -e '
  let src = "";
  process.stdin.on("data", (d) => (src += d));
  process.stdin.on("end", () => {
    const p = JSON.parse(src);
    const want = ["pdf", "txt", "md", "csv", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "hwp", "hwpx", "png", "jpg", "jpeg", "gif", "webp", "zip", "7z"];
    const good = p.maxBytes > 0 && p.maxCount > 0 && Array.isArray(p.extensions) && want.every((e) => p.extensions.includes(e));
    process.exit(good ? 0 : 1);
  });
' || fail '정책 응답에 한도 값이나 허용 확장자 19개가 없다' "$BODY"
ok '정책 응답에 한도 값과 요구사항 FR-ATT-04의 허용 확장자 목록이 있다'

# (10-나) 요구사항 §4의 `첨부 파일 추가` 행과 입력 검사
upload_attachment "$ATT_POST_ID" '도구.exe' "$ATT_DIR/도구.exe"
expect 400 '목록 밖 확장자는 400이고 이유를 알려준다(FR-ATT-04)'
json error.details.0.path | grep -q 'filename' || fail 'details에 파일 이름 항목이 없다' "$BODY"
ok '틀린 항목이 details.path로 알려진다(파일 이름)'
upload_attachment "$ATT_POST_ID" '빈-파일.txt' "$ATT_DIR/빈-파일.txt"
expect 400 '0바이트 파일은 받지 않는다(FR-ATT-03)'
json error.details.0.path | grep -q 'file' || fail 'details에 본문(file) 항목이 없다' "$BODY"
ok '틀린 항목이 details.path로 알려진다(본문 file)'
upload_attachment "$ATT_POST_ID" "$ATT_NAME" "$ATT_SRC" anon
expect 401 '비회원은 첨부를 올릴 수 없다(요구사항 §4 첨부 파일 추가·삭제 행)'

# (10-다) 소유자가 올리고 상세에 이름·크기가 보인다. 글 수정일은 바뀌지 않는다(FR-ATT-01).
upload_attachment "$ATT_POST_ID" "$ATT_NAME" "$ATT_SRC"
expect 201 '소유자가 글에 파일을 올린다(FR-ATT-01, 201 Attachment)'
ATT_ID=$(json id)
[[ "$ATT_ID" =~ ^[0-9]+$ ]] || fail '응답에 첨부 id가 없다' "$BODY"
ok "첨부가 등록됐다(id=${ATT_ID})"
expect_json filename "$ATT_NAME" '응답의 파일 이름이 올린 이름과 같다'
expect_json sizeBytes "$ATT_BYTES" '저장된 크기가 올린 바이트 수와 같다(size_bytes)'
req GET "/api/posts/${ATT_POST_ID}"
expect 200 '첨부를 달은 뒤의 글 상세'
[[ $(attach_count) == "1" ]] || fail 'FR-ATT-01: 상세의 첨부 개수가 1개가 아니다' "attachments=$(attach_count)"
ok '상세 응답 attachments에 방금 올린 파일이 하나 있다(FR-ATT-01)'
expect_json attachments.0.filename "$ATT_NAME" '상세에 파일 이름이 있다(FR-ATT-05가 볼 값)'
expect_json attachments.0.sizeBytes "$ATT_BYTES" '상세에 파일 크기가 있다(FR-ATT-05가 볼 값)'
[[ "$(json updatedAt)" == "$ATT_UPDATED_BEFORE" ]] || fail 'FR-ATT-01: 첨부를 달았는데 글 수정일이 바뀌었다' "$ATT_UPDATED_BEFORE -> $(json updatedAt)"
ok '첨부를 달아도 글의 수정일은 그대로다(FR-ATT-01)'

# (10-라) 비회원 내려받기 — 요구사항 §4의 `첨부 파일 내려받기` 행은 다섯 칸 모두 O다.
download_attachment "$ATT_POST_ID" "$ATT_ID" "$ATT_DIR/got.bin" anon
expect 200 '비회원도 첨부 파일 내려받기는 할 수 있다(요구사항 §4 첨부 파일 내려받기 행)'
expect_header Content-Type application/octet-stream '본문 형식을 브라우저가 알아듣지 못하게 준다(FR-ATT-06)'
expect_header X-Content-Type-Options nosniff 'FR-ATT-06: MIME을 밀어넣지 않는다(nosniff)'
expect_content_disposition "$ATT_NAME" '내려받는 파일 이름이 올린 이름과 같다(FR-ATT-05의 filename*)'
if ! cmp "$ATT_SRC" "$ATT_DIR/got.bin"; then
  fail 'FR-ATT-05: 내려받은 파일이 올린 파일과 다르다' "$ATT_SRC($(wc -c <"$ATT_SRC")B) vs $ATT_DIR/got.bin($(wc -c <"$ATT_DIR/got.bin")B)"
fi
ok '내려받은 파일의 바이트가 올린 파일과 같다(cmp — FR-ATT-05)'

# (10-마) 첨부를 삭제하면 내려받을 수 없고(FR-ATT-02), 글을 삭제하면 남은 첨부도 내려받을 수 없다(FR-ATT-07).
req DELETE "/api/posts/${ATT_POST_ID}/attachments/${ATT_ID}"
expect 204 '소유자가 첨부를 삭제한다(FR-ATT-02, 204)'
req GET "/api/posts/${ATT_POST_ID}"
[[ $(attach_count) == "0" ]] || fail 'FR-ATT-02: 삭제한 첨부가 상세에 남는다' "attachments=$(attach_count)"
ok '삭제한 첨부는 상세 목록에서 사라진다(FR-ATT-02)'
download_attachment "$ATT_POST_ID" "$ATT_ID" "$ATT_DIR/deleted.bin" anon
expect 404 '삭제한 첨부(같은 id)는 내려받을 수 없다(FR-ATT-02)'
upload_attachment "$ATT_POST_ID" "$ATT_NAME" "$ATT_SRC"
expect 201 '같은 이름으로 다시 올린다(글과 함께 남기는 첨부)'
ATT_LIVE=1
ATT_LIVE_ID=$(json id)
[[ "$ATT_LIVE_ID" =~ ^[0-9]+$ ]] || fail '응답에 첨부 id가 없다' "$BODY"
req DELETE "/api/posts/${ATT_POST_ID}"
expect 204 '첨부가 있는 글을 삭제한다(FR-PERM-03)'
download_attachment "$ATT_POST_ID" "$ATT_LIVE_ID" "$ATT_DIR/gone.bin" anon
expect 404 '삭제한 글의 첨부는 내려받을 수 없다(FR-ATT-07)'

step '11) 마무리 로그아웃 — FR-AUTH-03'
req POST /api/auth/logout
expect 204 '마무리 로그아웃 204'
req GET /api/auth/me
expect 401 '로그아웃 뒤에는 서버에서도 그 쿠키로 아무것도 할 수 없다(FR-AUTH-03)'

printf '\n\033[32m스모크 통과\033[0m — %d개 확인 (%s)\n' "$TOTAL_CHECKS" "$BASE_URL"
printf '만든 데이터: 회원 %s(표시 이름 %s), 삭제한 글 2개(id=%s, 첨부 글 id=%s)과 그 중 남아 있는 첨부 행 %s개. 화면에서 쓰는 API에 회원 삭제가 없으므로 개발 DB에 남는다.\n' "$SMOKE_EMAIL" "$SMOKE_NAME" "$POST_ID" "$ATT_POST_ID" "${ATT_LIVE:-0}"
printf '지우려면 (글이 먼저, 001_init.sql의 author_id RESTRICT. 002_attachments.sql의 post_id는 CASCADE라 첨부 행은 같이 지워진다):\n'
printf '  psql -d board -c "delete from posts where author_id = (select id from users where email = %s)" -c "delete from users where email = %s"\n' "'$SMOKE_EMAIL'" "'$SMOKE_EMAIL'"
