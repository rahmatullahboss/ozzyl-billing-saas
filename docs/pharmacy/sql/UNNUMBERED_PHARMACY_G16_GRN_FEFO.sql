-- A00 UNNUMBERED, apply only AFTER G16 schema and post094 pharmacy safety.
-- Scope: fresh original GRN and immediate FEFO sales, no transfers or reservations.
-- Current physical quantity stays in the existing pharmacy_batches; location is
-- derived from the immutable canonical GRN movement and G16 event. No new ledger.
CREATE VIEW public.pharmacy_original_grn_locations WITH (security_invoker=true) AS
 SELECT b.shop_id,b.id AS batch_id,b.product_id,b.purchase_receipt_line_id,
        m.location_id,m.id AS original_movement_id,e.id AS original_location_event_id
 FROM public.pharmacy_batches b
 JOIN public.stock_movements m ON m.shop_id=b.shop_id AND m.product_id=b.product_id
   AND m.purchase_receipt_line_id=b.purchase_receipt_line_id AND m.kind='PURCHASE'
 JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id
   AND e.location_id=m.location_id AND e.source_kind='GRN'
   AND e.source_id=m.purchase_receipt_line_id AND e.delta_physical_base=m.delta_pieces
   AND e.delta_reserved_base=0 AND e.actor_user_id=m.actor_user_id
 JOIN public.pharmacy_batch_events be ON be.shop_id=b.shop_id AND be.batch_id=b.id
   AND be.stock_movement_id=m.id AND be.kind='RECEIVE' AND be.pieces=m.delta_pieces
 WHERE m.location_id IS NOT NULL;
REVOKE ALL ON public.pharmacy_original_grn_locations FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_original_grn_locations TO ozzyl_app;

-- A canonical location event for an enrolled medicine may currently ONLY be
-- the original GRN or immediate SALE. Do not admit unsupported stock changes.
CREATE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind NOT IN('GRN','SALE') OR NEW.delta_reserved_base<>0
   OR (NEW.source_kind='GRN' AND NEW.delta_physical_base<=0)
   OR (NEW.source_kind='SALE' AND NEW.delta_physical_base>=0)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority
   WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_location_event_gate() FROM PUBLIC;
CREATE TRIGGER pharmacy_g16_location_event_gate BEFORE INSERT ON public.location_stock_events
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_location_event_gate();

-- Reject local-less canonical movements in ACTIVE mode; require a fresh event
-- from the original G16 writer, not a historical matching event.
CREATE FUNCTION public.pharmacy_g16_movement_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_active boolean; v_source uuid; v_kind text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 SELECT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
   INTO v_active;
 IF NOT v_active AND NEW.location_id IS NULL THEN RETURN NEW; END IF;
 IF NOT v_active OR NEW.location_id IS NULL OR NEW.kind NOT IN('PURCHASE','SALE') OR NEW.handover_line_id IS NOT NULL
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 v_source:=CASE WHEN NEW.kind='PURCHASE' THEN NEW.purchase_receipt_line_id ELSE NEW.invoice_line_id END;
 v_kind:=CASE WHEN NEW.kind='PURCHASE' THEN 'GRN' ELSE 'SALE' END;
 IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e
    WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
      AND e.source_kind=v_kind AND e.source_id=v_source AND e.actor_user_id=NEW.actor_user_id
      AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0
      AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_LOCATION_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_movement_gate() FROM PUBLIC;
CREATE TRIGGER pharmacy_g16_movement_gate BEFORE INSERT ON public.stock_movements
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_movement_gate();

