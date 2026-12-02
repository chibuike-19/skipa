-- Shopper data requests (NF-16) and store offboarding (NF-17). The stores a shopper had visited when
-- they asked are copied onto the request, so each store (a controller) can still see the request
-- after a deletion removes the shopper's visited-store links. Only the platform role (privacy module)
-- reads or writes data requests. Additive only.
ALTER TABLE pii.data_requests ADD COLUMN organisation_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE pii.data_requests ADD COLUMN started_at timestamptz;
CREATE INDEX data_requests_organisation_ids_idx ON pii.data_requests USING gin (organisation_ids);
CREATE INDEX data_requests_shopper_idx ON pii.data_requests (shopper_id, created_at DESC)
  WHERE shopper_id IS NOT NULL;
CREATE UNIQUE INDEX one_offboarding_per_organisation ON pii.data_requests (organisation_id)
  WHERE type = 'store_offboarding';
REVOKE ALL ON pii.data_requests FROM skipa_app;
