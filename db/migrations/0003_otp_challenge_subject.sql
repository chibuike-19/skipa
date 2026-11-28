-- What a code challenge needs to remember between "send a code" and "verify it" (AD §6.3).
-- otp_challenges keeps only an HMAC of the destination, so:
--   user_id          staff and admin challenges: the user the code was sent to.
--   destination_enc  shopper_register only: the phone number, AES-256-GCM encrypted with
--                    PII_ENCRYPTION_KEY, needed to create pii.shoppers after the code is verified.
--                    Cleared when the challenge is consumed; unconsumed challenges expire after
--                    10 minutes and are purged by retention (AD §7.6).
-- Additive only (expand step).
ALTER TABLE otp_challenges
  ADD COLUMN user_id uuid REFERENCES users(id),
  ADD COLUMN destination_enc bytea;
