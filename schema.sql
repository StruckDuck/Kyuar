-- Any Link database setup. Paste this whole file into the D1 console once.

CREATE TABLE IF NOT EXISTS rooms (
  tag          TEXT PRIMARY KEY,
  key_hash     TEXT NOT NULL,
  proof_count  INTEGER NOT NULL DEFAULT 3,
  random_urls  TEXT NOT NULL DEFAULT '[]',
  main_urls    TEXT NOT NULL DEFAULT '[]',
  counter      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  last_active  INTEGER NOT NULL,
  test_until   INTEGER NOT NULL DEFAULT 0,
  setlists     TEXT NOT NULL DEFAULT '',
  setlists_rev INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS codes (
  room         TEXT NOT NULL,
  code         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (room, code)
);

CREATE TABLE IF NOT EXISTS assignments (
  room         TEXT NOT NULL,
  code         TEXT NOT NULL,
  url          TEXT NOT NULL,
  scan_index   INTEGER NOT NULL,
  rescans      INTEGER NOT NULL DEFAULT 0,
  fresh        INTEGER NOT NULL DEFAULT 0,
  assigned_at  INTEGER NOT NULL,
  PRIMARY KEY (room, code)
);

CREATE TABLE IF NOT EXISTS test_scans (
  room         TEXT NOT NULL,
  code         TEXT NOT NULL,
  count        INTEGER NOT NULL DEFAULT 1,
  last_at      INTEGER NOT NULL,
  PRIMARY KEY (room, code)
);

-- Two scans can never take the same place in the order.
CREATE UNIQUE INDEX IF NOT EXISTS idx_assign_order ON assignments (room, scan_index);
-- A misdirection link is only handed out once until they run out.
CREATE UNIQUE INDEX IF NOT EXISTS idx_assign_fresh ON assignments (room, url) WHERE fresh = 1;
