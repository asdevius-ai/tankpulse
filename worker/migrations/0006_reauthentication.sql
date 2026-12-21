-- Fresh authentication is distinct from session activity and absolute expiry.
ALTER TABLE sessions ADD COLUMN reauth_at INTEGER;

-- A reauthentication attempt uses the existing one-time callback, while binding
-- the proof to both the session family and the selected sign-in identity.
ALTER TABLE auth_attempts ADD COLUMN reauth_family TEXT;
ALTER TABLE auth_attempts ADD COLUMN reauth_identity_id TEXT;
