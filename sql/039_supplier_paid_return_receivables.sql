-- 039: Supplier paid/partly-paid physical returns; manual refund evidence only.
-- Forward-only. Never rewrite the original return, payment, payable or stock ledger.
-- Import gate: classify only legacy rows with independently reconcilable original
-- amount, per-line half-up amounts, source links and a unique stock counter-event.
ALTER TABLE purchase_supplier_returns ADD CONSTRAINT supplier_return_allocation_source_identity
  UNIQUE(shop_id,id,payable_id);
ALTER TABLE purchase_payables ADD CONSTRAINT payable_supplier_claim_identity
  UNIQUE(shop_id,id,supplier_id);

CREATE TABLE purchase_supplier_return_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  return_id UUID NOT NULL,
  payable_id UUID NOT NULL,
  ap_offset_minor BIGINT NOT NULL CHECK(ap_offset_minor BETWEEN 0 AND 9007199254740991),
  receivable_minor BIGINT NOT NULL CHECK(receivable_minor BETWEEN 0 AND 9007199254740991),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,return_id,payable_id)
    REFERENCES purchase_supplier_returns(shop_id,id,payable_id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,return_id),
  UNIQUE(shop_id,id,payable_id),
  UNIQUE(shop_id,return_id)
);
CREATE INDEX supplier_return_allocations_payable
  ON purchase_supplier_return_allocations(shop_id,payable_id,created_at,id);

CREATE TABLE purchase_supplier_refund_receivables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  return_allocation_id UUID NOT NULL,
  payable_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,return_allocation_id,payable_id)
    REFERENCES purchase_supplier_return_allocations(shop_id,id,payable_id),
  FOREIGN KEY(shop_id,payable_id,supplier_id)
    REFERENCES purchase_payables(shop_id,id,supplier_id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,return_allocation_id),
  UNIQUE(shop_id,return_allocation_id)
);
CREATE INDEX supplier_refund_receivables_payable
  ON purchase_supplier_refund_receivables(shop_id,payable_id,created_at,id);

-- A credit note may exist for AP-only returns (receivable_id NULL).
-- Status events append; an acknowledgment is not proof of money received.
CREATE TABLE purchase_supplier_credit_note_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  return_allocation_id UUID NOT NULL,
  return_id UUID NOT NULL,
  receivable_id UUID,
  supplier_note_reference TEXT NOT NULL CHECK(length(btrim(supplier_note_reference)) BETWEEN 1 AND 120),
  status TEXT NOT NULL CHECK(status IN ('ACKNOWLEDGED','DISPUTED','VOIDED')),
  issued_on DATE,
  detail TEXT CHECK(detail IS NULL OR length(btrim(detail)) BETWEEN 1 AND 300),
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,return_allocation_id,return_id)
    REFERENCES purchase_supplier_return_allocations(shop_id,id,return_id),
  FOREIGN KEY(shop_id,receivable_id,return_allocation_id)
    REFERENCES purchase_supplier_refund_receivables(shop_id,id,return_allocation_id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,return_allocation_id,supplier_note_reference,status)
);
CREATE INDEX supplier_credit_note_history
  ON purchase_supplier_credit_note_events(shop_id,return_allocation_id,recorded_at,id);

-- Record-only evidence: NO drawer inflow, bank book entry, GL or expense write.
CREATE TABLE purchase_supplier_refund_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  receivable_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  method TEXT NOT NULL CHECK(method IN ('CASH','MANUAL_MOBILE','MANUAL_BANK')),
  reference TEXT NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 120),
  received_at TIMESTAMPTZ NOT NULL,
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_only BOOLEAN NOT NULL DEFAULT true CHECK(recorded_only=true),
  FOREIGN KEY(shop_id,receivable_id)
    REFERENCES purchase_supplier_refund_receivables(shop_id,id),
  UNIQUE(shop_id,id)
);
CREATE INDEX supplier_refund_receipt_history
  ON purchase_supplier_refund_receipts(shop_id,receivable_id,recorded_at,id);

