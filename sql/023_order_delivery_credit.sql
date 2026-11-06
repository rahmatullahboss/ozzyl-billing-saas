-- 023: Tracked credit sales / delivery (additive, shop-scoped). Follows 021 discount and 022 customers.
-- Apply after 020. Old invoices, payment amounts, stock and movement identities are untouched.
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS tracked_order BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS customer_name TEXT,
  ADD COLUMN IF NOT EXISTS customer_phone TEXT,
  ADD COLUMN IF NOT EXISTS customer_note TEXT,
  ADD COLUMN IF NOT EXISTS handover_method TEXT,
  ADD COLUMN IF NOT EXISTS expected_delivery_on DATE,
  ADD COLUMN IF NOT EXISTS payment_due_on DATE,
  ADD COLUMN IF NOT EXISTS delivery_note TEXT,
  ADD COLUMN IF NOT EXISTS delivery_stage TEXT NOT NULL DEFAULT 'FULFILLED',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoice_order_paid_bounds') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoice_order_paid_bounds CHECK (paid_minor BETWEEN 0 AND total_minor);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoice_order_metadata_shape') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoice_order_metadata_shape CHECK (
      (NOT tracked_order) OR
      (char_length(btrim(customer_name)) BETWEEN 1 AND 120
       AND char_length(btrim(customer_phone)) BETWEEN 8 AND 24
       AND handover_method IN ('TAKE_NOW','PICKUP_LATER','SHIP_LATER')
       AND delivery_stage IN ('PENDING','READY','PARTIAL','FULFILLED','CANCELLED')
       AND (delivery_note IS NULL OR char_length(delivery_note)<=500))
    );
  END IF;
END $$;
ALTER TABLE invoice_lines
  ADD COLUMN IF NOT EXISTS requires_delivery BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS delivered_quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reserved_pieces BIGINT NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoice_line_delivery_bounds') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT invoice_line_delivery_bounds CHECK (
      delivered_quantity >= 0 AND delivered_quantity <= quantity AND
      reserved_pieces BETWEEN 0 AND 1000000000 AND
      (requires_delivery OR (delivered_quantity=0 AND reserved_pieces=0))
    );
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_shop_invoice_id_identity
  ON invoice_lines(shop_id,invoice_id,id);
ALTER TABLE invoice_payments
  ADD COLUMN IF NOT EXISTS received_on DATE,
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS received_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS reference TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoice_payment_reference_bounds') THEN
    ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payment_reference_bounds
      CHECK(reference IS NULL OR char_length(reference)<=160);
  END IF;
END $$;
-- Historic payment rows retain NULL actual collection dates; report falls back to invoice issued Dhaka date.
CREATE INDEX IF NOT EXISTS invoice_payments_collection_day ON invoice_payments(shop_id,received_on,invoice_id);
CREATE INDEX IF NOT EXISTS invoices_order_delivery_date ON invoices(shop_id,expected_delivery_on,id) WHERE tracked_order;
CREATE INDEX IF NOT EXISTS invoices_order_payment_due ON invoices(shop_id,payment_due_on,id) WHERE tracked_order AND payment_due_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoices_order_customer ON invoices(shop_id,customer_phone,id) WHERE tracked_order;
CREATE INDEX IF NOT EXISTS invoices_order_stage ON invoices(shop_id,delivery_stage,created_at DESC) WHERE tracked_order;

ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS reserved_pieces BIGINT NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='catalog_reserved_stock_bounds') THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_reserved_stock_bounds
      CHECK(reserved_pieces BETWEEN 0 AND stock_on_hand);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS invoice_handovers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  handed_over_on DATE NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  recipient_name TEXT CHECK(recipient_name IS NULL OR char_length(btrim(recipient_name)) BETWEEN 1 AND 120),
  recipient_phone TEXT CHECK(recipient_phone IS NULL OR char_length(btrim(recipient_phone)) BETWEEN 8 AND 24),
  note TEXT CHECK(note IS NULL OR char_length(note)<=500),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,invoice_id)
);
CREATE TABLE IF NOT EXISTS invoice_handover_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  handover_id UUID NOT NULL,
  invoice_line_id UUID NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK(quantity>0),
  FOREIGN KEY(shop_id,handover_id,invoice_id) REFERENCES invoice_handovers(shop_id,id,invoice_id),
  FOREIGN KEY(shop_id,invoice_id,invoice_line_id) REFERENCES invoice_lines(shop_id,invoice_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,handover_id,invoice_line_id)
);
-- Older isolated QA revisions may already contain the handover table without
-- its composite identity constraint. A repeatable nonpartial UNIQUE index is
-- sufficient for tenant-safe foreign keys, without changing historical rows.
CREATE UNIQUE INDEX IF NOT EXISTS invoice_handover_lines_shop_identity
  ON invoice_handover_lines(shop_id,id);
