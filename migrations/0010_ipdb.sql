-- IP database feedback loop (docs/ip-intelligence-plan.zh-CN.md §3.3, §9, §10).
-- The daily build reads these tables and applies them as claims; see pipeline/src/geo.rs.

-- RTT measurements from Globalping probes, one row per check of an address. `network` is the /24 or /48 the
-- verdict applies to; `verdict` is located | consistent | falsified | anycast | unmeasurable.
CREATE TABLE IF NOT EXISTS geo_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  network TEXT NOT NULL,
  ip TEXT NOT NULL,
  verdict TEXT NOT NULL,
  claim TEXT,
  result TEXT NOT NULL,
  measured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS geo_checks_network ON geo_checks(network, measured_at);

-- Location corrections from visitors. Only the network is stored, with a salted hash of the reporter so that
-- independent reports can be counted; the reporter's address is not kept.
CREATE TABLE IF NOT EXISTS geo_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  network TEXT NOT NULL,
  reporter TEXT NOT NULL,
  cc TEXT NOT NULL,
  city TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(network, reporter)
);
CREATE INDEX IF NOT EXISTS geo_feedback_network ON geo_feedback(network);

-- Curated fixes with a reason; they outrank every other source.
CREATE TABLE IF NOT EXISTS ipdb_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prefix TEXT NOT NULL UNIQUE,
  geo TEXT NOT NULL,
  reason TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