-- Reconcile EVERY legacy source row before classifying it. No blind backfill.
DO $$
BEGIN
  IF EXISTS (
    WITH paid AS (
      SELECT shop_id,payable_id,SUM(amount_minor) AS amount
      FROM purchase_supplier_payments GROUP BY shop_id,payable_id
    ), returned AS (
      SELECT shop_id,payable_id,SUM(credit_minor) AS amount
      FROM purchase_supplier_returns GROUP BY shop_id,payable_id
    )
    SELECT 1 FROM returned r JOIN purchase_payables p
      ON p.shop_id=r.shop_id AND p.id=r.payable_id
      LEFT JOIN paid x ON x.shop_id=r.shop_id AND x.payable_id=r.payable_id
    WHERE r.amount+COALESCE(x.amount,0)>p.original_amount_minor
  ) THEN
    RAISE EXCEPTION '039 LEGACY_RECONCILIATION_REQUIRED: total old return credits exceed proven unpaid AP';
  END IF;
  IF EXISTS (
    SELECT 1 FROM purchase_supplier_returns r
    LEFT JOIN stock_movements m ON m.shop_id=r.shop_id
      AND m.purchase_supplier_return_id=r.id AND m.kind='SUPPLIER_RETURN'
      AND m.product_id=r.product_id AND m.delta_pieces=-r.returned_base_units
      AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
    WHERE m.id IS NULL
  ) THEN
    RAISE EXCEPTION '039 LEGACY_RECONCILIATION_REQUIRED: missing/mismatched physical stock event';
  END IF;
  IF EXISTS (
    WITH ordered AS (
      SELECT r.id,r.credit_minor,
             r.returned_base_units,rl.received_base_units,rl.received_cost_minor,
             SUM(r.returned_base_units) OVER (
               PARTITION BY r.shop_id,r.purchase_receipt_line_id
               ORDER BY r.recorded_at,r.id ROWS UNBOUNDED PRECEDING
             ) AS cumulative
      FROM purchase_supplier_returns r
      JOIN purchase_receipt_lines rl ON rl.shop_id=r.shop_id
        AND rl.id=r.purchase_receipt_line_id
    )
    SELECT 1 FROM ordered
    WHERE cumulative>received_base_units OR
      credit_minor <> (
        floor((2::numeric*received_cost_minor*cumulative+received_base_units)/
          (2::numeric*received_base_units))
        - floor((2::numeric*received_cost_minor*(cumulative-returned_base_units)+received_base_units)/
          (2::numeric*received_base_units))
      )
  ) THEN
    RAISE EXCEPTION '039 LEGACY_RECONCILIATION_REQUIRED: source line quantity/poisha mismatch';
  END IF;
END $$;
-- Original returns are untouched; provable old returns were entirely AP offsets.
INSERT INTO purchase_supplier_return_allocations
  (shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by,created_at)
SELECT shop_id,id,payable_id,credit_minor,0,recorded_by,recorded_at
FROM purchase_supplier_returns ORDER BY recorded_at,id;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'purchase_supplier_return_allocations',
    'purchase_supplier_refund_receivables',
    'purchase_supplier_credit_note_events',
    'purchase_supplier_refund_receipts'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      t||'_shop',t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app',t);
    EXECUTE format('GRANT SELECT,INSERT ON %I TO ozzyl_app',t);
  END LOOP;
END $$;
-- Even a temporarily broadened table grant must not allow evidence rewrites.
CREATE FUNCTION prevent_supplier_039_evidence_rewrite()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_SUPPLIER_EVIDENCE' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION prevent_supplier_039_evidence_rewrite() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER supplier_allocation_immutable BEFORE UPDATE OR DELETE
  ON purchase_supplier_return_allocations FOR EACH ROW EXECUTE FUNCTION prevent_supplier_039_evidence_rewrite();
CREATE TRIGGER supplier_claim_immutable BEFORE UPDATE OR DELETE
  ON purchase_supplier_refund_receivables FOR EACH ROW EXECUTE FUNCTION prevent_supplier_039_evidence_rewrite();
CREATE TRIGGER supplier_note_immutable BEFORE UPDATE OR DELETE
  ON purchase_supplier_credit_note_events FOR EACH ROW EXECUTE FUNCTION prevent_supplier_039_evidence_rewrite();
CREATE TRIGGER supplier_refund_receipt_immutable BEFORE UPDATE OR DELETE
  ON purchase_supplier_refund_receipts FOR EACH ROW EXECUTE FUNCTION prevent_supplier_039_evidence_rewrite();

