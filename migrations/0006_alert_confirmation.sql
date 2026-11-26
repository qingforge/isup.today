CREATE TABLE alert_confirmations (
  subscriber TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('email','telegram')),
  challenge TEXT NOT NULL UNIQUE,
  destination TEXT,
  destination_hash TEXT,
  settings TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (subscriber,kind)
);

CREATE INDEX alert_confirmations_expiration ON alert_confirmations(expires_at);
