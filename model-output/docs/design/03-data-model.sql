-- WBS-2.5 산출물 — 데이터 모델 스키마(확인 실행용 파일)
-- 문서 기준: docs/design/03-data-model.md. 이 파일은 그 문서의 결정으로 만든 실행 가능한 스키마다.
-- 실행(2026-10-24 확인): createdb board_wbs25_check && psql -d board_wbs25_check -f docs/design/03-data-model.sql -c "\d"
-- 접속 값(PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)은 환경 변수에서 읽는다. 이 파일에 비밀번호 값을 적지 않는다(AGENTS 규칙, FR-ADM-05 결정).
-- 초기 카테고리 값(FR-CAT-07)과 첫 관리자(FR-ADM-05)는 이 파일에 INSERT로 두지 않는다: 값의 기준은 S4·S8 계약이고 실행은 P4 설치 실행이다(결정 기록).
\set ON_ERROR_STOP on

-- S1 회원(협업 문서 §1 · 아키텍처 §4). NFR-SEC-01: 되돌릴 수 없는 느린 해시 + 값별 솔트. 원문은 어디에도 남기지 않는다.
CREATE TABLE member (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 100),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 30 AND btrim(display_name) <> ''),
  password_hash text NOT NULL CHECK (password_hash LIKE 'scrypt$v1$%'),
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- FR-AUTH-01: 대소문자를 무시한 중복 판정. 저장 값은 입력 그대로(잘라내기가 없다) → lower()로 판정한다.
CREATE UNIQUE INDEX member_email_lower_key ON member (lower(email));

-- S4 카테고리. 2단계 트리, 같은 상위 안 이름과 순서, 카테고리별 최소 권한(FR-PERM-05).
-- 같은 상위 범위를 NULL로 두지 않고 범위 키 생성 열로 둔다(NULL 겹침 문제와 한 커밋 안 순서 교환을 같이 해결한다 — 결정 기록).
CREATE TABLE category (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  parent_id bigint REFERENCES category(id) ON DELETE RESTRICT,
  sort_order int NOT NULL CHECK (sort_order >= 1),
  min_role text NOT NULL DEFAULT 'member' CHECK (min_role IN ('member','admin')),
  order_scope bigint GENERATED ALWAYS AS (COALESCE(parent_id, 0)) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE category ADD CONSTRAINT category_name_key UNIQUE (order_scope, name) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE category ADD CONSTRAINT category_order_key UNIQUE (order_scope, sort_order) DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION category_depth2() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    IF EXISTS (SELECT 1 FROM category p WHERE p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
      RAISE EXCEPTION '카테고리 계층은 2단계까지다(FR-CAT-02): %', NEW.name;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER category_depth2 BEFORE INSERT OR UPDATE ON category FOR EACH ROW EXECUTE FUNCTION category_depth2();

-- S5 게시글. Markdown 원문(FR-POST-04), 검색 준비 값(S6 책임 — WBS-2.10), 삭제 표시로 보존(FR-POST-06).
CREATE TABLE post (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id bigint NOT NULL REFERENCES category(id) ON DELETE RESTRICT,
  author_id bigint NOT NULL REFERENCES member(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND btrim(title) <> ''),
  body_markdown text NOT NULL CHECK (char_length(body_markdown) BETWEEN 1 AND 100000 AND btrim(body_markdown) <> ''),
  search_title text,
  search_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  deleted_at timestamptz
);

CREATE FUNCTION post_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.author_id <> OLD.author_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION '글 레코드 불변 필드(author_id, created_at)을 바꾸었다(FR-PERM-04)';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER post_immutable BEFORE UPDATE ON post FOR EACH ROW EXECUTE FUNCTION post_immutable();

-- FR-ADM-04: 활성 관리자가 한 명도 남지 않는 변경을 막는 마지막 층. 판정 기준과 항목별 이유(NFR-SEC-06)의 기준은 S3/WBS-2.8에 남는다.
CREATE FUNCTION guard_last_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- WBS-2.9 교정(2026-10-24): 방어 대상은 활성 관리자 행 하나. 역할이 관리자가 아닌 행은 수 판정 대상이 아니다(FR-ADM-04는 '활성 관리자' 수).
  IF OLD.role <> 'admin' THEN RETURN NEW; END IF;
  IF NEW.role = 'admin' AND NEW.status = 'active' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM member WHERE role = 'admin' AND status = 'active') THEN
    RAISE EXCEPTION '활성 관리자가 한 명도 남지 않는다(FR-ADM-04)';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_last_admin AFTER UPDATE ON member FOR EACH ROW EXECUTE FUNCTION guard_last_admin();

-- S2 인증·세션. NFR-SEC-02: 저장소에 입력 원문 형태가 아니라 되돌릴 수 없는 요약 값만 둔다.
CREATE TABLE session (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  member_id bigint NOT NULL REFERENCES member(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_member_idx ON session (member_id);
CREATE INDEX session_expiry_idx ON session (expires_at);

-- S2 시도 기록(FR-AUTH-05). 판정 근거를 보존한다. rolling 창 계산은 S2 코드, 여기는 저장 형태.
CREATE TABLE login_attempt (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  origin text NOT NULL,
  result text NOT NULL CHECK (result IN ('success','failure')),
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempt_window_idx ON login_attempt (lower(email), attempted_at);

-- 인덱스 설계는 이 문서의 기준이고 NFR-PERF-01 확인(WBS-2.11)이 이 인덱스를 EXPLAIN으로 본다.
CREATE INDEX post_list_idx ON post (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX post_category_idx ON post (category_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX post_category_parent_idx ON category (parent_id);
