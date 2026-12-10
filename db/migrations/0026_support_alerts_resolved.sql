-- Support alerts were never closed: "has no reply yet" (SUPP-004) stayed under Needs action after
-- the store replied, and "escalated to Skipa" (SUPP-002) after the ticket was resolved. The support
-- module now closes them; this closes the ones already left open. Data only.
UPDATE alerts a
   SET status = 'resolved', resolved_at = now()
  FROM support_tickets t
 WHERE a.status <> 'resolved'
   AND (
     (a.dedupe_key = 'SUPP-004:' || t.id::text
       AND (t.first_replied_at IS NOT NULL OR t.status = 'resolved'))
     OR (a.dedupe_key = 'SUPP-002:' || t.id::text AND t.status = 'resolved')
   );