-- Commit checks both directions: every event has its exact original movement,
-- all positive original lots are verifiably located exactly once, every
-- location balance equals its lot partition, no outstanding reservations.
CREATE FUNCTION public.pharmacy_g16_assert_partition(p_shop uuid,p_product uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p_product)
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE')
 THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM public.pharmacy_batches b
   WHERE b.shop_id=p_shop AND b.product_id=p_product AND b.saleable_pieces+b.quarantined_pieces>0
    AND (SELECT count(*) FROM public.pharmacy_original_grn_locations v
      WHERE v.shop_id=b.shop_id AND v.batch_id=b.id)<>1)
 OR EXISTS(SELECT 1 FROM public.location_stock l
   WHERE l.shop_id=p_shop AND l.product_id=p_product AND
     (l.reserved_base<>0 OR l.physical_base<>COALESCE((
      SELECT sum(b.saleable_pieces+b.quarantined_pieces)
      FROM public.pharmacy_original_grn_locations v JOIN public.pharmacy_batches b
       ON b.shop_id=v.shop_id AND b.id=v.batch_id
      WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.location_id=l.location_id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_original_grn_locations v JOIN public.pharmacy_batches b
      ON b.shop_id=v.shop_id AND b.id=v.batch_id
     WHERE v.shop_id=p_shop AND v.product_id=p_product AND b.saleable_pieces+b.quarantined_pieces>0
       AND NOT EXISTS(SELECT 1 FROM public.location_stock l WHERE l.shop_id=v.shop_id
         AND l.product_id=v.product_id AND l.location_id=v.location_id))
 OR EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product
       AND (p.reserved_pieces<>0 OR p.stock_on_hand<>COALESCE((SELECT sum(l.physical_base)
        FROM public.location_stock l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_LOCATION_DRIFT' USING ERRCODE='23514'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_assert_partition(uuid,uuid) FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.pharmacy_g16_verify_partition_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_partition_event() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER pharmacy_g16_partition_event AFTER INSERT ON public.location_stock_events
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_partition_event();

-- Also detect bare location balance changes (including deletion), even if an
-- executor bypasses the expected event insertion.
CREATE FUNCTION public.pharmacy_g16_verify_balance_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF TG_OP<>'INSERT' THEN PERFORM public.pharmacy_g16_assert_partition(OLD.shop_id,OLD.product_id); END IF;
 IF TG_OP<>'DELETE' THEN PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id); END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_balance_change() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER pharmacy_g16_balance_partition AFTER INSERT OR UPDATE OR DELETE ON public.location_stock
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_balance_change();
CREATE CONSTRAINT TRIGGER pharmacy_g16_lot_partition AFTER INSERT OR UPDATE OR DELETE ON public.pharmacy_batches
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_balance_change();

-- Original functions are replaced forward-only, not original migration files.
CREATE OR REPLACE FUNCTION pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  SELECT approved INTO global_ok FROM pharmacy_global_authority WHERE singleton_id=1 FOR SHARE;
  IF NEW.kind IN('SALE','IN') AND (
    NOT ctrl.enabled OR NOT COALESCE(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL)
    THEN RAISE EXCEPTION 'PHARMACY_REGULATORY_APPROVAL_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO prod FROM catalog_products
   WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF (NEW.kind IN('SALE','IN') AND NOT prod.active)
    OR NOT prod.track_stock OR prod.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_PRODUCT_NOT_STOCK_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind='SALE' AND NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_approvals a
      JOIN memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
       AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN ('OWNER','CASHIER') FOR SHARE OF a,m)
    THEN RAISE EXCEPTION 'PHARMACY_DISPENSER_NOT_AUTHORIZED' USING ERRCODE='23514';
  END IF;
  -- In G16 mode, the original GRN event is the only certified location.
  -- Transfers/reservations are fenced by the location event guard below.
  IF NEW.kind='SALE' AND NEW.location_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
  THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
        AND (NEW.location_id IS NULL OR EXISTS(
          SELECT 1 FROM public.pharmacy_original_grn_locations v
          WHERE v.shop_id=NEW.shop_id AND v.batch_id=pharmacy_batches.id
            AND v.location_id=NEW.location_id))
       ORDER BY expires_on,id FOR UPDATE
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,b.saleable_pieces);
      UPDATE pharmacy_batches SET saleable_pieces=saleable_pieces-cut
       WHERE shop_id=NEW.shop_id AND id=b.id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'SALE',cut,-cut,0);
      stock_needed=stock_needed-cut;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_FEFO_BATCH_SHORTFALL' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='IN' THEN
    receipt_batch=NULLIF(current_setting('app.pharmacy_receiving_batch',true),'')::uuid;
    IF receipt_batch IS NULL OR NEW.delta_pieces<=0
      THEN RAISE EXCEPTION 'PHARMACY_DOCUMENTED_BATCH_RECEIPT_REQUIRED'
        USING ERRCODE='23514';
    END IF;
    SELECT * INTO b FROM pharmacy_batches
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=receipt_batch
     FOR UPDATE;
    IF b.id IS NULL OR b.recalled OR b.expires_on<=current_day
       OR b.saleable_pieces<>0 OR b.quarantined_pieces<>0
      THEN RAISE EXCEPTION 'PHARMACY_RECEIPT_BATCH_NOT_SALEABLE'
       USING ERRCODE='23514';
    END IF;
    UPDATE pharmacy_batches SET saleable_pieces=stock_needed
     WHERE shop_id=NEW.shop_id AND id=b.id;
    INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
       kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'RECEIVE',stock_needed,stock_needed,0);
  ELSIF NEW.kind IN('VOID','REFUND','RETURN') THEN
    IF NEW.delta_pieces<=0 OR NEW.invoice_line_id IS NULL
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    source_movement=NEW.reverses_id;
    IF source_movement IS NULL AND NEW.kind='RETURN' THEN
      SELECT count(DISTINCT m.id),min(m.id) INTO origin_count,source_movement
       FROM stock_movements m
       WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
         AND m.invoice_line_id=NEW.invoice_line_id AND m.kind='SALE';
      IF origin_count<>1 THEN
        RAISE EXCEPTION 'PHARMACY_EXACT_ORIGINAL_SALE_REQUIRED' USING ERRCODE='23514';
      END IF;
    END IF;
    IF NOT EXISTS(
      SELECT 1 FROM stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=source_movement
       AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
       AND m.kind='SALE')
      THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_IDENTITY_MISSING' USING ERRCODE='23514';
    END IF;
    FOR s IN SELECT e.id,e.batch_id,e.pieces,pb.expires_on
      FROM pharmacy_batch_events e
       JOIN pharmacy_batches pb ON pb.shop_id=e.shop_id AND pb.id=e.batch_id
      WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=source_movement
       AND e.kind='SALE'
      ORDER BY pb.expires_on,e.id FOR UPDATE OF e,pb
    LOOP
      EXIT WHEN stock_needed=0;
      SELECT COALESCE(SUM(e.pieces),0) INTO returned
       FROM pharmacy_batch_events e
       WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=s.id;
      IF returned>s.pieces THEN
        RAISE EXCEPTION 'PHARMACY_BATCH_RETURN_OVERFLOW' USING ERRCODE='23514';
      END IF;
      used=LEAST(stock_needed,s.pieces-returned);
      IF used<=0 THEN CONTINUE; END IF;
      -- Never automatically return medicines to saleable inventory; a separate
      -- verified, lot-bound inspection authorization is required for release.
      UPDATE pharmacy_batches
        SET quarantined_pieces=quarantined_pieces+used
        WHERE shop_id=NEW.shop_id AND id=s.batch_id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        original_sale_event_id,kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,s.batch_id,NEW.id,s.id,
        'QUARANTINE_RETURN',used,0,used);
      stock_needed=stock_needed-used;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_BATCH_SALE'
       USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'PHARMACY_BATCH_SOURCE_OPERATION_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_apply_canonical_movement() FROM PUBLIC;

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
      (NEW.location_id IS NULL OR EXISTS(
        SELECT 1 FROM public.pharmacy_original_grn_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id AND v.location_id=NEW.location_id))
      AND (b.purchase_receipt_line_id IS NULL OR b.recalled OR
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
