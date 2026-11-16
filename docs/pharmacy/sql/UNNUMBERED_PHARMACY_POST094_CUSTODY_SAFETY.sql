-- A00-ONLY UNNUMBERED CANDIDATE. NEVER AUTO-APPLY OR DEPLOY.
-- Requires exact immutable 092/093/094 prerequisite checksums and a fresh A00 slot.
-- Reuses catalog_products + stock_movements as the ONLY physical stock ledger.
-- Real pharmacy approvals/production route remain OFF.
-- All new tables are immutable safety evidence, NOT another stock ledger.

CREATE TABLE pharmacy_lot_custody_actions (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('RECALL','EXPIRE_HOLD','QUARANTINE','DISPOSE')),
  pieces BIGINT NOT NULL CHECK(pieces BETWEEN 0 AND 1000000000),
  saleable_delta BIGINT NOT NULL,
  quarantine_delta BIGINT NOT NULL,
  physical_delta BIGINT NOT NULL,
  stock_movement_id UUID,
  reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
  evidence_reference TEXT NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 200),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,stock_movement_id),
  FOREIGN KEY(shop_id,product_id,batch_id)
    REFERENCES pharmacy_batches(shop_id,product_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES stock_movements(shop_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK(
    (kind IN ('RECALL','EXPIRE_HOLD','QUARANTINE') AND
      saleable_delta=-pieces AND quarantine_delta=pieces AND
      physical_delta=0 AND stock_movement_id IS NULL)
    OR
    (kind='DISPOSE' AND pieces>0 AND physical_delta=-pieces AND
      saleable_delta<=0 AND quarantine_delta<=0 AND
      saleable_delta+quarantine_delta=-pieces AND stock_movement_id IS NOT NULL)
  )
);
CREATE INDEX pharmacy_lot_actions_history
 ON pharmacy_lot_custody_actions(shop_id,batch_id,recorded_at,id);
ALTER TABLE pharmacy_lot_custody_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_lot_custody_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_lot_actions_shop ON pharmacy_lot_custody_actions FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_lot_custody_actions FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_lot_custody_actions TO ozzyl_app;
CREATE TRIGGER pharmacy_lot_action_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_lot_custody_actions FOR EACH ROW EXECUTE FUNCTION pharmacy092_events_immutable();

-- One immutable source and one already posted canonical supplier return.
-- Linked AP offset/refund receivable values come from SQL039; no money is received here.
CREATE TABLE pharmacy_supplier_lot_return_evidence (
  shop_id UUID NOT NULL,
  supplier_return_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_id UUID NOT NULL,
  purchase_receipt_line_id UUID NOT NULL,
  stock_movement_id UUID NOT NULL,
  returned_pieces BIGINT NOT NULL CHECK(returned_pieces BETWEEN 1 AND 1000000000),
  from_saleable BIGINT NOT NULL CHECK(from_saleable>=0),
  from_quarantine BIGINT NOT NULL CHECK(from_quarantine>=0),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 0 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,supplier_return_id),
  UNIQUE(shop_id,stock_movement_id),
  FOREIGN KEY(shop_id,supplier_return_id,product_id)
    REFERENCES purchase_supplier_returns(shop_id,id,product_id),
  FOREIGN KEY(shop_id,product_id,batch_id)
    REFERENCES pharmacy_batches(shop_id,product_id,id),
  FOREIGN KEY(shop_id,purchase_receipt_line_id,product_id)
    REFERENCES purchase_receipt_lines(shop_id,id,product_id),
  FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES stock_movements(shop_id,id),
  CHECK(from_saleable+from_quarantine=returned_pieces)
);
ALTER TABLE pharmacy_supplier_lot_return_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_supplier_lot_return_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_supplier_lot_return_shop ON pharmacy_supplier_lot_return_evidence FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_supplier_lot_return_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_supplier_lot_return_evidence TO ozzyl_app;
CREATE TRIGGER pharmacy_supplier_lot_return_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_supplier_lot_return_evidence FOR EACH ROW EXECUTE FUNCTION pharmacy092_events_immutable();

