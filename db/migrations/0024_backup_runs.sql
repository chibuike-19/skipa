-- Backups and restore drills (AD §12.6, NF-04): one row per pgBackRest backup and per nightly
-- restore drill, written by the host's timers (infra/pgbackrest) as the postgres superuser. The
-- worker reads it every 5 minutes for the "last backup > 26 h" alert (SYS-005). Platform only:
-- no organisation, no RLS, and nothing for skipa_app.
CREATE TABLE backup_runs (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  kind         text NOT NULL CHECK (kind IN ('full', 'diff', 'incr', 'restore_drill')),
  ok           boolean NOT NULL,
  started_at   timestamptz NOT NULL,
  finished_at  timestamptz NOT NULL,
  repo         text NOT NULL,                 -- 'local' (repo1, this server) or 'r2' (repo2)
  label        text,                          -- pgBackRest backup label, e.g. 20261210-020000F
  size_bytes   bigint,
  detail       jsonb NOT NULL DEFAULT '{}'::jsonb,  -- drill: row counts compared; failure: message
  CHECK (finished_at >= started_at)
);
CREATE INDEX backup_runs_kind_finished ON backup_runs (kind, finished_at DESC);

REVOKE ALL ON backup_runs FROM skipa_app;
REVOKE INSERT, UPDATE, DELETE ON backup_runs FROM skipa_platform;
