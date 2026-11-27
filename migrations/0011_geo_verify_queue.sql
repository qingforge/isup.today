-- Background sampling of whois-discovered geofeeds (docs/ip-intelligence-plan.zh-CN.md §9.4).
-- The daily build queues one measurable entry per provisional feed host; the Worker's cron measures a few each
-- run within the Globalping budget and records the verdict with the feed, which becomes the feed's reputation.
ALTER TABLE geo_checks ADD COLUMN feed TEXT;
CREATE INDEX IF NOT EXISTS geo_checks_feed ON geo_checks(feed, measured_at);
CREATE TABLE IF NOT EXISTS geo_verify_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  network TEXT NOT NULL UNIQUE,
  ip TEXT NOT NULL,
  feed TEXT NOT NULL,
  claim TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  enqueued_at INTEGER NOT NULL,
  measured_at INTEGER
);
CREATE INDEX IF NOT EXISTS geo_verify_queue_status ON geo_verify_queue(status, id);

-- R2 reads and colo cache hits of the IP database per UTC day, flushed by each Worker isolate at most once a
-- minute. The Worker stops reading R2 for the rest of the month above its budget (worker/ipdb.mjs).
CREATE TABLE IF NOT EXISTS ipdb_usage (
  day TEXT PRIMARY KEY,
  r2_reads INTEGER NOT NULL DEFAULT 0,
  cache_hits INTEGER NOT NULL DEFAULT 0
);
