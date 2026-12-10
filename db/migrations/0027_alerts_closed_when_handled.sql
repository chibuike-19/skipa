-- Alerts that stayed open after the thing was handled (data only; the code now closes them):
--   PRIV-001  data requests already completed or rejected, and offboardings already finished
--   NOTIF-004 receipt emails held: one alert per day (email-budget:<date>) is now one alert
--             (email-budget) that closes when the limit stops holding receipts; the dated ones go
-- pos-dead and RECON-001 are re-checked by the code on the next posting, reconciliation run or
-- settlement fetch.
UPDATE alerts a
   SET status = 'resolved', resolved_at = now()
  FROM pii.data_requests r
 WHERE a.status <> 'resolved'
   AND a.dedupe_key = 'PRIV-001:' || r.id::text
   AND r.status IN ('completed', 'rejected');

UPDATE alerts a
   SET status = 'resolved', resolved_at = now()
  FROM pii.data_requests r
 WHERE a.status <> 'resolved'
   AND r.type = 'store_offboarding' AND r.status = 'completed'
   AND a.dedupe_key = 'PRIV-001:offboarding-exports:' || r.organisation_id::text;

UPDATE alerts
   SET status = 'resolved', resolved_at = now()
 WHERE status <> 'resolved' AND dedupe_key LIKE 'email-budget:%';