-- Merchant may submit an operator credential request; only a separate
-- independently provisioned regulatory administrator may resolve it.
-- Current pharmacy_operator_approvals remains nonmerchant-writable and OFF.
CREATE TABLE pharmacy_operator_verification_requests (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  operator_user_id UUID NOT NULL REFERENCES users(id),
  requested_by UUID NOT NULL REFERENCES users(id),
  credential_reference TEXT NOT NULL CHECK(length(btrim(credential_reference)) BETWEEN 8 AND 180),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK(status IN ('PENDING','VERIFIED','REJECTED','REVOKED')),
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  authority_reference TEXT,
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  CHECK(
    (status='PENDING' AND verified_by IS NULL AND verified_at IS NULL AND authority_reference IS NULL)
    OR
    (status<>'PENDING' AND verified_by IS NOT NULL AND verified_at IS NOT NULL
      AND length(btrim(authority_reference)) BETWEEN 8 AND 180)
  )
);
CREATE UNIQUE INDEX pharmacy_operator_one_pending
 ON pharmacy_operator_verification_requests(shop_id,operator_user_id)
 WHERE status='PENDING';
ALTER TABLE pharmacy_operator_verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_operator_verification_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_operator_request_shop ON pharmacy_operator_verification_requests FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_operator_verification_requests FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON pharmacy_operator_verification_requests TO ozzyl_app;

CREATE OR REPLACE FUNCTION pharmacy_post094_guard_operator_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF session_user='ozzyl_app' THEN
      RAISE EXCEPTION 'PHARMACY_INDEPENDENT_OPERATOR_AUTHORITY_REQUIRED' USING ERRCODE='42501';
    END IF;
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'PHARMACY_OPERATOR_REQUEST_DELETE_FORBIDDEN' USING ERRCODE='23514';
    END IF;
    IF ROW(NEW.shop_id,NEW.id,NEW.operator_user_id,NEW.requested_by,
           NEW.credential_reference,NEW.requested_at)
       IS DISTINCT FROM
       ROW(OLD.shop_id,OLD.id,OLD.operator_user_id,OLD.requested_by,
           OLD.credential_reference,OLD.requested_at)
       THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_REQUEST_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF NEW.status=OLD.status OR OLD.status<>'PENDING' AND NEW.status<>'REVOKED'
      THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_INVALID_TRANSITION' USING ERRCODE='23514';
    END IF;
    IF NEW.verified_by=NEW.requested_by OR NEW.verified_by=NEW.operator_user_id THEN
      RAISE EXCEPTION 'PHARMACY_OPERATOR_SELF_APPROVAL_FORBIDDEN' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status<>'PENDING' OR NEW.verified_by IS NOT NULL OR NEW.verified_at IS NOT NULL
     OR NEW.authority_reference IS NOT NULL THEN
    RAISE EXCEPTION 'PHARMACY_MERCHANT_APPROVAL_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM memberships m
    WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.requested_by
      AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL
  ) OR NOT EXISTS(
    SELECT 1 FROM memberships m
    WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.operator_user_id
      AND m.active AND m.role IN ('OWNER','CASHIER')
      AND m.invite_revoked_at IS NULL
  ) THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_MEMBERSHIP_INVALID' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_operator_request() FROM PUBLIC;
CREATE TRIGGER pharmacy_operator_request_guard BEFORE INSERT OR UPDATE OR DELETE
 ON pharmacy_operator_verification_requests FOR EACH ROW
 EXECUTE FUNCTION pharmacy_post094_guard_operator_request();

-- Append-only operator verification transitions (request, independent grant,
-- rejection and revocation). Merchant cannot write this evidence table.
CREATE TABLE pharmacy_operator_verification_events (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  request_id UUID NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK(new_status IN ('PENDING','VERIFIED','REJECTED','REVOKED')),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  authority_reference TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,request_id)
    REFERENCES pharmacy_operator_verification_requests(shop_id,id)
);
CREATE INDEX pharmacy_operator_event_history
 ON pharmacy_operator_verification_events(shop_id,request_id,recorded_at,id);
ALTER TABLE pharmacy_operator_verification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_operator_verification_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_operator_events_shop ON pharmacy_operator_verification_events FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_operator_verification_events FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_operator_verification_events TO ozzyl_app;
CREATE TRIGGER pharmacy_operator_event_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_operator_verification_events FOR EACH ROW
 EXECUTE FUNCTION pharmacy092_events_immutable();

