-- Samples that failed when a sampling run exceeded the Workers subrequest limit. Runs now share a subrequest
-- budget and leave unfinished samples pending, so put these back in the queue.
UPDATE geo_verify_queue SET status = 'pending' WHERE status = 'failed';
