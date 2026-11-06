-- GIS identity login uses public OAuth Web Client ID only; never a client secret.
ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS google_client_id TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS google_identities(
  google_sub TEXT PRIMARY KEY CHECK(length(google_sub) BETWEEN 6 AND 255),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id),
  email_at_link TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS google_identities_user ON google_identities(user_id);

CREATE TABLE IF NOT EXISTS platform_google_config_audit(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  old_client_id TEXT NOT NULL,
  new_client_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT ON google_identities TO ozzyl_app;
GRANT UPDATE(last_login_at) ON google_identities TO ozzyl_app;
GRANT SELECT,INSERT ON platform_google_config_audit TO ozzyl_app;
GRANT UPDATE(google_client_id,updated_at,updated_by) ON platform_settings TO ozzyl_app;
CREATE TABLE IF NOT EXISTS google_auth_nonces(
  nonce_hash TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS google_auth_nonces_expires ON google_auth_nonces(expires_at);
GRANT SELECT,INSERT ON google_auth_nonces TO ozzyl_app;
GRANT UPDATE(consumed_at) ON google_auth_nonces TO ozzyl_app;
GRANT DELETE ON google_auth_nonces TO ozzyl_app;
