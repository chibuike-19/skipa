-- Critical alert watches without Prometheus (AD §10.5). Platform only: no RLS, nothing for skipa_app.
--   http_minute_stats  each API process adds its requests and 5xx answers per minute (SYS-006)
--   host_checks        the host's timer writes disk use every 5 minutes as the superuser (SYS-007)
CREATE TABLE http_minute_stats (
  minute      timestamptz NOT NULL,
  instance    text NOT NULL,                  -- hostname:pid of the API process
  requests    integer NOT NULL CHECK (requests >= 0),
  errors_5xx  integer NOT NULL CHECK (errors_5xx >= 0),
  PRIMARY KEY (minute, instance)
);

CREATE TABLE host_checks (
  check_key    text PRIMARY KEY,              -- 'disk_used_pct'
  value        numeric NOT NULL,
  detail       text,
  observed_at  timestamptz NOT NULL
);

REVOKE ALL ON http_minute_stats, host_checks FROM skipa_app;
REVOKE UPDATE ON http_minute_stats FROM skipa_platform;
GRANT UPDATE (requests, errors_5xx) ON http_minute_stats TO skipa_platform;
REVOKE INSERT, UPDATE, DELETE ON host_checks FROM skipa_platform;

-- PAY-013 reads attempts that reached an outcome in the last 10 minutes.
CREATE INDEX payment_attempts_updated_idx ON payment_attempts (updated_at);
