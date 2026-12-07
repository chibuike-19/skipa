-- Onboarding context for the super admin (frontend gap 79): who to talk to at the store, Skipa's
-- lead for it, and the go-live it is working towards. The IT contact is a business contact of the
-- store's own staff; store offboarding clears it with the head office email (NF-17). Additive only.
ALTER TABLE organisations ADD COLUMN target_go_live_on date;
ALTER TABLE organisations ADD COLUMN it_contact_name text CHECK (char_length(it_contact_name) <= 120);
ALTER TABLE organisations ADD COLUMN it_contact_email citext CHECK (char_length(it_contact_email) <= 254);
ALTER TABLE organisations ADD COLUMN it_contact_phone text CHECK (it_contact_phone ~ '^\+[0-9]{8,15}$');
ALTER TABLE organisations ADD COLUMN skipa_lead_user_id uuid REFERENCES users(id);
