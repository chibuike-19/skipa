-- Addresses that must not receive email again (AD §6.9: Resend bounces and complaints mark an
-- address undeliverable, NOTIF-005). Keyed by HMAC-SHA256 of the normalised address
-- (PII_HMAC_KEY), the same lookup key as pii.shoppers.email_hmac; the address itself is never
-- stored here. Additive only.
CREATE TABLE email_suppressions (
  email_hmac  bytea PRIMARY KEY,
  reason      text NOT NULL CHECK (reason IN ('hard_bounce', 'complaint')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Partial index for delivery reports: look a notification up by the provider's message id.
CREATE INDEX notifications_provider_message_idx ON notifications (provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;
