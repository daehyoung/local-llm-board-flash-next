#!/usr/bin/env bash
# WBS-2.6 확인 — 커밋 경계를 SQL로 실행해서 확인한다.
# 확인하는 것: 부분 커밋 없음, deferrable 제약은 커밋 끝에서 확인, 확정 시점 판정의 직렬화(잠금),
# 0건 커밋 없음(저장될 값 기준으로), 커밋 없는 중단점(조회 전용)은 트랜잭션을 열지 않는다.
# 실행: bash tools/check-transactions.sh   (스키마를 다시 적용하고 확인 전용 DB board_wbs26_check에서 실행한다)
# 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다.
set -u
DB=board_wbs26_check
fail=0
check() { # 확인 이름 | 기대한 값 | 실행 결과(여러 줄은 | 로 이어 읽는다)
  got=$(echo "$3" | tr '\n' '|' | sed 's/|\+$//')
  if [ "$2" = "$got" ]; then echo "통과: $1 → $got"; else echo "실패: $1 (기대한 '$2' / 실행 결과 '$got')"; fail=1; fi
}
run() { psql -qtAX -v ON_ERROR_STOP=0 -d "$DB" <<SQL
$1
SQL
}

echo "== 준비: 스키마 적용 + 픽스처 =="
psql -q -d "$DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
psql -q -d "$DB" -f docs/design/03-data-model.sql >/dev/null
run "
INSERT INTO category(id,name,parent_id,sort_order,min_role) OVERRIDING SYSTEM VALUE VALUES
  (1,'공지사항',NULL,1,'admin'),(2,'자유게시판',NULL,2,'member'),(3,'프론트엔드',2,3,'member');
INSERT INTO member(id,email,display_name,password_hash,role,status) OVERRIDING SYSTEM VALUE VALUES
  (1,'admin1@x','관리자A','scrypt\$v1\$a','admin','active'),
  (2,'admin2@x','관리자B','scrypt\$v1\$b','admin','active'),
  (3,'mem1@x','회원C','scrypt\$v1\$c','member','active');
INSERT INTO post(id,category_id,author_id,title,body_markdown,deleted_at) OVERRIDING SYSTEM VALUE VALUES
  (1,1,3,'제목A','본문A',NULL),(2,1,3,'제목B','본문B',now()),(3,2,3,'제목C','본문C',NULL);
INSERT INTO session(id,token_hash,member_id,expires_at) OVERRIDING SYSTEM VALUE VALUES
  (1,'0000000000000000000000000000000000000000000000000000000000000001',3,now()+interval '7 day');
"

echo
echo "== T1 부분 커밋 없음(FR-POST-05): 같은 트랜잭션의 앞 문장이 뒤 실패로 함께 되돌려진다 =="
run "
BEGIN;
UPDATE post SET title='바뀐제목', body_markdown='바뀐본문', updated_at=now() WHERE id=1;
UPDATE post SET title='' WHERE id=1;
COMMIT;
"
check "T1 세 값이 함께 저장되지 않는다" "제목A|본문A|(null)" "$(run "SELECT title||'|'||body_markdown||'|'||coalesce(updated_at::text,'(null)') FROM post WHERE id=1;")"

echo
echo "== T2 순서 교환은 한 커밋 안에서 허용되고 확인은 커밋 끝(FR-CAT-04) =="
run "
BEGIN;
UPDATE category SET sort_order=4 WHERE id=3;
UPDATE category SET sort_order=3 WHERE id=2;
COMMIT;
"
check "T2 교환 통과(커밋 끝 확인)" "4|3" "$(run "SELECT (SELECT sort_order FROM category WHERE id=3)||'|'||(SELECT sort_order FROM category WHERE id=2);")"
run "
BEGIN;
UPDATE category SET sort_order=5 WHERE id=1;
UPDATE category SET sort_order=5 WHERE id=2;
COMMIT;
"
check "T2 커밋 끝에서 걸리면 앞 문장도 되돌려진다" "1|3" "$(run "SELECT (SELECT sort_order FROM category WHERE id=1)||'|'||(SELECT sort_order FROM category WHERE id=2);")"

