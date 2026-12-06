#!/usr/bin/env bash
# WBS-2.5 실행 확인: 스키마 파일(03-data-model.sql)을 테스트 데이터베이스에 적용하고 제약·값 형태·인덱스 경로를 실제로 실행해서 확인한다.
# 테스트 데이터베이스는 work-order §5에 따라 직접 만든다(board_wbs25_check). 접속 값은 환경 변수에서 읽는다 — 이 파일에 비밀번호 값이 없다(AGENTS 규칙).
# 실행: bash tools/check-data-model.sh   (통과 exit 0 / 실패 exit 1)
set -u
db="${DMCHECK_DB:-board_wbs25_check}"
sql="docs/design/03-data-model.sql"
[ -f "$sql" ] || { echo "실행 파일 없음: $sql"; exit 1; }
fail=0
dropdb --if-exists "$db" >/dev/null
createdb "$db" || { echo "테스트 데이터베이스 실패: $db"; exit 1; }
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$sql" || { echo "스키마 적용 실패"; exit 1; }
echo "스키마 적용: $db / 테이블 5개 + 트리거 3개 + deferrable 제약 2개"

q() { psql -qt -v ON_ERROR_STOP=1 -d "$db" -c "$1" 2>&1; }
err() { out=$(q "$1" | head -1); if grep -qi "ERROR" <<< "$out"; then echo " 거부 | ${out#ERROR: } | $2"; else echo " 실패(거부되지 않음) | $out | $2"; fail=1; fi; }
ok()  { out=$(q "$1" | head -1); if grep -qi "ERROR" <<< "$out"; then echo " 실패 | $out | $2"; fail=1; else echo " 통과 | ${out:-실행 통과} | $2"; fi; }
plan() { out=$(q "$1"); hit=$(echo "$out" | grep -oE "$2" | head -1); echo " $3 | ${hit:-경로 없음} | $(echo "$out" | head -2 | tr '\n' ' ')"; }

echo "--- 확인 컬럼(psql -c \"\\d\"로 보는 값) ---"
for c in created_at deleted_at role status; do
  hit=$(q "SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='$c' ORDER BY 1")
  if [ -n "$hit" ]; then echo " $c -> $(echo $hit | tr '\n' ' ')"; else echo " 실패: 컬럼 없음 $c"; fail=1; fi
done
echo " session 컬럼: $(q "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='session' ORDER BY 1" | tr '\n' ' ') — 입력 원문 형태 컬럼이 없다(NFR-SEC-02)"

echo "--- 확인 기준 데이터(인덱스 경로를 보기 위한 픽스처 포함) ---"
psql -q -v ON_ERROR_STOP=1 -d "$db" <<'SQL'
INSERT INTO member(id,email,display_name,password_hash,role,status) OVERRIDING SYSTEM VALUE VALUES
 (1,'Admin@Example.com','관리자','scrypt$v1$16384$8$1$c2FsdGNhbHRzMTIzNDU2Nw$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY','admin','active'),
 (2,'second@example.com','두 번째 관리자','scrypt$v1$16384$8$1$c2FsdGNhbHRzMTIzNDU2Nw$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY','admin','active'),
 (3,'plain-member@example.com','일반 회원','scrypt$v1$16384$8$1$c2FsdGNhbHRzMTIzNDU2Nw$YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXoxMjM0NTY','member','active');
INSERT INTO category(id,name,parent_id,sort_order,min_role) OVERRIDING SYSTEM VALUE VALUES
 (10,'공지사항',NULL,1,'admin'),(11,'자유게시판',NULL,2,'member'),(12,'질문답변',NULL,3,'member'),(20,'프론트엔드',12,1,'member');
INSERT INTO post(id,category_id,author_id,title,body_markdown,search_title,search_text) OVERRIDING SYSTEM VALUE VALUES
 (100,10,1,'제목','본문 **강조** `(code)` [링크](https://example.com) #검색어','검색어','검색어 본문 강조 code 링크 httpsexamplecom'),
 (101,20,1,'특수문자 검색','%가 내용으로 있고 ( ) * 기호는 준비 값에서 빠진다','특수문자','특수문자 %가 내용으로 있고 가 들어 있다');
