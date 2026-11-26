CREATE TABLE IF NOT EXISTS ip_list_snapshots (
  kind TEXT PRIMARY KEY,
  attempted_at INTEGER NOT NULL,
  checked_at INTEGER,
  entries TEXT NOT NULL
);
