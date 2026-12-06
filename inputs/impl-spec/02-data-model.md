# 02. 데이터 모델 (PostgreSQL 17)

## 1. 연결과 트랜잭션
- `db/pool.ts`: `createPool(database?: string): pg.Pool` — 접속 정보는 환경 변수 `PG*`에서 `pg`가 읽는다. `database`를 주면 그 DB로 연다.
- `db/tx.ts`: `withTx<T>(pool, fn: (client: PoolClient) => Promise<T>): Promise<T>` — `BEGIN` → `fn` → `COMMIT`, 예외면 `ROLLBACK` 후 다시 던진다. `finally`에서 `release()`.
- `type Queryable = pg.Pool | pg.PoolClient` — 저장소 함수의 첫 인자.
- `bigint` 컬럼은 `pg`가 문자열로 돌려준다. 저장소에서 `Number(row.id)`로 바꾼다. `COUNT(*)`도 같다(`::int`로 캐스팅해도 된다).

## 2. 마이그레이션 (`db/migrate.ts`)
- `migrate(pool)`: `schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`가 없으면 만든다.
  `src/db/migrations/*.sql`을 파일 이름 순서로 읽어, 적용하지 않은 파일만 `withTx` 안에서 `client.query(sql)` 한 번으로 적용하고 기록한다
  (파라미터 없는 `query`는 여러 문장을 한 번에 실행한다).
- 폴더 경로: `fileURLToPath(new URL('./migrations', import.meta.url))`.
- 직접 실행(`npm run migrate`)하면 환경 변수의 DB에 적용한다.

## 3. `001_init.sql`
```sql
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
```

## 3.1 `002_attachments.sql` (요구사항 1.1, 2026-10-26 추가 — 05-plan §3)
```sql
CREATE TABLE attachments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id     bigint NOT NULL REFERENCES posts(id) ON DELETE CASCADE,  -- 앱은 글을 지우지 않는다(deleted_at). CASCADE는 테스트·스모크 정리용
  filename    text NOT NULL,                         -- 올린 이름(trim, 1~255자, 03-api §9)
  size_bytes  integer NOT NULL CHECK (size_bytes > 0),
  data        bytea NOT NULL,                        -- 파일 바이트. 목록 쿼리에서 읽지 않는다
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_attachments_post ON attachments (post_id, id);
```
- 파일은 DB에 둔다(디스크 경로를 쓰지 않는다). 그래서 고아 파일과 경로 처리가 없고, 첨부 추가·삭제가 글 잠금과 같은 트랜잭션에 묶인다.

## 4. 규칙
- 카테고리 깊이는 2단계다. 등록할 때 `parent_id`가 가리키는 카테고리의 `parent_id`가 NULL이 아니면 400이다(앱에서 검사).
- 새 카테고리의 `sort_order`는 같은 상위 안의 최댓값 + 1이다.
- 목록·검색·상세 쿼리는 항상 `p.deleted_at IS NULL`을 조건에 넣는다.
- 관리자 재분류(FR-PERM-04)와 일괄 이동(FR-CAT-06)은 `category_id`만 바꾸고 `updated_at`은 그대로 둔다.
- 첨부 추가·삭제는 글의 `updated_at`을 바꾸지 않는다(FR-ATT-01). 글을 삭제해도(`deleted_at`) 첨부 행은 그대로 둔다(FR-ATT-07). 재분류·일괄 이동은 첨부를 건드리지 않는다.
- 첨부 목록(`listAttachments`)은 `data` 열을 읽지 않는다. `data`는 내려받기(`findAttachmentData`)에서만 읽는다.
- 중복 이메일·중복 카테고리 이름은 unique 위반(`err.code === '23505'`)을 잡아 409로 바꾼다.

## 5. 저장소 함수 (`server/src/repositories/`, 모두 async, 반환값은 camelCase 객체)
| 파일 | 함수 |
|---|---|
| users.ts | `createUser(db, {email, displayName, passwordHash, role?})`, `findUserByEmail(db, email)`(password_hash 포함), `findUserById`, `listUsers(db, {q, page, size})` → `{items, total}`, `updateUser(db, id, {role?, status?})`, `countActiveAdmins(db)`, `lockActiveAdmins(client)`(활성 관리자 행을 `FOR UPDATE`로 잠근다 — 트랜잭션 안에서만) |
| sessions.ts | `createSession(db, userId, tokenHash, expiresAt)`, `findSession(db, tokenHash)`(만료 제외, 사용자 조인), `deleteSession`, `deleteSessionsOfUser(db, userId)`, `deleteExpiredSessions(db)` |
| categories.ts | `listCategories`, `findCategory(db, id)`, `createCategory`, `updateCategory`, `reorderSiblings(db, parentId, orderedIds)`, `deleteCategory`, `countChildren`, `countPosts`(삭제 글 포함), `childIds` |
| attachments.ts | `listAttachments(db, postId)` → `Attachment[]`(id 순, `data` 제외), `countAttachments(client, postId)`, `createAttachment(client, {postId, filename, data})` → `Attachment`, `findAttachmentData(db, postId, attachmentId)` → `{filename, sizeBytes, data} \| null`(그 글의 첨부만), `deleteAttachment(client, postId, attachmentId)` → 지웠으면 true |
| posts.ts | `createPost`, `findPost(db, id)`(삭제 제외, 카테고리·작성자 조인), `findPostForUpdate(client, id)`(`findPost`와 같은 결과, 글 행만 `FOR UPDATE OF p`로 잠근다 — 트랜잭션 안에서만), `updatePost`, `recategorizePost`, `softDeletePost`, `searchPosts(db, params)` → `{items, total}`, `movePosts(db, fromId, toId)` → 옮긴 수 |

`reorderSiblings`, `movePosts`, 역할·상태 변경(`lockActiveAdmins` → 수 판정 → `updateUser`, 비활성화면 `deleteSessionsOfUser`까지), 회원가입(`createUser` + `createSession`),
글 변경 세 가지(수정·삭제·재분류: `findPostForUpdate` → 권한 판정 → 저장, 03-api §5), 첨부 추가·삭제(`findPostForUpdate` → 권한 판정 → 수 판정 → 저장, 03-api §9)는
라우트에서 `withTx`로 묶어 호출한다.

## 6. 시드 (`db/seed.ts`, 여러 번 실행해도 결과가 같다)
1. 활성 관리자가 없으면 `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`(기본 `관리자`)으로 관리자를 만든다(FR-ADM-05).
   환경 변수가 없으면 "ADMIN_EMAIL과 ADMIN_PASSWORD를 server/.env에 설정하세요"를 출력하고 종료 코드 1로 끝낸다.
   값은 **가입과 같은 규칙**으로 검사한다(이메일 형식, 비밀번호 8~128자, 표시 이름 2~30자). 틀리면 항목 이름과 이유를 출력하고 종료 코드 1로 끝낸다.
   비밀번호 값은 어디에도 출력하지 않는다.
2. 카테고리가 하나도 없으면 다음을 만든다(FR-CAT-07).

| 이름 | 상위 | 쓰기 권한 | 순서 |
|---|---|---|---|
| 공지사항 | — | admin | 1 |
| 자유게시판 | — | user | 2 |
| 질문답변 | — | user | 3 |
| 프론트엔드 | 질문답변 | user | 1 |
| 백엔드 | 질문답변 | user | 2 |