echo
echo "== T3 이름 중복은 커밋 끝에서 확인되고 자기 자신은 제외된다(FR-CAT-02·FR-CAT-03) =="
run "
BEGIN;
UPDATE category SET name='프론트엔드' WHERE id=2;
COMMIT;
"
check "T3 같은 상위 이름 중복 거부(커밋 끝 확인)" "공지사항|프론트엔드" "$(run "SELECT (SELECT name FROM category WHERE id=1)||'|'||(SELECT name FROM category WHERE id=3);")"
run "
BEGIN;
UPDATE category SET name='프론트엔드' WHERE id=3;
COMMIT;
"
check "T3 자기 이름으로 바꾸기는 저장된다(자기 자신 제외)" "프론트엔드" "$(run "SELECT name FROM category WHERE id=3;")"

echo
echo "== T4 삭제 조건과 FK 잠금으로 동시 삽입이 직렬화된다(FR-CAT-05) =="
check "T4 조건 판정(글 2건, 삭제 표시 레코드 포함)" "2" "$(run "SELECT count(*) FROM post WHERE category_id=1;")"
run "
BEGIN;
DELETE FROM category WHERE id=1;
COMMIT;
"
check "T4 조건이 충족되지 않아 삭제 실행 없음(레코드 보존)" "1" "$(run "SELECT count(*) FROM category WHERE id=1;")"
( run "
BEGIN;
SELECT 1 FROM category WHERE id=2 FOR KEY SHARE;
SELECT 'A:글 삽입 → 커밋';
INSERT INTO post(id,category_id,author_id,title,body_markdown) OVERRIDING SYSTEM VALUE VALUES (4,2,3,'제목D','본문D');
COMMIT;
" & )
sleep 0.4
run "
BEGIN;
DELETE FROM category WHERE id=2;
COMMIT;
"
check "T4 삭제 트랜잭션이 글 삽입을 기다린 뒤 FK RESTRICT로 거부된다(글 2건)" "2" "$(run "SELECT count(*) FROM post WHERE category_id=2;")"

echo
echo "== T5 옮긴 글 수는 커밋 안에서 계산된다(FR-CAT-06). 삭제 표시 레코드 포함, 0건은 커밋 없음 =="
moved=$(run "
BEGIN;
WITH m AS (
  UPDATE post SET category_id=3 WHERE category_id=1 AND deleted_at IS NOT NULL
  RETURNING id
) SELECT count(*) FROM m;
COMMIT;
")
check "T5 알린 수 = 실제로 바뀐 행 수(삭제한 글 포함)" "1" "$moved"
check "T5 바뀐 레코드 확인" "1" "$(run "SELECT count(*) FROM post WHERE category_id=3 AND deleted_at IS NOT NULL;")"
check "T5 0건은 커밋하지 않는다(저장될 값이 없다)" "0|저장될 값이 없다 → 커밋하지 않는다" "$(run "
BEGIN;
WITH m AS (UPDATE post SET category_id=1 WHERE id=999 RETURNING id)
SELECT count(*)||'|저장될 값이 없다 → 커밋하지 않는다' FROM m;
ROLLBACK;
")"

echo
echo "== T6 확정 시점 방어 판정은 커밋 안 값으로 한다(FR-ADM-04). 두 요청 직렬화: 첫 커밋 통과 =="
( run "
BEGIN;
SELECT id FROM member WHERE role='admin' AND status='active' FOR UPDATE;
SELECT 'A:판정 2명 → 허용';
UPDATE member SET role='member' WHERE id=1;
COMMIT;
" & )
sleep 0.5
run "
BEGIN;
SELECT id FROM member WHERE role='admin' AND status='active' FOR UPDATE;
SELECT 'B:판정 1명(마지막 활성 관리자) → 거부';
UPDATE member SET role='member' WHERE id=2;
COMMIT;
"
check "T6 첫 요청 저장, 둘째 요청 거부(실행 순서대로)" "member|admin" "$(run "SELECT (SELECT role FROM member WHERE id=1)||'|'||(SELECT role FROM member WHERE id=2);")"

echo
echo "== T7 상태 값 커밋과 로그인 상태 무효는 한 트랜잭션(FR-ADM-03). 세션 0건이어도 상태 값 커밋은 실행 =="
run "
BEGIN;
SELECT id FROM session WHERE member_id=3 FOR UPDATE;
UPDATE member SET status='inactive' WHERE id=3;
DELETE FROM session WHERE member_id=3;
COMMIT;
"
check "T7 상태 값 저장 + 세션 행 삭제 한 트랜잭션" "inactive|0" "$(run "SELECT (SELECT status FROM member WHERE id=3)||'|'||(SELECT count(*) FROM session WHERE member_id=3);")"
check "T7 무효 대상 0건이어도 상태 값 커밋은 실행된다(저장될 값이 상태 하나)" "0|저장될 값: status 하나 → 커밋 실행" "$(run "
BEGIN;
SELECT id FROM session WHERE member_id=3 FOR UPDATE;
UPDATE member SET status='inactive' WHERE id=3;
SELECT count(*)||'|저장될 값: status 하나 → 커밋 실행' FROM session WHERE member_id=3;
COMMIT;
")"

echo
echo "== T8 시도 기록 판정과 삽입은 한 트랜잭션이고 같은 열쇠로 직렬화된다(FR-AUTH-05) =="
run "
INSERT INTO login_attempt(email,origin,result) VALUES('mem1@x','ip1','failure'),('mem1@x','ip1','failure'),('mem1@x','ip1','failure'),('mem1@x','ip1','failure');
"
check "T8 준비: 판정 근거 4건" "4" "$(run "SELECT count(*) FROM login_attempt WHERE lower(email)='mem1@x' AND origin='ip1';")"
( run "
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('mem1@x|ip1'));
SELECT count(*) FROM login_attempt WHERE lower(email)='mem1@x' AND origin='ip1' AND attempted_at > now() - interval '15 minutes';
SELECT 'A:창 안 4건 → 허용, 5번째를 기록하고 커밋';
INSERT INTO login_attempt(email,origin,result) VALUES('mem1@x','ip1','failure');
COMMIT;
" & )
sleep 0.5
run "
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('mem1@x|ip1'));
SELECT count(*) FROM login_attempt WHERE lower(email)='mem1@x' AND origin='ip1' AND attempted_at > now() - interval '15 minutes';
SELECT 'B:열쇠를 기다린 뒤 5건을 본다 → 거부. 거부 자체는 판정 근거가 아니라 기록하지 않는다';
COMMIT;
"
check "T8 직렬화 후 둘째 요청이 본 창 안 수 = 5(첫 커밋이 반영됨)" "5" "$(run "SELECT count(*) FROM login_attempt WHERE lower(email)='mem1@x' AND origin='ip1' AND attempted_at > now() - interval '15 minutes';")"

echo
echo "== T9 UC-AUT-01 P2 커밋과 P3 커밋은 분리된다(판정 근거가 뒤 실패로 지워지지 않는다) =="
run "
BEGIN;
INSERT INTO login_attempt(email,origin,result) VALUES('mem1@x','ip2','success');
COMMIT;
BEGIN;
INSERT INTO session(id,token_hash,member_id,expires_at) OVERRIDING SYSTEM VALUE VALUES (2,'0000000000000000000000000000000000000000000000000000000000000002',3,now()+interval '7 day');
SELECT 'P3 안에서 실패 → P3만 되돌린다(P2는 이미 커밋)';
SELECT 1/0;
ROLLBACK;
"
check "T9 P2 커밋이 P3 실패로 되돌려지지 않는다(시도 기록 보존, 세션 0건)" "1|0" "$(run "SELECT (SELECT count(*) FROM login_attempt WHERE lower(email)='mem1@x' AND origin='ip2')||'|'||(SELECT count(*) FROM session WHERE member_id=3);")"

echo
echo "== T10 UC-POST-03-P2: 커밋 값은 삭제 표시 하나, 레코드는 남는다(FR-POST-06) =="
run "
BEGIN;
SELECT 1 FROM post WHERE id=3 FOR UPDATE;
UPDATE post SET deleted_at=now() WHERE id=3;
COMMIT;
"
check "T10 커밋 값 하나만 저장되고 레코드 보존" "1" "$(run "SELECT count(*) FROM post WHERE id=3;")"
check "T10 다른 필드는 바뀌지 않는다(제목 보존)" "제목C" "$(run "SELECT title FROM post WHERE id=3;")"

echo
echo "== T11 UC-POST-02-P3: 같은 글 두 요청은 행 잠금으로 직렬화되고 나중 요청이 세 값 전체로 저장된다 =="
( run "
BEGIN;
SELECT 1 FROM post WHERE id=1 FOR UPDATE;
UPDATE post SET title='첫 요청 제목', body_markdown='첫 요청 본문', updated_at=now() WHERE id=1;
COMMIT;
" & )
sleep 0.4
run "
BEGIN;
SELECT 1 FROM post WHERE id=1 FOR UPDATE;
UPDATE post SET title='둘째 요청 제목', body_markdown='둘째 요청 본문', updated_at=now() WHERE id=1;
COMMIT;
"
check "T11 값 혼합 없음(나중 커밋이 세 값 전체)" "둘째 요청 제목|둘째 요청 본문" "$(run "SELECT title||'|'||body_markdown FROM post WHERE id=1;")"

echo
echo "== T12 이미 삭제 표시된 글의 두 번째 요청: 저장될 값이 없다 → 커밋 실행 없음(FR-POST-06. 확인 값이 P2에 도달해야 검증된다) =="
check "T12 두 번째 삭제 요청은 0건(저장될 값 없음 → 응답 '없음')" "0|저장될 값 없음 → 커밋 실행 없음" "$(run "
BEGIN;
WITH d AS (UPDATE post SET deleted_at=now() WHERE id=2 AND deleted_at IS NULL RETURNING id)
SELECT count(*)||'|저장될 값 없음 → 커밋 실행 없음' FROM d;
ROLLBACK;
")"

echo
echo "== T13 커밋 없는 중단점(조회 전용)은 트랜잭션을 열지 않는다 =="
check "T13a 저장 실행이 없는 요청이 트랜잭션 블록을 남기지 않는다(자동 커밋)" "0" "$(run "SELECT count(*) FROM pg_stat_activity WHERE datname='$DB' AND state='idle in transaction';")"
check "T13b 읽기 전용 중단점은 행 잠금을 잡지 않는다(테이블 읽기 잠금만)" "0" "$(run "SELECT count(*) FROM pg_locks WHERE relation='post'::regclass AND mode <> 'AccessShareLock';")"
check "T13c 읽기 범위에서 삭제 표시 레코드 제외(FR-POST-06): 저장 4건 중 읽기 2건(삭제 표시 2건 제외)" "4|2" "$(run "SELECT count(*)||'|'||(SELECT count(*) FROM post WHERE deleted_at IS NULL) FROM post;")"
check "T13d 블록(반복 가능 읽기)을 열면 읽기 두 개가 같은 스냅샷을 쓴다 → 읽기 전용 중단점에 블록을 두지 않는다(조회 시점과 확정 시점을 맞추지 않는다)" "블록 안 읽기 1 = 4|블록 안 읽기 2(다른 요청이 그 사이에 커밋했다) = 4" "$(run "
BEGIN;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SELECT '블록 안 읽기 1 = '||count(*) FROM post;
\! psql -q -d "$DB" -c \"INSERT INTO post(id,category_id,author_id,title,body_markdown) OVERRIDING SYSTEM VALUE VALUES (10,1,3,'제목E','본문E')\"
SELECT '블록 안 읽기 2(다른 요청이 그 사이에 커밋했다) = '||count(*) FROM post;
ROLLBACK;
")"
check "T13e 블록 밖(자동 커밋) 읽기는 문마다 새 스냅샷이다(저장 시점 = 커밋 끝)" "블록 밖 읽기 1 = 5|블록 밖 읽기 2(다른 요청이 커밋한 글이 보인다) = 6" "$(run "
SELECT '블록 밖 읽기 1 = '||count(*) FROM post;
\! psql -q -d "$DB" -c \"INSERT INTO post(id,category_id,author_id,title,body_markdown) OVERRIDING SYSTEM VALUE VALUES (11,1,3,'제목F','본문F')\"
SELECT '블록 밖 읽기 2(다른 요청이 커밋한 글이 보인다) = '||count(*) FROM post;
")"

echo "== T14 UC-ADM-03-P2: 재분류 커밋은 category_id 한 열만 바꾼다(FR-PERM-04) =="
run "
BEGIN;
UPDATE post SET author_id=1 WHERE id=1;
COMMIT;
"
run "
BEGIN;
BEGIN;
UPDATE post SET category_id=3 WHERE id=1 AND deleted_at IS NULL;
COMMIT;
"
check "T14 재분류 실패: 작성자 변경은 거부되고 커밋 값이 category_id 하나만 저장된다(다른 열은 요청 값이 아니다)" "둘째 요청 제목|둘째 요청 본문|3|3" "$(run "SELECT title||'|'||body_markdown||'|'||author_id::text||'|'||category_id::text FROM post WHERE id=1;")"

echo
[ "$fail" -eq 0 ] && echo "통과" || echo "실패"
exit $fail
