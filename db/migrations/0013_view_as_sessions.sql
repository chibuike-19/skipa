-- "View as store" (SA-03, AD §6.3): a super admin's store-surface session that acts as head office
-- of one organisation, read-only (every write is 403 AUTH-008). The organisation it views is on the
-- session; a normal session has none. Additive only.
ALTER TABLE sessions ADD COLUMN view_as_organisation_id uuid REFERENCES organisations(id);