INSERT INTO login_attempt(id,email,origin,result) OVERRIDING SYSTEM VALUE VALUES (1,'admin@example.com','127.0.0.1','failure');
INSERT INTO post(id,category_id,author_id,title,body_markdown,search_title,search_text) OVERRIDING SYSTEM VALUE
 SELECT 102+i,12,1,'글'||i,'본문 내용'||i,'글'||i,'본문 내용'||i || CASE WHEN i%200=0 THEN ' 프론트엔드 데이터베이스 서버' ELSE '' END FROM generate_series(1,9900) i;
ANALYZE post;
SQL
echo " 행 수: post $(q 'SELECT count(*) FROM post') / login_attempt $(q 'SELECT count(*) FROM login_attempt')"

echo "--- 제약 확인 ---"
err "INSERT INTO category(name,parent_id,sort_order,min_role) VALUES ('하위하위',20,9,'member');" "FR-CAT-02 계층 2단계. CHECK는 다른 행을 볼 수 없어 트리거로 실행"
err "INSERT INTO category(name,parent_id,sort_order,min_role) VALUES ('프론트엔드',12,9,'member');" "FR-CAT-02·03 같은 상위 이름 중복(FR-CAT-03은 같은 규칙)"
err "INSERT INTO category(name,parent_id,sort_order,min_role) VALUES ('공지사항',NULL,4,'member');" "최상위도 같은 범위로 계산(order_scope=0 → NULL 겹침 문제 없음)"
err "INSERT INTO member(email,display_name,password_hash) VALUES ('admin@example.com','세 번째','scrypt\$v1\$16384\$8\$1\$a\$b');" "FR-AUTH-01 대소문자 무시 중복. 저장 값은 입력 그대로(잘라내기 없음)"
err "INSERT INTO member(email,display_name,password_hash) VALUES ('x@e.com','이름','plain-text-secret');" "NFR-SEC-01 저장 형식. 정규화 컬럼이 없다"
err "INSERT INTO post(category_id,author_id,title,body_markdown) VALUES (10,1,'제목','   ');" "FR-POST-07 앞뒤 공백만 있는 값은 빈 값"
err "INSERT INTO post(category_id,author_id,title,body_markdown) VALUES (10,1,'제목',repeat('가',100001));" "FR-POST-07 본문 길이 한도. Markdown 원문 보존(FR-POST-04)"
err "DELETE FROM category WHERE id=10;" "FR-CAT-05 글(삭제한 글 포함)이 있는 카테고리는 삭제 거부(FR-POST-06 보존)"
ok  "UPDATE member SET role='member' WHERE id=1;" "FR-ADM-04 다른 활성 관리자가 있으면 강등 허용. 적용 시점은 다음 요청(FR-ADM-02 → WBS-2.8)"
err "UPDATE member SET status='inactive' WHERE id=2;" "FR-ADM-04 마지막 활성 관리자 비활성화 거부(저장소 마지막 층. 기준 판정과 항목별 이유는 S3/R)"
ok  "UPDATE member SET status='inactive' WHERE id=3;" "FR-ADM-04 방어는 활성 관리자 행 하나. 역할이 회원인 행은 수 판정 대상이 아니다(WBS-2.9 교정. FR-ADM-03 즉시 무효는 다른 계산)"
ok  "INSERT INTO session(token_hash,member_id,expires_at) VALUES (repeat('a',64),2,now()+interval '7 days');" "NFR-SEC-02 요약 값만 저장. FR-AUTH-04 7일 = 만들 때 정한 고정 경계"
ok  "UPDATE post SET title='바꾼 제목', updated_at=now() WHERE id=100;" "FR-POST-05 수정일 갱신. 저장 값이 NULL이면 수정하지 않은 값(FR-POST-02 표시 기준)"
err "UPDATE post SET author_id=2 WHERE id=100;" "FR-PERM-04 작성자 불변. 전체 불변 필드 기준은 커밋 단위에서 확인한다(WBS-2.6)"
ok  "UPDATE post SET category_id=11 WHERE id=100;" "FR-PERM-04 재분류는 category_id 한 값만"
echo " 재분류 후 수정일: $(q 'SELECT updated_at FROM post WHERE id=100')"
ok  "UPDATE post SET deleted_at=now() WHERE id=100;" "FR-POST-06 레코드 보존(DELETE 실행이 없다). 제외 기준 = deleted_at"
echo " 보존 $(q 'SELECT count(*) FROM post WHERE id=100') / 확인 범위에서 제외 $(q "SELECT count(*) FROM post WHERE id=100 AND deleted_at IS NULL")건"
ok  "BEGIN; UPDATE category SET sort_order=4 WHERE id=11; UPDATE category SET sort_order=1 WHERE id=10; COMMIT;" "FR-CAT-04 순서 교환을 한 커밋 끝에서 확인(deferrable)"
echo " 순서: $(q "SELECT id||'='||sort_order FROM category WHERE order_scope=0 ORDER BY sort_order" | tr '\n' ' ')"

