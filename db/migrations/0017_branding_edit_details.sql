-- Who last edited a branding draft and when (BR-02 editor: "Draft · edited by Femi, 10 min ago"),
-- and an uploaded image's file name as the person chose it, shown again after a reload. Additive
-- only; existing rows keep nulls.
ALTER TABLE branding_versions ADD COLUMN updated_at timestamptz;
ALTER TABLE branding_versions ADD COLUMN updated_by uuid REFERENCES users(id);
ALTER TABLE brand_assets ADD COLUMN file_name text CHECK (char_length(file_name) <= 200);
