-- A different answer to a store FAQ at one branch (gap 26; lead, 8 Dec 2026). The help chat gives
-- the branch's answer when the shopper is at that branch, else the FAQ's own. Deleted with its FAQ.
-- Additive only.
CREATE TABLE faq_branch_answers (
  faq_id           uuid NOT NULL REFERENCES faqs(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL REFERENCES branches(id),
  organisation_id  uuid NOT NULL REFERENCES organisations(id),
  answer           text NOT NULL CHECK (char_length(answer) BETWEEN 3 AND 2000),
  updated_by       uuid REFERENCES users(id),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (faq_id, branch_id)
);
CREATE INDEX faq_branch_answers_branch_idx ON faq_branch_answers (branch_id);
ALTER TABLE faq_branch_answers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON faq_branch_answers
  USING (organisation_id = ANY (string_to_array(current_setting('app.org_ids', true), ',')::uuid[]))
  WITH CHECK (organisation_id = ANY (string_to_array(current_setting('app.org_ids', true), ',')::uuid[]));