-- Defense-in-depth: normal invoker-rights triggers (NEVER SECURITY DEFINER).
-- A generic app-role direct SQL insert must not invent amounts or over-collect.
CREATE FUNCTION supplier_039_assert_allocation_insert()
RETURNS trigger LANGUAGE plpgsql AS $supplier039$
DECLARE v_credit BIGINT; v_original BIGINT; v_order UUID;
        v_paid NUMERIC; v_offset NUMERIC; v_due NUMERIC;
BEGIN
  SELECT r.credit_minor,p.original_amount_minor,p.order_id
    INTO v_credit,v_original,v_order
    FROM purchase_supplier_returns r
    JOIN purchase_payables p ON p.shop_id=r.shop_id AND p.id=r.payable_id
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.return_id AND r.payable_id=NEW.payable_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_039_SOURCE_NOT_FOUND' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM purchase_orders WHERE shop_id=NEW.shop_id AND id=v_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_039_ORDER_NOT_FOUND' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(SUM(amount_minor),0) INTO v_paid
    FROM purchase_supplier_payments WHERE shop_id=NEW.shop_id AND payable_id=NEW.payable_id;
  SELECT COALESCE(SUM(ap_offset_minor),0) INTO v_offset
    FROM purchase_supplier_return_allocations WHERE shop_id=NEW.shop_id AND payable_id=NEW.payable_id;
  v_due=v_original-v_paid-v_offset;
  IF v_due<0 OR NEW.ap_offset_minor<>LEAST(v_credit::numeric,v_due) OR
     NEW.receivable_minor<>v_credit-NEW.ap_offset_minor THEN
    RAISE EXCEPTION 'SUPPLIER_039_INVALID_AP_SPLIT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $supplier039$;
CREATE TRIGGER supplier_039_validate_allocation BEFORE INSERT
  ON purchase_supplier_return_allocations FOR EACH ROW EXECUTE FUNCTION supplier_039_assert_allocation_insert();

CREATE FUNCTION supplier_039_assert_claim_insert()
RETURNS trigger LANGUAGE plpgsql AS $supplier039$
DECLARE v_claim BIGINT;
BEGIN
  SELECT receivable_minor INTO v_claim FROM purchase_supplier_return_allocations
    WHERE shop_id=NEW.shop_id AND id=NEW.return_allocation_id AND payable_id=NEW.payable_id;
  IF NOT FOUND OR v_claim<=0 OR NEW.amount_minor<>v_claim THEN
    RAISE EXCEPTION 'SUPPLIER_039_INVALID_CLAIM_AMOUNT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $supplier039$;
CREATE TRIGGER supplier_039_validate_claim BEFORE INSERT
  ON purchase_supplier_refund_receivables FOR EACH ROW EXECUTE FUNCTION supplier_039_assert_claim_insert();

CREATE FUNCTION supplier_039_assert_refund_receipt_insert()
RETURNS trigger LANGUAGE plpgsql AS $supplier039$
DECLARE v_original BIGINT; v_order UUID; v_recorded NUMERIC;
BEGIN
  SELECT c.amount_minor,p.order_id INTO v_original,v_order
    FROM purchase_supplier_refund_receivables c
    JOIN purchase_payables p ON p.shop_id=c.shop_id AND p.id=c.payable_id
    WHERE c.shop_id=NEW.shop_id AND c.id=NEW.receivable_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_039_CLAIM_NOT_FOUND' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM purchase_orders WHERE shop_id=NEW.shop_id AND id=v_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_039_ORDER_NOT_FOUND' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(SUM(amount_minor),0) INTO v_recorded
    FROM purchase_supplier_refund_receipts WHERE shop_id=NEW.shop_id AND receivable_id=NEW.receivable_id;
  IF v_recorded+NEW.amount_minor>v_original THEN
    RAISE EXCEPTION 'SUPPLIER_039_REFUND_OVER_RECEIPT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $supplier039$;
CREATE TRIGGER supplier_039_validate_refund_receipt BEFORE INSERT
  ON purchase_supplier_refund_receipts FOR EACH ROW EXECUTE FUNCTION supplier_039_assert_refund_receipt_insert();

REVOKE ALL ON FUNCTION supplier_039_assert_allocation_insert(),
  supplier_039_assert_claim_insert(),supplier_039_assert_refund_receipt_insert()
  FROM PUBLIC;
-- These functions run as invoker triggers; no direct function execution is granted.
