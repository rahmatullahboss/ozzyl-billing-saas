-- QA-only: original pharmacy batch balances, source-located GRN and immediate FEFO.
-- No new physical balance, no medicine approval, no stock/money posting authority.
-- Location is derived from original purchase receipt + original stock movement,
-- never from an operator-entered label or from the most recent shelf.
CREATE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid THEN grn.location_id END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid THEN loc.name END AS location_name,
  grn.n=1 AND h.valid AND loc.id IS NOT NULL AS location_proven,
  b.saleable_pieces,b.quarantined_pieces
 FROM public.pharmacy_batches b
 LEFT JOIN LATERAL (
  SELECT count(*) n,(array_agg(m.location_id))[1] location_id,(array_agg(m.id))[1] movement_id
  FROM public.stock_movements m
  JOIN public.purchase_receipt_lines r ON r.shop_id=m.shop_id AND r.id=m.purchase_receipt_line_id AND r.product_id=m.product_id
  JOIN public.purchase_receipts pr ON pr.shop_id=r.shop_id AND pr.id=r.receipt_id
  JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
    AND e.source_id=r.id AND e.source_kind='GRN' AND e.actor_user_id=m.actor_user_id
    AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0
  WHERE m.shop_id=b.shop_id AND m.product_id=b.product_id AND m.purchase_receipt_line_id=b.purchase_receipt_line_id
    AND m.kind='PURCHASE' AND m.delta_pieces=r.received_base_units AND pr.received_by=m.actor_user_id
    AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
 ) grn ON true
 LEFT JOIN public.inventory_locations loc ON loc.shop_id=b.shop_id AND loc.id=grn.location_id
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)=b.quarantined_pieces
   AND count(*) FILTER(WHERE a.kind='RECEIVE')=1
   AND COALESCE(bool_and(
    CASE WHEN a.kind='RECEIVE' THEN a.stock_movement_id=grn.movement_id AND a.pieces=m.delta_pieces
      WHEN a.kind='SALE' THEN m.kind='SALE' AND m.location_id=grn.location_id AND m.product_id=b.product_id
       AND m.handover_line_id IS NULL AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
       AND EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
         AND e.source_kind='SALE' AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
         AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
      ELSE false END),false) AS valid
  FROM public.pharmacy_batch_events a JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
  WHERE a.shop_id=b.shop_id AND a.product_id=b.product_id AND a.batch_id=b.id
 ) h
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;
REVOKE ALL ON public.g16_pharmacy_lot_location FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.g16_pharmacy_lot_location TO ozzyl_app;


-- Original G16 location events are the sole site-specific posting evidence.
-- This phase admits only original supplier GRN and immediate checkout. Until
-- explicit lot movement/return writers exist, no aggregate transfer/hold/count
-- can silently change pharmacy location custody.
CREATE FUNCTION public.g16_pharmacy_location_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id)
 AND (session_user<>'ozzyl_app' OR NEW.delta_reserved_base<>0
  OR NOT ((NEW.source_kind='GRN' AND NEW.delta_physical_base>0)
       OR (NEW.source_kind='SALE' AND NEW.delta_physical_base<0)))
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_location_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_pharmacy_location_guard BEFORE INSERT ON public.location_stock_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_location_guard();

CREATE FUNCTION public.g16_pharmacy_location_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id)
 THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
   AND m.location_id=NEW.location_id AND m.delta_pieces=NEW.delta_physical_base AND m.actor_user_id=NEW.actor_user_id
   AND m.xmin::text=pg_current_xact_id()::text
   AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
     OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id AND m.handover_line_id IS NULL))
   AND abs(m.delta_pieces)=(SELECT coalesce(sum(b.pieces),0) FROM public.pharmacy_batch_events b
      JOIN public.g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.batch_id AND v.product_id=b.product_id
      WHERE b.shop_id=m.shop_id AND b.product_id=m.product_id AND b.stock_movement_id=m.id
       AND b.kind=CASE WHEN m.kind='PURCHASE' THEN 'RECEIVE' ELSE 'SALE' END
       AND v.location_proven AND v.source_location_id=m.location_id AND b.xmin::text=pg_current_xact_id()::text))
 OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
      AND (NOT v.location_proven OR v.quarantined_pieces<>0))
 OR EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=NEW.shop_id AND s.product_id=NEW.product_id
       AND (s.reserved_base<>0 OR s.physical_base<>(SELECT coalesce(sum(v.saleable_pieces),0)
       FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=s.shop_id AND v.product_id=s.product_id AND v.source_location_id=s.location_id)))
 OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
      AND v.saleable_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=v.shop_id AND s.product_id=v.product_id AND s.location_id=v.source_location_id))
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_BATCH_CONSERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $complete$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_location_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_pharmacy_location_complete AFTER INSERT ON public.location_stock_events
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_location_complete();


CREATE OR REPLACE FUNCTION public.pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
    IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
      OR session_user<>'ozzyl_app' OR NEW.kind<>'SALE' OR NEW.location_id IS NULL OR NEW.handover_line_id IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
        AND e.source_kind='SALE' AND e.source_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)
      OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
        AND (NOT v.location_proven OR v.quarantined_pieces<>0))
    THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SALE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  END IF;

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
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
          OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=pharmacy_batches.shop_id
            AND v.product_id=pharmacy_batches.product_id AND v.batch_id=pharmacy_batches.id
            AND v.location_proven AND v.source_location_id=NEW.location_id))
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

