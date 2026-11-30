-- Reachability from mainland China (worker/china-probes.mjs); the Worker also creates this table if missing.
-- results: the latest probes' outcomes; history: the last 48 runs as [unix seconds, reachable probes, probes].
CREATE TABLE IF NOT EXISTS china_probes (
  id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  results TEXT NOT NULL,
  history TEXT
);