CREATE OR REPLACE FUNCTION pharmacy_post094_record_operator_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  INSERT INTO pharmacy_operator_verification_events(
     shop_id,request_id,previous_status,new_status,actor_user_id,authority_reference)
    VALUES(NEW.shop_id,NEW.id,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.status END,
      NEW.status,CASE WHEN TG_OP='INSERT' THEN NEW.requested_by ELSE NEW.verified_by END,
      NEW.authority_reference);
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_record_operator_transition() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_operator_transitions
 AFTER INSERT OR UPDATE ON pharmacy_operator_verification_requests
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_record_operator_transition();

-- An active operator approval is not valid without the latest independently
-- VERIFIED request. Revocation or rejection fences future SALES immediately.
CREATE OR REPLACE FUNCTION pharmacy_post094_guard_operator_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF NEW.active AND NOT EXISTS(
    SELECT 1 FROM pharmacy_operator_verification_requests v
      WHERE v.shop_id=NEW.shop_id AND v.operator_user_id=NEW.user_id
       AND v.status='VERIFIED' AND v.verified_by IS NOT NULL
       AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
       AND v.verified_at IS NOT NULL
       AND NOT EXISTS(
         SELECT 1 FROM pharmacy_operator_verification_requests later
           WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
            AND (later.requested_at,later.id)>(v.requested_at,v.id)
       )
  ) THEN
    RAISE EXCEPTION 'PHARMACY_INDEPENDENT_OPERATOR_VERIFICATION_REQUIRED'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_operator_approval() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_operator_approval_guard
 BEFORE INSERT OR UPDATE ON pharmacy_operator_approvals
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_guard_operator_approval();

-- Non-GRN medicine stock-in can NEVER be generated by generic POS SQL.
-- Confirmed medical batch rows must cite an actual immutable GRN receipt line.
CREATE OR REPLACE FUNCTION pharmacy_post094_guard_batch_grn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF NEW.purchase_receipt_line_id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_batch_grn() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_batch_grn_required BEFORE INSERT ON pharmacy_batches
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_guard_batch_grn();