-- Agent 02 inserts immutable lines with (shop_id,handover_id,invoice_line_id,quantity).
-- Populate invoice_id from the parent, then enforce BOTH composite same-invoice FKs.
CREATE OR REPLACE FUNCTION set_order_handover_line_invoice() RETURNS trigger
LANGUAGE plpgsql AS $handover_identity$
DECLARE parent_invoice UUID;
BEGIN
  SELECT invoice_id INTO parent_invoice FROM invoice_handovers
    WHERE shop_id=NEW.shop_id AND id=NEW.handover_id;
  IF parent_invoice IS NULL THEN
    RAISE EXCEPTION 'Handover parent missing in shop' USING ERRCODE='23503';
  END IF;
  IF NEW.invoice_id IS NOT NULL AND NEW.invoice_id<>parent_invoice THEN
    RAISE EXCEPTION 'Handover line belongs to different invoice' USING ERRCODE='23503';
  END IF;
  NEW.invoice_id := parent_invoice;
  RETURN NEW;
END $handover_identity$;
DROP TRIGGER IF EXISTS trg_order_handover_line_invoice ON invoice_handover_lines;
CREATE TRIGGER trg_order_handover_line_invoice BEFORE INSERT ON invoice_handover_lines
  FOR EACH ROW EXECUTE FUNCTION set_order_handover_line_invoice();
CREATE INDEX IF NOT EXISTS invoice_handovers_invoice_date ON invoice_handovers(shop_id,invoice_id,recorded_at,id);
CREATE INDEX IF NOT EXISTS invoice_handover_lines_invoice ON invoice_handover_lines(shop_id,invoice_id,invoice_line_id);

-- Canonical tracked SALE identity is the individual immutable handover-line UUID.
-- Legacy SALE/VOID events keep a separate uniqueness fence, unchanged for old rows.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS handover_line_id UUID;
DO $stock_identity_migration$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='stock_movement_handover_line_fk') THEN
    ALTER TABLE stock_movements ADD CONSTRAINT stock_movement_handover_line_fk
      FOREIGN KEY(shop_id,handover_line_id) REFERENCES invoice_handover_lines(shop_id,id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='stock_movement_handover_sale_only') THEN
    ALTER TABLE stock_movements ADD CONSTRAINT stock_movement_handover_sale_only
      CHECK(handover_line_id IS NULL OR kind='SALE');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='stock_movements_shop_id_invoice_line_id_kind_key') THEN
    ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_shop_id_invoice_line_id_kind_key;
  END IF;
END $stock_identity_migration$;
-- An early isolated QA draft created these names with handover_id instead of
-- canonical handover_line_id. IF NOT EXISTS alone would leave wrong indexes
-- in place, incorrectly rejecting a second partial delivery. Drop ONLY the
-- obsolete definitions, transactionally, while retaining correct indexes.
DO $stock_index_upgrade$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public'
      AND tablename='stock_movements' AND indexname='stock_legacy_movement_unique'
      AND indexdef NOT LIKE '%handover_line_id%') THEN
    DROP INDEX public.stock_legacy_movement_unique;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public'
      AND tablename='stock_movements' AND indexname='stock_handover_sale_unique'
      AND indexdef NOT LIKE '%handover_line_id%') THEN
    DROP INDEX public.stock_handover_sale_unique;
  END IF;
