-- M4 verified identity, single-use tokens, and invitation gating.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS invite_revoked_at TIMESTAMPTZ;
-- Previously existing local QA users are intentionally NOT auto-verified.

CREATE TABLE IF NOT EXISTS identity_tokens(
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  shop_id UUID REFERENCES shops(id),
  purpose TEXT NOT NULL CHECK(purpose IN('VERIFY_EMAIL','STAFF_INVITE','PASSWORD_RESET')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_tokens_user_purpose
  ON identity_tokens(user_id,purpose,created_at DESC);
CREATE INDEX IF NOT EXISTS identity_tokens_expiration
  ON identity_tokens(expires_at);

GRANT SELECT,INSERT ON identity_tokens TO ozzyl_app;
GRANT UPDATE(used_at) ON identity_tokens TO ozzyl_app;
GRANT UPDATE(email_verified_at,password_hash) ON users TO ozzyl_app;
GRANT UPDATE(invite_revoked_at) ON memberships TO ozzyl_app;
-- Security-sensitive session revocation after password change.
GRANT DELETE ON sessions TO ozzyl_app;
