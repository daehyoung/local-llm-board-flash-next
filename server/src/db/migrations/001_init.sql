-- 001_init.sql — 02-data-model §3의 DDL(그대로). 한 파일은 한 트랜잭션에서 실행한다.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL,                       -- 저장 전에 trim().toLowerCase()
  display_name  text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'user'   CHECK (role IN ('user', 'admin')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (lower(email));          -- FR-AUTH-01 대소문자 무시

CREATE TABLE sessions (
  id         text PRIMARY KEY,                       -- 쿠키 토큰의 SHA-256 hex (토큰 원문은 저장하지 않는다, NFR-SEC-02)
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_sessions_user ON sessions (user_id);

CREATE TABLE categories (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id  bigint REFERENCES categories(id) ON DELETE RESTRICT,     -- NULL = 최상위
  name       text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  write_role text NOT NULL DEFAULT 'user' CHECK (write_role IN ('user', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- 같은 상위 안에서 이름 중복 금지 (NULL끼리는 같다고 보지 않으므로 COALESCE로 묶는다)
CREATE UNIQUE INDEX ux_categories_parent_name ON categories (COALESCE(parent_id, 0), name);

CREATE TABLE posts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id bigint NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  author_id   bigint NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title       text NOT NULL,
  body_md     text NOT NULL,                         -- Markdown 원문 (편집·렌더링용, FR-POST-04)
  body_text   text NOT NULL,                         -- 검색용 평문 (lib/markdown.ts toPlainText, FR-SRCH-03)
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),    -- 제목·본문·카테고리를 소유자가 바꿀 때만 갱신
  deleted_at  timestamptz                            -- NULL이 아니면 삭제된 글 (FR-POST-06)
);
CREATE INDEX ix_posts_created          ON posts (created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_posts_category_created ON posts (category_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_posts_author           ON posts (author_id);
-- 부분 일치 검색 (FR-SRCH-02): 3글자 이상 패턴의 ILIKE를 trigram 인덱스로 찾는다. 1~2글자 패턴도 같은 ILIKE로 찾는다(인덱스 없이).
CREATE INDEX ix_posts_title_trgm ON posts USING gin (title gin_trgm_ops);
CREATE INDEX ix_posts_body_trgm  ON posts USING gin (body_text gin_trgm_ops);
