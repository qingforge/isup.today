CREATE TABLE alert_sources (
  source TEXT PRIMARY KEY,
  sampled_at INTEGER NOT NULL,
  snapshot TEXT NOT NULL
);

CREATE TABLE alert_events (
  source TEXT NOT NULL,
  event_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('new', 'change', 'resolved', 'observe')),
  recorded_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (source, event_id, revision, reason)
);

CREATE INDEX alert_events_recorded_at ON alert_events(recorded_at);
