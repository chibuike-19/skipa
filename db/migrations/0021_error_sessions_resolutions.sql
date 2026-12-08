-- The super admin Errors screen (frontend gaps 96, 97). Additive only.
-- Which role and device an indexed error came from (tags and contexts the web apps already send).
ALTER TABLE error_events ADD COLUMN role text CHECK (char_length(role) <= 40);
ALTER TABLE error_events ADD COLUMN device text CHECK (char_length(device) <= 80);

-- One row per web app session seen by the GlitchTip tunnel, for the session error rate (ER-12):
-- the SDK's random session id, its release, and whether it had an error. Nothing about the person.
CREATE TABLE client_sessions (
  sid         text PRIMARY KEY CHECK (char_length(sid) <= 64),
  release     text NOT NULL CHECK (char_length(release) <= 120),
  started_at  timestamptz NOT NULL,
  errored     boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_sessions_started_idx ON client_sessions (started_at);
REVOKE ALL ON client_sessions FROM skipa_app;

-- "Mark resolved": an error code fixed in a release, by whom. Append-only; the latest counts, and
-- events in a later release show it came back.
CREATE TABLE error_resolutions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  code         text NOT NULL,
  release      text NOT NULL CHECK (char_length(release) <= 120),
  note         text CHECK (char_length(note) <= 500),
  resolved_by  uuid NOT NULL REFERENCES users(id),
  resolved_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX error_resolutions_code_idx ON error_resolutions (code, resolved_at DESC);
CREATE TRIGGER error_resolutions_append_only BEFORE UPDATE OR DELETE ON error_resolutions
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();
REVOKE ALL ON error_resolutions FROM skipa_app;

-- A topic for each FAQ (gap 98), the same words as ticket categories, for grouping in the admin.
ALTER TABLE faqs ADD COLUMN topic text
  CHECK (topic IN ('payment','refund','wrong_price','exit','app','account','other'));
