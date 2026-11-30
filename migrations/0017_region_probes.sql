-- Reachability of key hosts from every region (worker/region-probes.mjs), replacing the mainland-China-only
-- china_probes; the Worker also creates this table if missing. results: the latest probes' outcomes, each with its
-- region; history: per region, the last 48 runs as [unix seconds, probes that reached the host, probes].
CREATE TABLE IF NOT EXISTS region_probes (
  id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  results TEXT NOT NULL,
  history TEXT
);
DROP TABLE IF EXISTS china_probes;
