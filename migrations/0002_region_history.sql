CREATE TABLE IF NOT EXISTS status_history_sources (
  provider TEXT PRIMARY KEY,
  coverage_start INTEGER NOT NULL,
  sampled_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS status_history_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  sampled_at INTEGER NOT NULL,
  event_time INTEGER NOT NULL,
  active INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(provider,event_id)
);
CREATE INDEX IF NOT EXISTS status_history_event_time ON status_history_events(event_time);
