-- Store onboarding checklist (PRD 11.1, SA-Onboarding): a super admin's record per organisation and
-- step. Steps Skipa can see for itself (subaccount, POS, catalogue, staff, QR signs, baselines) are
-- derived; a row here records a manual tick, a note or "not applicable". Only the super admin API
-- (skipa_platform) reads it, so the app role gets no access at all. Additive only.
CREATE TABLE onboarding_steps (
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  step_key        text NOT NULL CHECK (step_key IN ('agreement_signed', 'paystack_subaccount',
                    'pos_connected', 'catalogue_imported', 'weights_complete', 'baselines_collected',
                    'staff_invited', 'qr_printed', 'go_live_approved')),
  status          text NOT NULL CHECK (status IN ('done', 'todo', 'not_applicable')),
  note            text CHECK (char_length(note) <= 500),
  completed_at    timestamptz,
  updated_by      uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, step_key)
);
REVOKE ALL ON onboarding_steps FROM skipa_app;
