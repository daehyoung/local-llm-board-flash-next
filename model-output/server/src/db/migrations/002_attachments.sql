-- 02-data-model §3.1 (요구사항 1.1 FR-ATT-01~07, 2026-10-26 추가)
-- 파일은 DB에 둔다(디스크 경로를 쓰지 않는다): 고아 파일과 경로 처리가 없고,
-- 첨부 추가·삭제가 글 잠금과 같은 트랜잭션에 묶인다.
CREATE TABLE attachments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id     bigint NOT NULL REFERENCES posts(id) ON DELETE CASCADE,  -- 앱은 글을 지우지 않는다(deleted_at). CASCADE는 테스트·스모크 정리용
  filename    text NOT NULL,                         -- 올린 이름(trim, 1~255자, 03-api §9)
  size_bytes  integer NOT NULL CHECK (size_bytes > 0),
  data        bytea NOT NULL,                        -- 파일 바이트. 목록 쿼리에서 읽지 않는다
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_attachments_post ON attachments (post_id, id);
