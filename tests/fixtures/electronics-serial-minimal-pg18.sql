-- Minimal, deliberately synthetic PDO source schema ONLY for the isolated
-- POS-ELEC-05 PostgreSQL 18 constraint proof. Not a deploy migration.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
CREATE TABLE shops(id UUID PRIMARY KEY);
CREATE TABLE users(id UUID PRIMARY KEY);
CREATE TABLE catalog_products(
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL, name TEXT NOT NULL,
  track_stock BOOLEAN NOT NULL,
  unit_code TEXT NOT NULL,
  stock_on_hand BIGINT NOT NULL DEFAULT 0,
  reserved_pieces BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(shop_id,id)
);
CREATE TABLE purchase_receipt_lines(
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  product_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  received_base_units BIGINT NOT NULL,
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE TABLE invoice_lines(
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  product_id UUID,
  quantity NUMERIC(12,3) NOT NULL,
  PRIMARY KEY(shop_id,id)
);
CREATE TABLE invoice_handover_lines(
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  invoice_line_id UUID NOT NULL,
  quantity NUMERIC(12,3) NOT NULL,
  PRIMARY KEY(shop_id,id)
);
CREATE TABLE warranty_claims(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  serial_number TEXT
);
