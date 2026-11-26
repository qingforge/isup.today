CREATE INDEX IF NOT EXISTS alert_deliveries_sent_at ON alert_deliveries(next_attempt) WHERE status='sent';
