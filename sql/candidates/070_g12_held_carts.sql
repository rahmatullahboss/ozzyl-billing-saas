-- Agent06 provisional 070. A00 approval required. NOT IN migration-manifest.ts.
-- G12 nonfinancial HOLD drafts; server MUST set transaction-local
-- app.shop_id and app.g12_bearer_token from the authenticated HttpOnly cookie.
-- Never authorize with user-id/role GUCs: a SQL client can forge them.
-- Auth/session writer hardening 061-064 + Agent12 certification are mandatory
-- BEFORE this schema or OZZYL_G12_HOLD_ENABLED may be activated.
--
-- Session token proof is evaluated by database, not the asserted actor UUID.
-- Generic ozzyl_app can read session token HASHES but cannot recover bearer.
-- This protection is NOT sufficient if generic role can INSERT sessions (#23).

CREATE TABLE commerce_held_carts (
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  owner_user_id UUID NOT NULL,
  revision BIGINT NOT NULL DEFAULT 1
    CHECK (revision BETWEEN 1 AND 9007199254740991),
  editor_json JSONB NOT NULL CHECK(
    jsonb_typeof(editor_json)='object' AND octet_length(editor_json::text)<=20000
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,owner_user_id) REFERENCES memberships(shop_id,user_id),
  CONSTRAINT g12_expiry_window CHECK(
    expires_at>created_at AND expires_at<=created_at+INTERVAL '7 days 1 minute'
  )
);
CREATE INDEX commerce_held_carts_active_idx
  ON commerce_held_carts(shop_id,owner_user_id,expires_at,updated_at DESC);

-- The SQL role only receives the authorization result, not another user's
-- session token, PII or raw session row. SHA256/encode are pg_catalog functions.
CREATE FUNCTION g12_held_authorized(p_shop UUID,p_owner UUID,p_create BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $g12$
  SELECT EXISTS(
    SELECT 1 FROM public.sessions ss
      JOIN public.users u ON u.id=ss.user_id
      JOIN public.memberships m ON m.user_id=u.id AND m.shop_id=p_shop
    WHERE ss.token_hash=encode(sha256(convert_to(
      NULLIF(current_setting('app.g12_bearer_token',true),''),'UTF8')),'hex')
      AND ss.expires_at>clock_timestamp()
      AND u.email_verified_at IS NOT NULL
      AND m.active=true AND m.invite_revoked_at IS NULL
      AND m.role IN ('OWNER','CASHIER')
      AND p_shop=NULLIF(current_setting('app.shop_id',true),'')::uuid
      AND (CASE WHEN p_create THEN u.id=p_owner
                ELSE m.role='OWNER' OR u.id=p_owner END)
  )
$g12$;
REVOKE ALL ON FUNCTION g12_held_authorized(UUID,UUID,BOOLEAN)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g12_held_authorized(UUID,UUID,BOOLEAN) TO ozzyl_app;

CREATE FUNCTION g12_held_immutable_identity()
RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public
AS $guard$
BEGIN
  IF NEW.shop_id IS DISTINCT FROM OLD.shop_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
  THEN RAISE EXCEPTION 'G12_IDENTITY_IMMUTABLE' USING ERRCODE='23514'; END IF;
  IF NEW.revision<>OLD.revision+1 OR NEW.updated_at<OLD.updated_at
  THEN RAISE EXCEPTION 'G12_REVISION_INVALID' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION g12_held_immutable_identity() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER commerce_held_carts_immutable_identity
  BEFORE UPDATE ON commerce_held_carts
  FOR EACH ROW EXECUTE FUNCTION g12_held_immutable_identity();

ALTER TABLE commerce_held_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_held_carts FORCE ROW LEVEL SECURITY;
CREATE POLICY commerce_held_read ON commerce_held_carts FOR SELECT TO ozzyl_app
  USING (g12_held_authorized(shop_id,owner_user_id,false));
CREATE POLICY commerce_held_create ON commerce_held_carts FOR INSERT TO ozzyl_app
  WITH CHECK (g12_held_authorized(shop_id,owner_user_id,true));
CREATE POLICY commerce_held_update ON commerce_held_carts FOR UPDATE TO ozzyl_app
  USING (g12_held_authorized(shop_id,owner_user_id,false))
  WITH CHECK (g12_held_authorized(shop_id,owner_user_id,false));
CREATE POLICY commerce_held_delete ON commerce_held_carts FOR DELETE TO ozzyl_app
  USING (g12_held_authorized(shop_id,owner_user_id,false));
REVOKE ALL ON commerce_held_carts FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON commerce_held_carts TO ozzyl_app;
-- No financial, stock or invoice write grants. No migration register/activation.
