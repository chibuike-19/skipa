-- A manager marks an exit mismatch resolved (what was done, who, when); that also closes its
-- EXIT-006 alert under Live → Needs action (lead, 10 Dec 2026). Additive only.
ALTER TABLE exit_checks ADD COLUMN mismatch_resolved_at timestamptz;
ALTER TABLE exit_checks ADD COLUMN mismatch_resolved_by uuid REFERENCES users(id);
ALTER TABLE exit_checks ADD COLUMN mismatch_resolution text
  CHECK (char_length(mismatch_resolution) BETWEEN 3 AND 500);
