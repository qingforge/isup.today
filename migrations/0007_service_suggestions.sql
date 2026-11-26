CREATE TABLE IF NOT EXISTS service_suggestions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  notes TEXT,
  email TEXT,
  created_at TEXT NOT NULL
);
