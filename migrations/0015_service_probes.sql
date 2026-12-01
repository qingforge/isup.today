-- Independent reachability probes of every catalogued service (worker/service-probes.mjs); the Worker also creates
-- this table if missing. history holds the last 60 checks as [unix seconds, milliseconds, HTTP status or 0,
-- and, when known, the Cloudflare data centre the run came from].
CREATE TABLE IF NOT EXISTS service_probes (
  id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  status INTEGER,
  ms INTEGER,
  error TEXT,
  fails INTEGER NOT NULL DEFAULT 0,
  since INTEGER,
  history TEXT
);