-- Reject unapproved/unknown stock adjustments at the physical ledger authority.
-- The immutable 092 and 094 original-return logic remains unchanged.
CREATE OR REPLACE FUNCTION pharmacy_post094_guard_stock_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_action pharmacy_lot_custody_actions%ROWTYPE; v_return record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
    THEN RETURN NEW; END IF;
  IF NEW.kind='IN' THEN
    RAISE EXCEPTION 'PHARMACY_UNPROVENANCED_IN_FORBIDDEN' USING ERRCODE='23514';
  ELSIF NEW.kind='PURCHASE' THEN
    IF NEW.purchase_receipt_line_id IS NULL OR NOT EXISTS(
      SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
       AND b.product_id=NEW.product_id
       AND b.purchase_receipt_line_id=NEW.purchase_receipt_line_id)
    THEN RAISE EXCEPTION 'PHARMACY_PURCHASE_ORIGINAL_LOT_MISSING' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='SALE' THEN
    IF NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_verification_requests v
      WHERE v.shop_id=NEW.shop_id AND v.operator_user_id=NEW.actor_user_id
        AND v.status='VERIFIED' AND v.verified_by IS NOT NULL
        AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
        AND NOT EXISTS(
          SELECT 1 FROM pharmacy_operator_verification_requests later
          WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
            AND (later.requested_at,later.id)>(v.requested_at,v.id))
    ) THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_CURRENT_VERIFICATION_REQUIRED'
         USING ERRCODE='23514'; END IF;
    IF EXISTS(
      SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
      AND b.product_id=NEW.product_id AND b.saleable_pieces>0 AND
      (b.purchase_receipt_line_id IS NULL OR b.recalled OR
        b.expires_on <= (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
    ) THEN RAISE EXCEPTION 'PHARMACY_UNSAFE_LOT_REQUIRES_HOLD' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='DAMAGE' THEN
    SELECT * INTO v_action FROM pharmacy_lot_custody_actions a
     WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id
       AND a.product_id=NEW.product_id AND a.kind='DISPOSE';
    IF v_action.id IS NULL OR v_action.physical_delta<>NEW.delta_pieces
      OR NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NOT NULL
    THEN RAISE EXCEPTION 'PHARMACY_APPROVED_LOT_DISPOSAL_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='SUPPLIER_RETURN' THEN
    SELECT * INTO v_return FROM purchase_supplier_returns r
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id
       AND r.product_id=NEW.product_id;
    IF v_return.id IS NULL OR NEW.delta_pieces>=0 OR
       v_return.returned_base_units<>-NEW.delta_pieces OR
       v_return.stock_before<>NEW.before_pieces OR
       v_return.stock_after<>NEW.after_pieces OR NOT EXISTS(
        SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
          AND b.product_id=NEW.product_id
          AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id
       )
      THEN RAISE EXCEPTION 'PHARMACY_EXACT_GRN_SUPPLIER_RETURN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind NOT IN ('RETURN','VOID','REFUND') THEN
    RAISE EXCEPTION 'PHARMACY_UNDOCUMENTED_STOCK_CORRECTION_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_stock_movement() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_stock_guard BEFORE INSERT ON stock_movements
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_guard_stock_movement();

-- Recreate only the trigger predicate, not the original SQL092/094 function:
-- the new custody handlers own DISPOSE and SUPPLIER_RETURN without double debit.
DROP TRIGGER pharmacy092_stock_movement ON stock_movements;
CREATE TRIGGER pharmacy092_stock_movement AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind NOT IN ('PURCHASE','DAMAGE','SUPPLIER_RETURN')
   AND (NEW.kind<>'RETURN' OR NEW.pharmacy_original_sale_movement_id IS NULL))
 EXECUTE FUNCTION pharmacy092_apply_canonical_movement();

CREATE OR REPLACE FUNCTION pharmacy_post094_apply_supplier_lot_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_return record; v_batch pharmacy_batches%ROWTYPE;
 v_split record; v_take_hold bigint; v_take_sale bigint; v_pieces bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
    THEN RETURN NEW; END IF;
  SELECT * INTO v_return FROM purchase_supplier_returns
   WHERE shop_id=NEW.shop_id AND id=NEW.purchase_supplier_return_id
     AND product_id=NEW.product_id FOR SHARE;
  IF v_return.id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_split FROM purchase_supplier_return_allocations
    WHERE shop_id=NEW.shop_id AND return_id=v_return.id
       AND payable_id=v_return.payable_id FOR SHARE;
  IF v_split.id IS NULL OR
    v_split.ap_offset_minor+v_split.receivable_minor<>v_return.credit_minor THEN
    RAISE EXCEPTION 'PHARMACY_SUPPLIER_AP_CREDIT_DRIFT' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_batch FROM pharmacy_batches b
    WHERE b.shop_id=NEW.shop_id AND b.product_id=NEW.product_id
      AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id FOR UPDATE;
  v_pieces=-NEW.delta_pieces;
  IF v_batch.id IS NULL OR v_pieces<=0 OR
    v_batch.saleable_pieces+v_batch.quarantined_pieces<v_pieces
    THEN RAISE EXCEPTION 'PHARMACY_EXACT_LOT_SUPPLIER_SHORTFALL' USING ERRCODE='23514';
  END IF;
  v_take_hold=LEAST(v_batch.quarantined_pieces,v_pieces);
  v_take_sale=v_pieces-v_take_hold;
  UPDATE pharmacy_batches
    SET saleable_pieces=saleable_pieces-v_take_sale,
      quarantined_pieces=quarantined_pieces-v_take_hold
    WHERE shop_id=NEW.shop_id AND id=v_batch.id;
  INSERT INTO pharmacy_supplier_lot_return_evidence(
      shop_id,supplier_return_id,product_id,batch_id,purchase_receipt_line_id,
      stock_movement_id,returned_pieces,from_saleable,from_quarantine,credit_minor)
    VALUES(NEW.shop_id,v_return.id,NEW.product_id,v_batch.id,
      v_return.purchase_receipt_line_id,NEW.id,v_pieces,v_take_sale,
      v_take_hold,v_return.credit_minor);
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_apply_supplier_lot_return() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_supplier_return AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind='SUPPLIER_RETURN')
 EXECUTE FUNCTION pharmacy_post094_apply_supplier_lot_return();

-- Explicit source per multi-event physical return: one source at most per
-- immutable partial-return event. Replays must reuse the same idempotency result.
CREATE UNIQUE INDEX pharmacy_post094_return_source_once
 ON stock_movements(shop_id,order_partial_return_id,invoice_line_id,
   pharmacy_original_sale_movement_id)
 WHERE kind='RETURN' AND pharmacy_original_sale_movement_id IS NOT NULL;

