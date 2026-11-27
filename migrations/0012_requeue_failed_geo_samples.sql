-- Samples that failed before Globalping measurements of IPv6 addresses were fixed (they were sent with ipVersion,
-- which Globalping refuses for address targets). Put them back in the queue so the sampling cron measures them.
UPDATE geo_verify_queue SET status = 'pending' WHERE status = 'failed';
