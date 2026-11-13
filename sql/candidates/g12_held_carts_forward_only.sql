-- G12 candidate only. A00 MUST reserve a unique numbered forward-only migration
-- and place this DDL in sql/ + src/migration-manifest.ts before activation.
-- Never manually run against production; no existing financial tables are modified.
CREATE TABLE commerce_held_carts (
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  owner_user_id UUID NOT NULL,
  revision BIGINT NOT NULL DEFAULT 1
    CHECK (revision BETWEEN 1 AND 9007199254740991),
  editor_json JSONB NOT NULL
    CHECK (jsonb_typeof(editor_json) = 'object' AND
           octet_length(editor_json::text) <= 20000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (shop_id,id),
  FOREIGN KEY (shop_id,owner_user_id)
    REFERENCES memberships(shop_id,user_id),
  CHECK (expires_at > created_at AND
         expires_at <= created_at + INTERVAL '7 days 1 minute')
);
CREATE INDEX commerce_held_carts_active_idx
  ON commerce_held_carts(shop_id,owner_user_id,expires_at,updated_at DESC);
ALTER TABLE commerce_held_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_held_carts FORCE ROW LEVEL SECURITY;
CREATE POLICY commerce_held_carts_shop_scope ON commerce_held_carts FOR ALL
  USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON commerce_held_carts FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON commerce_held_carts TO ozzyl_app;
-- Hold is a non-financial editor draft: NO invoice, payment, customer,
-- stock, reservation or refund rows are written by this schema.
