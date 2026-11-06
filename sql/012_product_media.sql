-- R02: shop-scoped metadata only. Original image bytes live in a private durable store.
-- Run AFTER the catalog (005/006), with the owner DB role. No existing migration is modified.
CREATE TABLE IF NOT EXISTS product_media (
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  object_key TEXT NOT NULL UNIQUE CHECK (object_key ~ '^[a-f0-9]{64}\.webp$'),
  mime_type TEXT NOT NULL DEFAULT 'image/webp' CHECK (mime_type = 'image/webp'),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 524288),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 1024),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 1024),
  content_sha256 TEXT NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  created_by UUID NOT NULL REFERENCES users(id),
  updated_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE INDEX IF NOT EXISTS product_media_updated_by_shop ON product_media(shop_id,updated_at DESC);
ALTER TABLE product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_media FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_media_tenant_scope ON product_media;
CREATE POLICY product_media_tenant_scope ON product_media FOR ALL
 USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Append-only idempotency / audit evidence: never update or delete this ledger.
CREATE TABLE IF NOT EXISTS product_media_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('UPLOAD','REMOVE')),
  request_key TEXT NOT NULL CHECK(length(request_key) BETWEEN 16 AND 100),
  request_hash TEXT NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  previous_key TEXT CHECK (previous_key IS NULL OR previous_key ~ '^[a-f0-9]{64}\.webp$'),
  next_key TEXT CHECK (next_key IS NULL OR next_key ~ '^[a-f0-9]{64}\.webp$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  UNIQUE(shop_id,product_id,request_key)
);
CREATE INDEX IF NOT EXISTS product_media_events_shop_product ON product_media_events(shop_id,product_id,created_at DESC);
ALTER TABLE product_media_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_media_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_media_events_tenant_scope ON product_media_events;
CREATE POLICY product_media_events_tenant_scope ON product_media_events FOR ALL
 USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

GRANT SELECT,INSERT,DELETE ON product_media TO ozzyl_app;
GRANT UPDATE(object_key,mime_type,byte_size,width,height,content_sha256,updated_by,updated_at) ON product_media TO ozzyl_app;
GRANT SELECT,INSERT ON product_media_events TO ozzyl_app;
