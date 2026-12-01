-- POS postings circuit breaker (PO-05, AD §6.7): after 5 consecutive failed postings an
-- organisation's postings pause for 10 minutes, so a POS that is down is not hammered. The count
-- and the pause live on the connection, shared by every worker. Additive only.
ALTER TABLE pos_connections ADD COLUMN posting_failures int NOT NULL DEFAULT 0;
ALTER TABLE pos_connections ADD COLUMN postings_paused_until timestamptz;