echo "--- 값은 질의 문법이 아니다(NFR-SEC-05, FR-SRCH-08) ---"
out=$(psql -qt -d "$db" <<'SQL'
PREPARE s(text) AS SELECT strpos(search_text, $1) AS hit FROM post WHERE id=101;
EXECUTE s('%'' OR 1=1 --');
SELECT strpos(search_text,'%') AS percent_kept_as_content FROM post WHERE id=101;
SELECT (search_text LIKE '%\%%' ESCAPE '\') = (strpos(search_text,'%')>0) AS escaped_like_equals_strpos FROM post WHERE id=101;
SELECT strpos(body_markdown,'**') AS raw_keeps_symbols, strpos(search_text,'**') AS prepared_excludes_symbols FROM post WHERE id=100;
SQL
)
echo "$out" | sed 's/^/ /'
if grep -qi "ERROR" <<< "$out"; then echo " 실패: 위 실행에서 오류"; fail=1; fi

echo "--- 확인 질의 경로와 시간(NFR-PERF-01. 1만 건 기준 확인 실행은 WBS-2.11 home) ---"
esc="ESCAPE '\\'"
echo " 검색은 준비 값 열을 확인 질의로 읽는다(통과 필터 인덱스를 두지 않는다 — 결정 기록):"
for w in 데이터 서버; do
  out=$(q "EXPLAIN (ANALYZE, COSTS OFF) SELECT id FROM post WHERE deleted_at IS NULL AND search_text LIKE '%${w}%' ${esc} LIMIT 20")
  echo " $w: $(echo "$out" | grep -oE 'Scan on [a-z_]+|Execution Time: [0-9.]+ ms' | tr '\n' ' ')"
done
out=$(q "SET enable_seqscan=off; EXPLAIN (COSTS OFF) SELECT id FROM post WHERE deleted_at IS NULL AND (category_id=12 OR category_id IN (SELECT id FROM category WHERE parent_id=12)) ORDER BY created_at DESC LIMIT 20")
echo " 목록 페이지 20(FR-POST-01): $(echo "$out" | grep -oE 'post_list_idx|post_category_parent_idx' | tr '\n' ' ') | $(echo "$out" | head -2 | tr '\n' ' ')"
echo " 시도 판정 경로(FR-AUTH-05 rolling 창): $(q "SET enable_seqscan=off; EXPLAIN (COSTS OFF) SELECT count(*) FROM login_attempt WHERE lower(email)=lower('Admin@Example.com') AND result='failure' AND attempted_at >= now()-interval '15 minutes'")"
echo " KST 경계(FR-SRCH-04 · NFR-UX-01): $(q "SELECT (date '2026-10-01') AT TIME ZONE 'Asia/Seoul', ((date '2026-10-24')+1) AT TIME ZONE 'Asia/Seoul'")"
echo " 준비 값 캐시 확인: $(q 'SELECT count(*) FROM post WHERE search_text IS NULL')건. 준비 규칙 자체는 WBS-2.10 home. 저장 위치는 post 열"
echo " 같은 결과(LIKE escaped = strpos): $(q "SELECT (SELECT count(*) FROM post WHERE deleted_at IS NULL AND search_text LIKE '%프론트엔드%' ESCAPE '\') = (SELECT count(*) FROM post WHERE deleted_at IS NULL AND strpos(search_text,'프론트엔드')>0)")"

echo
if [ "$fail" -eq 0 ]; then echo "통과"; else echo "실패"; fi
exit $fail