END $stock_index_upgrade$;
CREATE UNIQUE INDEX IF NOT EXISTS stock_legacy_movement_unique
  ON stock_movements(shop_id,invoice_line_id,kind)
  WHERE invoice_line_id IS NOT NULL AND handover_line_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS stock_handover_sale_unique
  ON stock_movements(shop_id,handover_line_id) WHERE handover_line_id IS NOT NULL;
-- Never associate a movement with a line/product other than its handover's actual line.
CREATE OR REPLACE FUNCTION validate_order_stock_handover_movement() RETURNS trigger
LANGUAGE plpgsql AS $stock_line_identity$
DECLARE expected_line UUID; expected_product UUID;
BEGIN
  IF NEW.handover_line_id IS NOT NULL THEN
    SELECT h.invoice_line_id,l.product_id INTO expected_line,expected_product
    FROM invoice_handover_lines h
    JOIN invoice_lines l ON l.shop_id=h.shop_id AND l.id=h.invoice_line_id
    WHERE h.shop_id=NEW.shop_id AND h.id=NEW.handover_line_id;
    IF expected_line IS NULL OR expected_line IS DISTINCT FROM NEW.invoice_line_id
      OR expected_product IS DISTINCT FROM NEW.product_id THEN
      RAISE EXCEPTION 'Stock movement handover line or product mismatch'
        USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $stock_line_identity$;
DROP TRIGGER IF EXISTS trg_order_stock_handover_movement ON stock_movements;
CREATE TRIGGER trg_order_stock_handover_movement
  BEFORE INSERT OR UPDATE OF handover_line_id,invoice_line_id,product_id ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION validate_order_stock_handover_movement();

ALTER TABLE invoice_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_handovers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_handovers_shop_scope ON invoice_handovers;
CREATE POLICY invoice_handovers_shop_scope ON invoice_handovers FOR ALL
  USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE invoice_handover_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_handover_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_handover_lines_shop_scope ON invoice_handover_lines;
CREATE POLICY invoice_handover_lines_shop_scope ON invoice_handover_lines FOR ALL
  USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT SELECT,INSERT ON invoice_handovers,invoice_handover_lines TO ozzyl_app;
GRANT UPDATE(paid_minor,delivery_stage,updated_at) ON invoices TO ozzyl_app;
GRANT UPDATE(delivered_quantity,reserved_pieces) ON invoice_lines TO ozzyl_app;
GRANT UPDATE(reserved_pieces) ON catalog_products TO ozzyl_app;
-- Safety fence: legacy /bills/:id/void must NEVER void a tracked order.
-- In a legacy-void transaction, any attempted stock reversals roll back with this failure.
-- The dedicated cancel path first releases reservations, then sets CANCELLED in one transaction.
CREATE OR REPLACE FUNCTION protect_tracked_order_void() RETURNS trigger
LANGUAGE plpgsql AS $tracked_void$
BEGIN
  IF OLD.tracked_order AND OLD.status='POSTED' AND NEW.status='VOIDED' THEN
    IF NEW.delivery_stage IS DISTINCT FROM 'CANCELLED'
       OR OLD.paid_minor<>0
       OR EXISTS(
         SELECT 1 FROM invoice_lines l
         WHERE l.shop_id=OLD.shop_id AND l.invoice_id=OLD.id
           AND (l.delivered_quantity>0 OR l.reserved_pieces>0)
       ) THEN
      RAISE EXCEPTION 'Tracked order requires safe cancellation' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $tracked_void$;
DROP TRIGGER IF EXISTS trg_protect_tracked_order_void ON invoices;
CREATE TRIGGER trg_protect_tracked_order_void
  BEFORE UPDATE OF status ON invoices FOR EACH ROW
  EXECUTE FUNCTION protect_tracked_order_void();

-- No new UPDATE/DELETE permissions on immutable payment, handover, or stock movement events.
