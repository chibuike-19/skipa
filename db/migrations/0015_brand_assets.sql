-- Brand images a store uploaded (BR-05): re-encoded to WebP (logo ≤ 50 KB, cover ≤ 150 KB) and
-- stored under hashed, immutable keys. A branding draft names images by these ids; the versions
-- keep the storage keys. Only the platform role (branding module) uses it. Additive only.
CREATE TABLE brand_assets (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  organisation_id  uuid NOT NULL REFERENCES organisations(id),
  kind             text NOT NULL CHECK (kind IN ('logo_square', 'logo_wide', 'cover')),
  storage_key      text NOT NULL UNIQUE,
  bytes            int  NOT NULL CHECK (bytes > 0),
  width            int  NOT NULL CHECK (width > 0),
  height           int  NOT NULL CHECK (height > 0),
  original_bytes   int  NOT NULL CHECK (original_bytes > 0),
  uploaded_by      uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_assets_org_idx ON brand_assets (organisation_id, created_at DESC);
REVOKE ALL ON brand_assets FROM skipa_app;
