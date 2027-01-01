-- 로그인과 보관함에 쓰는 D1 표. 이름은 로그인한 동안만, 수업안은 지울 때까지 보관한다.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,   -- 쿠키 값 자체가 아니라 해시만 둔다
  user_id TEXT NOT NULL,         -- 구글이 정한 사용자 번호(sub)
  name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lessons (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  data TEXT NOT NULL,            -- {"lesson": …, "req": …} JSON
  PRIMARY KEY (user_id, id)
);
