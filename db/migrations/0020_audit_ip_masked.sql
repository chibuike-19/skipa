-- The caller's IP, masked to its network ("102.89.•.•"), on audit entries from now on (frontend gap
-- 100; lead, 8 Dec 2026). Each request's transactions set skipa.ip_masked; jobs leave it empty, so
-- their entries, and every entry written before this migration, have none. Additive only.
ALTER TABLE audit.audit_log ADD COLUMN ip_masked text
  DEFAULT NULLIF(current_setting('skipa.ip_masked', true), '');
