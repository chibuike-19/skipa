-- Guest refund updates (SH-32, AD-10, RefundRequest.contactEmail): a guest who requests a refund
-- may give an email for the store's answer. Like support replies, it is kept encrypted in
-- pii.contact_details (only the identity and privacy modules read it) and expires 90 days after
-- the refund is resolved (AD §7.6). The refund points at it. Additive only.
ALTER TABLE pii.contact_details DROP CONSTRAINT contact_details_purpose_check;
ALTER TABLE pii.contact_details ADD CONSTRAINT contact_details_purpose_check
  CHECK (purpose IN ('support_reply', 'receipt', 'refund_update'));
ALTER TABLE refunds ADD COLUMN contact_detail_id uuid REFERENCES pii.contact_details(id);
