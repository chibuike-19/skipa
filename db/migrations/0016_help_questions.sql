-- Help chat questions asked at a store (HP-15; lead, 7 Dec 2026). One row per question the
-- shopper asked with a branch in view: which FAQ answered it (if any) and whether the shopper
-- said it helped. Only unmatched questions keep their text, scrubbed of phone numbers, emails
-- and long digit runs before it is written, so stores can add answers for them. Tied to the
-- store and the device that asked, never the shopper. Rows are deleted after 30 days by the
-- retention purge. Additive only.
CREATE TABLE help_questions (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  organisation_id    uuid NOT NULL REFERENCES organisations(id),
  branch_id          uuid REFERENCES branches(id),
  device_id          uuid REFERENCES devices(id),
  faq_id             uuid REFERENCES faqs(id),
  matched            boolean NOT NULL,
  question_scrubbed  text CHECK (char_length(question_scrubbed) <= 300),
  helped             boolean,
  answered_at        timestamptz,
  asked_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (matched OR faq_id IS NULL),
  CHECK (NOT matched OR question_scrubbed IS NULL)
);
CREATE INDEX help_questions_org_idx ON help_questions (organisation_id, asked_at DESC);
CREATE INDEX help_questions_faq_idx ON help_questions (faq_id, asked_at DESC) WHERE faq_id IS NOT NULL;
ALTER TABLE help_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON help_questions
  USING (organisation_id = ANY (string_to_array(current_setting('app.org_ids', true), ',')::uuid[]))
  WITH CHECK (organisation_id = ANY (string_to_array(current_setting('app.org_ids', true), ',')::uuid[]));
