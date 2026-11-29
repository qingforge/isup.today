-- Latest official status of each catalogued service (worker/service-store.mjs). D1 is shared by every data centre,
-- so the every-minute refresh cron and visitors read the same data; the Worker also creates it if missing.
CREATE TABLE IF NOT EXISTS service_status (
  id TEXT PRIMARY KEY,
  fetched_at INTEGER,
  checked_at INTEGER NOT NULL,
  status TEXT,
  incidents TEXT
);