CREATE OR REPLACE FUNCTION public.pharmacy093_apply_purchase_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; p record; receipt record; lot record; global_ok boolean;
  today_bd date;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
   IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR session_user<>'ozzyl_app' OR NEW.location_id IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
       AND e.source_kind='GRN' AND e.source_id=NEW.purchase_receipt_line_id AND e.actor_user_id=NEW.actor_user_id
       AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_LOCATION_GRN_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  END IF;
  SELECT approved INTO global_ok FROM pharmacy_global_authority
   WHERE singleton_id=1 FOR SHARE;
  IF NOT ctrl.enabled OR NOT coalesce(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_GRN_APPROVAL_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO p FROM catalog_products WHERE shop_id=NEW.shop_id
    AND id=NEW.product_id FOR UPDATE;
  IF p.id IS NULL OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_GRN_PRODUCT_NOT_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.delta_pieces<=0 OR NEW.purchase_receipt_line_id IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_GRN_MOVEMENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO receipt FROM purchase_receipt_lines
   WHERE shop_id=NEW.shop_id AND id=NEW.purchase_receipt_line_id
     AND product_id=NEW.product_id FOR SHARE;
  IF receipt.id IS NULL OR receipt.received_base_units<>NEW.delta_pieces
    OR receipt.stock_before<>NEW.before_pieces
    OR receipt.stock_after<>NEW.after_pieces
    THEN RAISE EXCEPTION 'PHARMACY_GRN_STOCK_EVIDENCE_MISMATCH' USING ERRCODE='23514';
  END IF;
  SELECT * INTO lot FROM pharmacy_batches
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
      AND purchase_receipt_line_id=NEW.purchase_receipt_line_id FOR UPDATE;
  today_bd=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  IF lot.id IS NULL OR lot.recalled OR lot.expires_on<=today_bd
    OR lot.saleable_pieces<>0 OR lot.quarantined_pieces<>0
    THEN RAISE EXCEPTION 'PHARMACY_GRN_ORIGINAL_LOT_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF NEW.after_pieces<>p.stock_on_hand
    THEN RAISE EXCEPTION 'PHARMACY_GRN_CANONICAL_DRIFT' USING ERRCODE='23514';
  END IF;
  UPDATE pharmacy_batches SET saleable_pieces=NEW.delta_pieces
    WHERE shop_id=NEW.shop_id AND id=lot.id;
  INSERT INTO pharmacy_batch_events
   (shop_id,product_id,batch_id,stock_movement_id,kind,pieces,saleable_delta,quarantine_delta)
   VALUES(NEW.shop_id,NEW.product_id,lot.id,NEW.id,'RECEIVE',NEW.delta_pieces,NEW.delta_pieces,0);
  RETURN NEW;
END $func$;

CREATE OR REPLACE FUNCTION public.pharmacy094_original_lot_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; product record; sale record; original record;
  expected bigint; previously bigint; qty bigint;
BEGIN
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    THEN RAISE EXCEPTION 'PHARMACY_LOCATION_RETURN_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
  SELECT * INTO ctrl FROM pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_ORIGINAL_SOURCE_ON_NON_MEDICINE' USING ERRCODE='23514';
  END IF;
  SELECT * INTO product FROM catalog_products
    WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF product.id IS NULL OR NOT product.track_stock OR product.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_RETURN_PRODUCT_UNSAFE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind<>'RETURN' OR NEW.delta_pieces<=0
     OR NEW.pharmacy_original_sale_movement_id IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO sale FROM stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.id=NEW.pharmacy_original_sale_movement_id
    AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
    AND m.kind='SALE' FOR SHARE;
  IF sale.id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_MISMATCH' USING ERRCODE='23514';
  END IF;
  expected=NEW.delta_pieces;
  FOR original IN
    SELECT e.id,e.batch_id,e.pieces FROM pharmacy_batch_events e
      JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id
     WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=sale.id
       AND e.kind='SALE' AND e.product_id=NEW.product_id
     ORDER BY b.expires_on,e.id FOR UPDATE OF e,b
  LOOP
    EXIT WHEN expected=0;
    SELECT COALESCE(SUM(e.pieces),0) INTO previously FROM pharmacy_batch_events e
      WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=original.id
        AND e.kind='QUARANTINE_RETURN';
    IF previously>original.pieces
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_HISTORY_DRIFT' USING ERRCODE='23514';
    END IF;
    qty=LEAST(expected,original.pieces-previously);
    IF qty<=0 THEN CONTINUE; END IF;
    UPDATE pharmacy_batches SET quarantined_pieces=quarantined_pieces+qty
      WHERE shop_id=NEW.shop_id AND id=original.batch_id;
    INSERT INTO pharmacy_batch_events
       (shop_id,product_id,batch_id,stock_movement_id,original_sale_event_id,
        kind,pieces,saleable_delta,quarantine_delta)
      VALUES (NEW.shop_id,NEW.product_id,original.batch_id,NEW.id,original.id,
        'QUARANTINE_RETURN',qty,0,qty);
    expected=expected-qty;
  END LOOP;
  IF expected<>0 THEN
    RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_HANDOVER'
     USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
