-- Chargeback evidence sending, for the super admin (frontend gap 87): how many times Skipa has
-- tried to send it to Paystack, and the last failure, so "Upload failed × 3" can be shown.
-- The error is Paystack's or the network's message, never personal data. Additive only.
ALTER TABLE disputes ADD COLUMN evidence_attempts int NOT NULL DEFAULT 0;
ALTER TABLE disputes ADD COLUMN evidence_last_error text CHECK (char_length(evidence_last_error) <= 300);
ALTER TABLE disputes ADD COLUMN evidence_last_attempt_at timestamptz;
