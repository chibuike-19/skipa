-- Outcome of every Paystack call, for the availability breaker (NF-05, AD §6.6): more than half
-- of initialise/verify calls failing over 2 minutes, or 5 timeouts in a row, switches Skipa to
-- "pay at the till". Written by the API (initialise) and the worker (verify); rows older than a
-- day are deleted by the breaker's tick. No personal data. Additive only.
CREATE TABLE paystack_calls (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  operation   text NOT NULL CHECK (operation IN ('initialize', 'verify', 'probe')),
  ok          boolean NOT NULL,
  timeout     boolean NOT NULL DEFAULT false,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX paystack_calls_at_idx ON paystack_calls (at);
