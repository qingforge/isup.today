CREATE TABLE IF NOT EXISTS provider_votes (
  voter TEXT NOT NULL,
  vendor TEXT NOT NULL,
  PRIMARY KEY (voter, vendor)
);
CREATE INDEX IF NOT EXISTS provider_votes_by_vendor ON provider_votes(vendor);
