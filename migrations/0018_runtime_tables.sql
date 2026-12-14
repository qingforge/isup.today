-- Tables the Worker has so far created on first use (worker/cloud-store.mjs, worker/vantage.mjs). Declaring them here
-- gives a fresh database its full schema from the migrations alone; the Worker keeps creating them if this has not run.

-- Official status snapshots, one row per provider, refreshed by the */2 and */15 crons.
CREATE TABLE IF NOT EXISTS cloud_sources (
  id TEXT PRIMARY KEY, fetched_at INTEGER, attempted_at INTEGER NOT NULL, payload TEXT, error TEXT);

-- Results of the multi-region cloud-edge experiment, one row per location hint.
CREATE TABLE IF NOT EXISTS vantage_probes (
  id TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, colo TEXT, results TEXT, history TEXT);
