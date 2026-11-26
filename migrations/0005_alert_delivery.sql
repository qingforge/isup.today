CREATE TABLE alert_channels (
  subscriber TEXT NOT NULL,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  destination TEXT NOT NULL,
  destination_hash TEXT NOT NULL,
  settings TEXT NOT NULL,
  enabled_at INTEGER NOT NULL,
  PRIMARY KEY (subscriber, kind),
  UNIQUE (kind, destination_hash)
);

CREATE TABLE alert_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subscriber TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel_version TEXT NOT NULL,
  source TEXT NOT NULL,
  event_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  next_attempt INTEGER NOT NULL,
  queued_until INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  UNIQUE (subscriber, kind, source, event_id, revision, reason)
);

CREATE INDEX alert_deliveries_pending ON alert_deliveries(next_attempt, queued_until) WHERE status='pending';
CREATE INDEX alert_deliveries_channel ON alert_deliveries(subscriber, kind);
CREATE INDEX alert_deliveries_age ON alert_deliveries(created_at);

CREATE TRIGGER create_alert_deliveries AFTER INSERT ON alert_events BEGIN
  INSERT INTO alert_deliveries(subscriber,kind,channel_version,source,event_id,revision,reason,created_at,next_attempt)
  SELECT c.subscriber,c.kind,c.version,NEW.source,NEW.event_id,NEW.revision,NEW.reason,NEW.recorded_at,NEW.recorded_at
  FROM alert_channels c
  WHERE c.enabled_at<=NEW.recorded_at
    AND json_extract(c.settings,'$.conditions.'||NEW.reason)=1
    AND EXISTS (
      SELECT 1 FROM json_each(c.settings,'$.targets') watched
      JOIN json_each(NEW.payload,'$.alertKeys') matched ON watched.value=matched.value
      WHERE json_extract(c.settings,'$.conditions.region')=0 OR watched.value LIKE 'region:%'
    );
END;
