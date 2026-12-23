-- Both tables are also created by the Worker on first use.

-- Independent probes of every service from three continents (worker/service-probes.mjs): one row holding every
-- target's latest answers and history, replacing the per-service rows of service_probes, which nothing reads any more.
CREATE TABLE IF NOT EXISTS probe_state (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, payload TEXT NOT NULL);

-- When the site first saw each official incident and each outage its own probes found (worker/reliability.mjs).
CREATE TABLE IF NOT EXISTS reliability_events (
  key TEXT PRIMARY KEY, kind TEXT NOT NULL, service TEXT NOT NULL, severity TEXT, started_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL, ended_at INTEGER, baseline INTEGER NOT NULL DEFAULT 0);