-- Owner-only restriction. Recall cannot be undone by merchant or by this API.
-- Quarantine is an internal classification: physical stock does not change.
CREATE OR REPLACE FUNCTION pharmacy_post094_hold_lot(
  p_shop UUID,p_batch UUID,p_kind TEXT,p_reason TEXT,p_evidence TEXT,p_actor UUID
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_batch pharmacy_batches%ROWTYPE; v_product UUID; v_id UUID;
 v_pieces bigint;
BEGIN
  IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
    THEN RAISE EXCEPTION 'PHARMACY_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
  IF p_kind NOT IN ('RECALL','QUARANTINE','EXPIRE_HOLD') OR
     length(btrim(p_reason)) NOT BETWEEN 8 AND 300 OR
     length(btrim(p_evidence)) NOT BETWEEN 8 AND 200
    THEN RAISE EXCEPTION 'PHARMACY_CUSTODY_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships m WHERE m.shop_id=p_shop
    AND m.user_id=p_actor AND m.role='OWNER' AND m.active
    AND m.invite_revoked_at IS NULL FOR SHARE)
    THEN RAISE EXCEPTION 'PHARMACY_CUSTODY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT product_id INTO v_product FROM pharmacy_batches
    WHERE shop_id=p_shop AND id=p_batch;
  IF v_product IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_BATCH_NOT_FOUND' USING ERRCODE='23503'; END IF;
  PERFORM 1 FROM catalog_products WHERE shop_id=p_shop AND id=v_product FOR UPDATE;
  SELECT * INTO v_batch FROM pharmacy_batches WHERE shop_id=p_shop AND id=p_batch FOR UPDATE;
  IF p_kind='EXPIRE_HOLD' AND v_batch.expires_on >
     (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
    THEN RAISE EXCEPTION 'PHARMACY_BATCH_NOT_EXPIRED' USING ERRCODE='23514'; END IF;
  IF p_kind='RECALL' AND v_batch.recalled
    THEN RAISE EXCEPTION 'PHARMACY_BATCH_ALREADY_RECALLED' USING ERRCODE='23514'; END IF;
  v_pieces=v_batch.saleable_pieces;
  IF v_pieces=0 AND p_kind<>'RECALL'
    THEN RAISE EXCEPTION 'PHARMACY_BATCH_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
  UPDATE pharmacy_batches
    SET saleable_pieces=0,quarantined_pieces=quarantined_pieces+v_pieces,
      recalled=(recalled OR p_kind='RECALL')
    WHERE shop_id=p_shop AND id=p_batch;
  INSERT INTO pharmacy_lot_custody_actions(
     shop_id,product_id,batch_id,kind,pieces,saleable_delta,quarantine_delta,
     physical_delta,reason,evidence_reference,actor_user_id)
   VALUES(p_shop,v_product,p_batch,p_kind,v_pieces,-v_pieces,v_pieces,0,
     p_reason,p_evidence,p_actor) RETURNING id INTO v_id;
  INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
   VALUES(p_shop,p_actor,'PHARMACY_BATCH_RESTRICTED',p_batch,
      jsonb_build_object('actionId',v_id,'kind',p_kind,'pieces',v_pieces,
        'evidenceReference',p_evidence));
  RETURN v_id;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_hold_lot(UUID,UUID,TEXT,TEXT,TEXT,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pharmacy_post094_hold_lot(UUID,UUID,TEXT,TEXT,TEXT,UUID) TO ozzyl_app;

-- Controlled physical expiry/damage write-off. The only physical decrement is
-- catalog_products + one existing canonical stock_movements DAMAGE row.
-- No invoice, supplier bank receipt, or second stock movement table is created.
CREATE OR REPLACE FUNCTION pharmacy_post094_dispose_lot(
  p_shop UUID,p_batch UUID,p_pieces BIGINT,p_reason TEXT,p_evidence TEXT,p_actor UUID
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_batch pharmacy_batches%ROWTYPE; v_product record; v_product_id UUID;
 v_movement UUID; v_action UUID; v_sale bigint; v_hold bigint; v_day date;
BEGIN
  IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
    THEN RAISE EXCEPTION 'PHARMACY_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
  IF p_pieces NOT BETWEEN 1 AND 1000000000 OR
     length(btrim(p_reason)) NOT BETWEEN 8 AND 300 OR
     length(btrim(p_evidence)) NOT BETWEEN 8 AND 200
    THEN RAISE EXCEPTION 'PHARMACY_DISPOSAL_EVIDENCE_INVALID' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships m
    JOIN pharmacy_operator_approvals a ON a.shop_id=m.shop_id AND a.user_id=m.user_id
    WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER'
      AND m.active AND m.invite_revoked_at IS NULL AND a.active
      AND EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests v
        WHERE v.shop_id=p_shop AND v.operator_user_id=p_actor
         AND v.status='VERIFIED' AND v.verified_by IS NOT NULL
         AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
         AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later
           WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
             AND (later.requested_at,later.id)>(v.requested_at,v.id)))
    FOR SHARE OF m,a) THEN
    RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT product_id INTO v_product_id FROM pharmacy_batches
    WHERE shop_id=p_shop AND id=p_batch;
  IF v_product_id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_BATCH_NOT_FOUND' USING ERRCODE='23503'; END IF;
  SELECT stock_on_hand,reserved_pieces,track_stock,unit_code
   INTO v_product FROM catalog_products
   WHERE shop_id=p_shop AND id=v_product_id FOR UPDATE;
  SELECT * INTO v_batch FROM pharmacy_batches
   WHERE shop_id=p_shop AND id=p_batch FOR UPDATE;
  v_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  IF NOT v_product.track_stock OR v_product.unit_code<>'PCS' OR
     v_batch.saleable_pieces+v_batch.quarantined_pieces<p_pieces OR
     v_product.stock_on_hand-v_product.reserved_pieces<p_pieces OR
     NOT (v_batch.recalled OR v_batch.expires_on<=v_day OR v_batch.quarantined_pieces>=p_pieces)
     THEN RAISE EXCEPTION 'PHARMACY_DISPOSAL_STOCK_OR_HOLD_INVALID' USING ERRCODE='23514'; END IF;
  v_hold=LEAST(v_batch.quarantined_pieces,p_pieces);
  v_sale=p_pieces-v_hold;
  v_movement=gen_random_uuid();
  INSERT INTO pharmacy_lot_custody_actions(
    shop_id,product_id,batch_id,kind,pieces,saleable_delta,quarantine_delta,
    physical_delta,stock_movement_id,reason,evidence_reference,actor_user_id)
   VALUES(p_shop,v_product_id,p_batch,'DISPOSE',p_pieces,-v_sale,-v_hold,-p_pieces,
     v_movement,p_reason,p_evidence,p_actor) RETURNING id INTO v_action;
  UPDATE pharmacy_batches
    SET saleable_pieces=saleable_pieces-v_sale,
      quarantined_pieces=quarantined_pieces-v_hold
    WHERE shop_id=p_shop AND id=p_batch;
  UPDATE catalog_products
    SET stock_on_hand=stock_on_hand-p_pieces,updated_at=now()
    WHERE shop_id=p_shop AND id=v_product_id;
  INSERT INTO stock_movements(id,shop_id,product_id,actor_user_id,kind,
     delta_pieces,before_pieces,after_pieces,reason)
   VALUES(v_movement,p_shop,v_product_id,p_actor,'DAMAGE',
     -p_pieces,v_product.stock_on_hand,v_product.stock_on_hand-p_pieces,p_reason);
  INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
   VALUES(p_shop,p_actor,'PHARMACY_CONTROLLED_DISPOSAL',p_batch,
     jsonb_build_object('actionId',v_action,'movementId',v_movement,'pieces',p_pieces,
       'evidenceReference',p_evidence,'saleableRemoved',v_sale,'quarantinedRemoved',v_hold));
  RETURN v_action;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_dispose_lot(UUID,UUID,BIGINT,TEXT,TEXT,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pharmacy_post094_dispose_lot(UUID,UUID,BIGINT,TEXT,TEXT,UUID) TO ozzyl_app;

-- A00 MUST verify all existing pharmacy batches, refunds and stock movement
-- histories. Any orphan or unsafe lot remains non-sellable pending manual audit;
-- never synthesize a GRN, DGDA approval, original SALE, or refund evidence.
