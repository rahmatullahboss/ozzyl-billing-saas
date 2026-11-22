-- QA-only successor of combined100; no new tables or posting roles.
DO $patch$
DECLARE f text; needle text:='OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id) AND (v_return.damaged_quarantine_location_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v JOIN public.pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id WHERE v.shop_id=p_shop AND v.product_id=v_product.id AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND v.location_proven AND v.source_location_id=v_source.location_id AND v.original_grn_location_id=v_source.location_id AND v.transit_line_id IS NULL AND b.quarantined_pieces=0 AND b.saleable_pieces>=v_qty)))'; gate text:='IF v_return.damaged_quarantine_location_id IS NOT NULL AND NOT v_serial'; source_gate text:='IF v_return.damaged_quarantine_location_id IS NOT NULL THEN';
BEGIN
 SELECT pg_get_functiondef('public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 OR (length(f)-length(replace(f,gate,'')))/length(gate)<>1 OR (length(f)-length(replace(f,source_gate,'')))/length(source_gate)<>1 THEN RAISE EXCEPTION 'PHARMACY_DAMAGED_SUPPLIER_RETURN_PREDECESSOR_MISMATCH'; END IF;
 f:=replace(replace(f,needle,'OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id) AND NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v JOIN public.pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id WHERE v.shop_id=p_shop AND v.product_id=v_product.id AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND v.location_proven AND v.source_location_id=v_source.location_id AND v.transit_line_id IS NULL AND ((v_return.damaged_quarantine_location_id IS NULL AND b.quarantined_pieces=0 AND b.saleable_pieces>=v_qty) OR (v_return.damaged_quarantine_location_id=v_source.location_id AND b.saleable_pieces=0 AND b.quarantined_pieces>=v_qty AND EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=p_shop AND h.batch_id=b.id AND h.product_id=v_product.id AND h.lane=''QUARANTINE'' AND h.location_id=v_source.location_id)))))'),gate,gate||' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id)');
 f:=replace(f,source_gate,$source$
 IF v_return.damaged_quarantine_location_id IS NULL AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_return.product_id) THEN
  SELECT l.id AS location_id,l.branch_id,l.kind INTO v_source
  FROM public.g16_pharmacy_lot_location v JOIN public.pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id AND b.product_id=v.product_id
  JOIN public.inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id
  WHERE v.shop_id=p_shop AND v.product_id=v_return.product_id AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id
  AND v.location_proven AND v.original_grn_location_id=v_grn_location AND v.transit_line_id IS NULL
  AND b.quarantined_pieces=0 AND b.saleable_pieces>=v_qty AND l.active AND l.kind IN('SALEABLE','WAREHOUSE')
  FOR SHARE OF l;
  IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_CURRENT_LOT_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
  IF v_source.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_actor,p_role); END IF;
 END IF;
 IF v_return.damaged_quarantine_location_id IS NOT NULL THEN
$source$);
 EXECUTE f;
END $patch$;
CREATE FUNCTION public.g16_pharmacy_damaged_supplier_return_ready() RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_damaged_supplier_return_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_pharmacy_damaged_supplier_return_ready() TO ozzyl_app;
CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN grn.location_id ELSE pos.location_id END END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN loc.name ELSE current_loc.name END END AS location_name,
  (grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL))) AS location_proven,
  b.saleable_pieces,b.quarantined_pieces,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.line_id END AS transit_line_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.phase END AS transit_phase,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) AND pos.line_id IS NOT NULL THEN pos.total ELSE 0::numeric END AS transit_pieces,
  grn.location_id AS original_grn_location_id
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
  SELECT COALESCE(sum(r.pieces),0) AS pieces FROM public.g16_pharmacy_transfer_lot_receipts r
   WHERE r.shop_id=b.shop_id AND r.product_id=b.product_id AND r.batch_id=b.id AND r.lane='QUARANTINE'
 ) qhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)-COALESCE((SELECT sum(sr.from_saleable) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.pharmacy_lot_custody_actions x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.kind='DISPOSE'),0)-COALESCE((SELECT sum(sr.from_quarantine) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.quarantined_pieces
   AND count(*) FILTER(WHERE a.kind='RECEIVE')=1
   AND COALESCE(bool_and(
    CASE WHEN a.kind='RECEIVE' THEN a.stock_movement_id=grn.movement_id AND a.pieces=m.delta_pieces
      WHEN a.kind='SALE' THEN m.kind='SALE' AND m.location_id IS NOT NULL AND m.product_id=b.product_id
       AND m.handover_line_id IS NULL AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
       AND EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
         AND e.source_kind='SALE' AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
         AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
      ELSE false END),false) AS valid
  FROM public.pharmacy_batch_events a JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
  WHERE a.shop_id=b.shop_id AND a.product_id=b.product_id AND a.batch_id=b.id
 ) h
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(q.qty),0) total,count(*) FILTER(WHERE q.qty<0) bad,count(*) FILTER(WHERE q.qty>0) positive,
   (array_agg(q.location_id) FILTER(WHERE q.qty>0))[1] location_id,
   (array_agg(q.line_id) FILTER(WHERE q.qty>0))[1] line_id,
   (array_agg(q.phase) FILTER(WHERE q.qty>0))[1] phase
  FROM (
   SELECT d.location_id,d.line_id,d.phase,sum(d.qty) qty FROM (
    SELECT grn.location_id,NULL::uuid line_id,NULL::text phase,e.pieces qty
     FROM public.pharmacy_batch_events e WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='RECEIVE'
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-e.pieces
     FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
     WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='SALE'
    UNION ALL
    SELECT r.location_id,NULL::uuid,NULL::text,CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane NOT IN('RETURN_START','LOSS')
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-sr.returned_pieces FROM public.pharmacy_supplier_lot_return_evidence sr
      JOIN public.stock_movements m ON m.shop_id=sr.shop_id AND m.id=sr.stock_movement_id
      WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id
     UNION ALL
     SELECT a.location_id,NULL::uuid,NULL::text,a.physical_delta
      FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=b.shop_id AND a.batch_id=b.id AND a.kind='DISPOSE'
     UNION ALL
     SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE','LOSS')
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'REVERSE',CASE WHEN r.lane='RETURN_START' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('RETURN_START','RETURN_RECEIVE')
   ) d GROUP BY d.location_id,d.line_id,d.phase
  ) q
 ) pos
 LEFT JOIN public.inventory_locations current_loc ON current_loc.shop_id=b.shop_id AND current_loc.id=pos.location_id
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;



CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF session_user='ozzyl_app' AND NEW.source_kind='ADJUST' AND NEW.delta_physical_base<0 AND NEW.delta_reserved_base=0
   AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id
    AND a.kind='DISPOSE' AND a.product_id=NEW.product_id AND a.location_id=NEW.location_id
    AND a.physical_delta=NEW.delta_physical_base AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text)
   THEN RETURN NEW; END IF;
  IF session_user='ozzyl_app' AND NEW.source_kind='RETURN' AND NEW.delta_reserved_base=0 AND NEW.delta_physical_base<0 AND EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a
 JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
 WHERE a.shop_id=NEW.shop_id AND a.supplier_return_id=NEW.source_id AND a.product_id=NEW.product_id
 AND a.returned_pieces=-NEW.delta_physical_base AND a.from_saleable+a.from_quarantine=a.returned_pieces
 AND m.kind='SUPPLIER_RETURN' AND m.location_id=NEW.location_id AND m.actor_user_id=NEW.actor_user_id
 AND m.delta_pieces=NEW.delta_physical_base AND m.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;
 IF session_user='ozzyl_app' AND ((NEW.source_kind='GRN' AND NEW.delta_physical_base>0) OR (NEW.source_kind='SALE' AND NEW.delta_physical_base<0)) THEN RETURN NEW; END IF;
 IF pg_has_role(session_user,'ozzyl_g16_executor','USAGE') AND NEW.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text)
 AND NEW.delta_physical_base=(SELECT coalesce(sum(CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END),0)
  FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.source_id AND r.product_id=NEW.product_id
    AND r.location_id=NEW.location_id AND r.lane=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH' WHEN 'TRANSFER_ACCEPT' THEN 'ACCEPT' WHEN 'TRANSFER_QUARANTINE' THEN 'QUARANTINE' ELSE 'RETURN_RECEIVE' END
    AND r.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'G16_PHARMACY_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
END $guard$;

CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id)
 THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NEW.source_kind IN('GRN','SALE') AND NOT EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
   AND m.location_id=NEW.location_id AND m.delta_pieces=NEW.delta_physical_base AND m.actor_user_id=NEW.actor_user_id
   AND m.xmin::text=pg_current_xact_id()::text
   AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
     OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id AND m.handover_line_id IS NULL))
   AND abs(m.delta_pieces)=(SELECT coalesce(sum(b.pieces),0) FROM public.pharmacy_batch_events b
      JOIN public.g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.batch_id AND v.product_id=b.product_id
      WHERE b.shop_id=m.shop_id AND b.product_id=m.product_id AND b.stock_movement_id=m.id
       AND b.kind=CASE WHEN m.kind='PURCHASE' THEN 'RECEIVE' ELSE 'SALE' END
       AND v.location_proven AND (v.source_location_id=m.location_id OR (m.kind='SALE' AND v.saleable_pieces=0)) AND b.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_PHARMACY_ORIGINAL_BATCH_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='ADJUST' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
   JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
   WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id AND a.kind='DISPOSE' AND a.product_id=NEW.product_id
   AND a.location_id=NEW.location_id AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_physical_base
   AND a.xmin::text=pg_current_xact_id()::text AND m.xmin::text=pg_current_xact_id()::text
   AND m.kind='DAMAGE' AND m.product_id=a.product_id AND m.location_id=a.location_id AND m.actor_user_id=a.actor_user_id
   AND m.delta_pieces=a.physical_delta)
   THEN RAISE EXCEPTION 'G16_PHARMACY_DISPOSAL_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind='RETURN' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a
 JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
 WHERE a.shop_id=NEW.shop_id AND a.supplier_return_id=NEW.source_id AND a.product_id=NEW.product_id
 AND a.returned_pieces=-NEW.delta_physical_base AND a.from_saleable+a.from_quarantine=a.returned_pieces
 AND m.kind='SUPPLIER_RETURN' AND m.location_id=NEW.location_id AND m.actor_user_id=NEW.actor_user_id
 AND m.delta_pieces=NEW.delta_physical_base AND m.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
END $complete$;

CREATE OR REPLACE FUNCTION public.pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean; v_factor bigint:=1; v_quantity numeric; v_base bigint; v_selling_unit uuid;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.kind='SUPPLIER_RETURN' AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
   IF session_user<>'ozzyl_app' OR NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
 JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
 JOIN public.pharmacy_batches pb ON pb.shop_id=r.shop_id AND pb.product_id=r.product_id AND pb.purchase_receipt_line_id=r.purchase_receipt_line_id
 JOIN public.g16_pharmacy_lot_location v ON v.shop_id=pb.shop_id AND v.batch_id=pb.id AND v.product_id=pb.product_id
 JOIN public.pharmacy_original_grn_cost_evidence gc ON gc.shop_id=pb.shop_id AND gc.batch_id=pb.id AND gc.purchase_receipt_line_id=r.purchase_receipt_line_id
 WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
 AND r.recorded_by=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
 AND r.returned_base_units=-NEW.delta_pieces AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
 AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
 AND v.location_proven AND v.transit_line_id IS NULL AND v.source_location_id=NEW.location_id
 AND ((r.damaged_quarantine_location_id IS NULL AND EXISTS(SELECT 1 FROM public.inventory_locations ls WHERE ls.shop_id=r.shop_id AND ls.id=NEW.location_id AND ls.active AND ls.kind IN('SALEABLE','WAREHOUSE'))
 AND pb.quarantined_pieces=0 AND pb.saleable_pieces>=r.returned_base_units)
 OR (r.damaged_quarantine_location_id=NEW.location_id AND pb.saleable_pieces=0 AND pb.quarantined_pieces>=r.returned_base_units
 AND length(btrim(r.damage_inspection_evidence)) BETWEEN 12 AND 400
 AND EXISTS(SELECT 1 FROM public.inventory_locations q WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=pb.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id))))
   THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_LOCAL_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
    JOIN public.pharmacy_operator_verification_requests r ON r.shop_id=a.shop_id AND r.operator_user_id=a.user_id
    WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL
    AND r.status='VERIFIED' AND r.verified_at IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
    AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id
      AND (later.requested_at,later.id)>(r.requested_at,r.id)) FOR SHARE OF a,m,r)
   THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
   INSERT INTO public.pharmacy_supplier_lot_return_evidence(shop_id,supplier_return_id,product_id,batch_id,purchase_receipt_line_id,stock_movement_id,returned_pieces,from_saleable,from_quarantine,credit_minor)
    SELECT r.shop_id,r.id,r.product_id,pb.id,r.purchase_receipt_line_id,NEW.id,r.returned_base_units,
     CASE WHEN r.damaged_quarantine_location_id IS NULL THEN r.returned_base_units ELSE 0 END,
     CASE WHEN r.damaged_quarantine_location_id IS NOT NULL THEN r.returned_base_units ELSE 0 END,r.credit_minor
    FROM public.purchase_supplier_returns r JOIN public.pharmacy_batches pb ON pb.shop_id=r.shop_id AND pb.product_id=r.product_id AND pb.purchase_receipt_line_id=r.purchase_receipt_line_id
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id RETURNING batch_id INTO receipt_batch;
   UPDATE public.pharmacy_batches b2 SET saleable_pieces=b2.saleable_pieces-e.from_saleable,quarantined_pieces=b2.quarantined_pieces-e.from_quarantine
    FROM public.pharmacy_supplier_lot_return_evidence e WHERE b2.shop_id=NEW.shop_id AND b2.id=receipt_batch
    AND e.shop_id=b2.shop_id AND e.batch_id=b2.id AND e.stock_movement_id=NEW.id
    AND b2.saleable_pieces>=e.from_saleable AND b2.quarantined_pieces>=e.from_quarantine;
   IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_BALANCE_RACE' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
   IF session_user='ozzyl_app' AND NEW.kind='DAMAGE' AND NEW.delta_pieces<0 AND NEW.location_id IS NOT NULL
   AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
   AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text) THEN
    IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      JOIN public.pharmacy_operator_verification_requests v ON v.shop_id=a.shop_id AND v.operator_user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL
      AND v.status='VERIFIED' AND v.verified_at IS NOT NULL AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
       AND (later.requested_at,later.id)>(v.requested_at,v.id)) FOR SHARE OF a,m,v)
      THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
    RETURN NEW; END IF;

   IF NEW.kind='OUT' AND NEW.location_id IS NULL AND NEW.delta_pieces<0
      AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
      AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev
        WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE' AND ev.actor_user_id=NEW.actor_user_id
        AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
        AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
          WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id AND r.lane='LOSS'
            AND r.xmin::text=pg_current_xact_id()::text))
      THEN
       IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m
        ON m.shop_id=a.shop_id AND m.user_id=a.user_id WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
        AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL FOR SHARE OF a,m)
        THEN RAISE EXCEPTION 'G16_PHARMACY_LOSS_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
       RETURN NEW;
   END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
    IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
      OR session_user<>'ozzyl_app' OR NEW.kind<>'SALE' OR NEW.location_id IS NULL OR NEW.handover_line_id IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
        AND e.source_kind='SALE' AND e.source_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)
      OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
        AND NOT v.location_proven)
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
    -- The original invoice snapshot, not current catalog price or browser input,
    -- defines the indivisible selling increment. Separate complete packs may
    -- use different lots; a single pack must never blend batch identities.
    IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
      SELECT COALESCE(l.selling_factor,1),l.quantity,l.base_stock_units,l.selling_unit_id
        INTO v_factor,v_quantity,v_base,v_selling_unit FROM public.invoice_lines l
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        WHERE l.shop_id=NEW.shop_id AND l.id=NEW.invoice_line_id AND l.product_id=NEW.product_id
        AND l.unit_code='PCS' AND NOT i.tracked_order AND i.status='POSTED'
        AND l.xmin::text=pg_current_xact_id()::text AND i.xmin::text=pg_current_xact_id()::text
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL;
      IF NOT FOUND OR v_factor IS NULL OR v_factor<1 OR v_factor>1000000000
       OR v_quantity IS NULL OR v_quantity<1 OR v_quantity<>trunc(v_quantity)
       OR v_quantity*v_factor<>stock_needed
       OR (v_selling_unit IS NOT NULL AND v_base IS DISTINCT FROM stock_needed)
       OR (v_selling_unit IS NULL AND v_factor<>1)
      THEN RAISE EXCEPTION 'PHARMACY_LOCATION_WHOLE_UNIT_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') OR quarantined_pieces=0)
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
          OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=pharmacy_batches.shop_id
            AND v.product_id=pharmacy_batches.product_id AND v.batch_id=pharmacy_batches.id
            AND v.location_proven AND v.source_location_id=NEW.location_id))
       ORDER BY expires_on,id FOR UPDATE
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,(b.saleable_pieces/v_factor)*v_factor);
      IF cut=0 THEN CONTINUE; END IF;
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


CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD; unit TEXT; received_cost BIGINT;
        prior_cost BIGINT; recognized_cost BIGINT; next_asset BIGINT;
        next_unknown BIGINT; reason TEXT; evidence JSONB;
BEGIN
  BEGIN
    SELECT unit_code INTO unit FROM catalog_products
      WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
    INSERT INTO cogs_product_valuations
      (shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor)
    VALUES(NEW.shop_id,NEW.product_id,unit,NEW.before_pieces,NEW.before_pieces,0)
    ON CONFLICT (shop_id,product_id) DO NOTHING;
    SELECT * INTO v FROM cogs_product_valuations
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;

    next_asset:=v.known_asset_minor;
    next_unknown:=v.unknown_base;
    recognized_cost:=NULL;
    reason:='MISSING_COST_EVIDENCE';
    evidence:='[]'::jsonb;
    IF v.on_hand_base<>NEW.before_pieces OR v.unit_code<>unit THEN
      -- Older out-of-band inventory activity: coverage becomes unknown, not 0.
      next_asset:=0;next_unknown:=NEW.after_pieces;
      reason:='STALE_SOURCE_VERSION';
    ELSIF NEW.kind='PURCHASE' THEN
      SELECT l.received_cost_minor INTO received_cost
      FROM purchase_receipt_lines l
      JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
      WHERE l.shop_id=NEW.shop_id AND l.id=NEW.purchase_receipt_line_id
        AND l.product_id=NEW.product_id
        AND l.received_base_units=NEW.delta_pieces
        AND l.stock_before=NEW.before_pieces AND l.stock_after=NEW.after_pieces;
      IF NOT FOUND THEN
        next_asset:=0;next_unknown:=NEW.after_pieces;
        reason:='MISSING_RECEIPT_PROVENANCE';
      ELSE
        next_asset:=v.known_asset_minor+received_cost;
        -- A pre-existing unknown opening taints future WAC until owner approval
        -- or all stock is physically exhausted. Never invent historical cost.
        IF v.unknown_base>0 THEN next_unknown:=NEW.after_pieces; END IF;
        reason:='NON_SALE_PURCHASE_ASSET';
        evidence:=jsonb_build_array(jsonb_build_object(
          'kind','VERIFIED_RECEIPT','referenceId',NEW.purchase_receipt_line_id::text,
          'sourceVersion',NEW.id::text));
      END IF;
    ELSIF NEW.kind='SALE' OR (
       NEW.kind='OUT' AND current_user='ozzyl_g16_bill_poster'
       AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
       AND NEW.location_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND unit='PCS' AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev JOIN public.branch_transfer_lines l ON l.shop_id=ev.shop_id AND l.transfer_id=ev.transfer_id
         JOIN LATERAL jsonb_array_elements(ev.event_detail->'lines') j ON j->>'lineId'=l.id::text
         WHERE ev.shop_id=NEW.shop_id AND ev.actor_user_id=NEW.actor_user_id AND ev.action='RECEIVE'
         AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
         AND l.product_id=NEW.product_id AND j->>'lostBase'=(-NEW.delta_pieces)::text)
       AND (NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
          OR EXISTS(SELECT 1 FROM public.branch_transfer_events ev WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE'
            AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
            AND NEW.reason='G16 approved transfer loss '||ev.id::text
            AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
               WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id
                 AND r.lane='LOSS' AND r.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) OR (
       current_user='ozzyl_g16_bill_poster'
       AND (
         (NEW.kind='DAMAGE' AND (pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR (session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
          AND EXISTS(SELECT 1 FROM public.inventory_locations WHERE shop_id=NEW.shop_id AND id=NEW.location_id AND active AND kind='QUARANTINE'))
         OR
         (NEW.kind='SUPPLIER_RETURN' AND session_user='ozzyl_app'
          AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
            JOIN public.purchase_receipt_lines l ON l.shop_id=r.shop_id AND l.id=r.purchase_receipt_line_id AND l.product_id=r.product_id AND l.receipt_id=r.receipt_id
            JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
            WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
             AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_pieces
             AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
             AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
             AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
             AND EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=r.shop_id AND m.product_id=r.product_id
               AND m.purchase_receipt_line_id=l.id AND m.kind='PURCHASE'
               AND m.delta_pieces=l.received_base_units
               AND ((r.damaged_quarantine_location_id IS NULL AND (m.location_id=NEW.location_id OR EXISTS(SELECT 1 FROM public.pharmacy_batches pb JOIN public.g16_pharmacy_lot_location ll ON ll.shop_id=pb.shop_id AND ll.batch_id=pb.id
                    WHERE pb.shop_id=r.shop_id AND pb.product_id=r.product_id AND pb.purchase_receipt_line_id=r.purchase_receipt_line_id AND ll.location_proven AND ll.original_grn_location_id=m.location_id AND ll.source_location_id=NEW.location_id
                     AND ll.transit_line_id IS NULL AND pb.quarantined_pieces=0 AND pb.saleable_pieces>=r.returned_base_units)))
                 OR (r.damaged_quarantine_location_id=NEW.location_id AND EXISTS(SELECT 1 FROM public.inventory_locations q
                    WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE'))))
            ))
       )
       AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND NEW.location_id IS NOT NULL AND unit='PCS'
       AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND (NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
         OR (NEW.kind='SUPPLIER_RETURN' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
 JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
 JOIN public.pharmacy_batches b ON b.shop_id=r.shop_id AND b.product_id=r.product_id AND b.purchase_receipt_line_id=r.purchase_receipt_line_id
 JOIN public.g16_pharmacy_lot_location lot ON lot.shop_id=b.shop_id AND lot.batch_id=b.id AND lot.product_id=b.product_id
 JOIN public.pharmacy_original_grn_cost_evidence gc ON gc.shop_id=b.shop_id AND gc.batch_id=b.id AND gc.purchase_receipt_line_id=r.purchase_receipt_line_id
 WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
 AND r.recorded_by=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
 AND r.returned_base_units=-NEW.delta_pieces AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
 AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
 AND lot.location_proven AND lot.transit_line_id IS NULL AND lot.source_location_id=NEW.location_id
 AND ((r.damaged_quarantine_location_id IS NULL AND EXISTS(SELECT 1 FROM public.inventory_locations ls WHERE ls.shop_id=r.shop_id AND ls.id=NEW.location_id AND ls.active AND ls.kind IN('SALEABLE','WAREHOUSE'))
 AND b.quarantined_pieces=0 AND b.saleable_pieces>=r.returned_base_units)
 OR (r.damaged_quarantine_location_id=NEW.location_id AND b.saleable_pieces=0 AND b.quarantined_pieces>=r.returned_base_units
 AND length(btrim(r.damage_inspection_evidence)) BETWEEN 12 AND 400
 AND EXISTS(SELECT 1 FROM public.inventory_locations q WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=b.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id)))))
          OR (NEW.kind='DAMAGE' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND (NOT EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND base_units_per_unit<>1)
          OR EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND serial_tracking_enabled)
          OR (NEW.kind='SUPPLIER_RETURN' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
 JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
 JOIN public.pharmacy_batches b ON b.shop_id=r.shop_id AND b.product_id=r.product_id AND b.purchase_receipt_line_id=r.purchase_receipt_line_id
 JOIN public.g16_pharmacy_lot_location lot ON lot.shop_id=b.shop_id AND lot.batch_id=b.id AND lot.product_id=b.product_id
 JOIN public.pharmacy_original_grn_cost_evidence gc ON gc.shop_id=b.shop_id AND gc.batch_id=b.id AND gc.purchase_receipt_line_id=r.purchase_receipt_line_id
 WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
 AND r.recorded_by=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
 AND r.returned_base_units=-NEW.delta_pieces AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
 AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
 AND lot.location_proven AND lot.transit_line_id IS NULL AND lot.source_location_id=NEW.location_id
 AND ((r.damaged_quarantine_location_id IS NULL AND EXISTS(SELECT 1 FROM public.inventory_locations ls WHERE ls.shop_id=r.shop_id AND ls.id=NEW.location_id AND ls.active AND ls.kind IN('SALEABLE','WAREHOUSE'))
 AND b.quarantined_pieces=0 AND b.saleable_pieces>=r.returned_base_units)
 OR (r.damaged_quarantine_location_id=NEW.location_id AND b.saleable_pieces=0 AND b.quarantined_pieces>=r.returned_base_units
 AND length(btrim(r.damage_inspection_evidence)) BETWEEN 12 AND 400
 AND EXISTS(SELECT 1 FROM public.inventory_locations q WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=b.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id)))))
          OR (NEW.kind='DAMAGE' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) THEN
      IF v.unknown_base=0 AND v.on_hand_base>0 AND
          v.known_asset_minor>=0 AND NEW.delta_pieces<0 THEN
        recognized_cost:=floor((2::numeric*v.known_asset_minor*
          (-NEW.delta_pieces)+v.on_hand_base)/(2::numeric*v.on_hand_base))::bigint;
        next_asset:=v.known_asset_minor-recognized_cost;
        next_unknown:=0;reason:=NULL;
        -- A sale, qualified disposal or ordinary supplier return consumes the same original shop WAC.
        -- A stock pool may contain BOTH approved opening inventory and
        -- later verified purchases. The cost provenance must not erase either.
        -- If there are too many source records to prove completeness, fail
        -- closed to UNKNOWN, never present a partial provenance as full COGS.
        SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s."referenceId"),'[]'::jsonb)
          INTO evidence FROM (
          SELECT 'VERIFIED_RECEIPT'::text AS kind,
                 e.source_purchase_receipt_line_id::text AS "referenceId",
                 e.valuation_version::text AS "sourceVersion"
            FROM cogs_stock_events e
            WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
              AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id IS NOT NULL
          UNION ALL
          SELECT 'APPROVED_OPENING'::text AS kind,
                 o.id::text AS "referenceId",
                 o.recorded_at::text AS "sourceVersion"
            FROM cogs_opening_evidence o
            WHERE o.shop_id=NEW.shop_id AND o.product_id=NEW.product_id
          LIMIT 501
          ) s;
        IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
          evidence:='[]'::jsonb;
          recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
          next_asset:=0;next_unknown:=NEW.after_pieces;
        END IF;
      ELSE
        reason:='MIXED_UNKNOWN_STOCK';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='RETURN' THEN
      -- Restore previously recognized physical COGS only for an actual
      -- inspected/received tracked return. Never infer a current catalog cost
      -- or cash refund from the return. Cumulative half-up allocates the
      -- original immutable sale cost across several partial return events.
      IF v.unknown_base=0 AND NEW.invoice_line_id IS NOT NULL
          AND NEW.delta_pieces>0
          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL OR (
            NEW.nonstock_salvage_event_id IS NOT NULL AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
            AND EXISTS(SELECT 1 FROM public.electronics_serial_events e
              JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id AND o.event_type='RETURNED'
              JOIN public.g16_immediate_refund_lines q ON q.shop_id=o.shop_id AND q.invoice_line_id=o.invoice_line_id
              WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_salvage_event_id AND e.event_type='NONSTOCK_SALVAGED'
                AND o.order_partial_return_id IS NULL AND o.handover_line_id IS NULL AND o.order_return_id IS NULL
                AND o.invoice_line_id=NEW.invoice_line_id AND q.location_id=NEW.location_id
                AND e.actor_user_id=NEW.actor_user_id AND e.nonstock_destination_id=NEW.location_id
                AND e.xmin::text=pg_current_xact_id()::text
                AND public.g16_immediate_damaged_refund_member(NEW.shop_id,NEW.invoice_line_id,e.unit_id,false))
          ))
      THEN
        DECLARE
          sold_base BIGINT; sold_cost BIGINT; sale_count BIGINT; sale_evidence_count BIGINT;
          sale_cost_count BIGINT;
          returned_base BIGINT; returned_cost BIGINT; return_count BIGINT;
          return_evidence_count BIGINT; return_cost_count BIGINT;
          next_cumulative BIGINT; target_recovered BIGINT;
        BEGIN
          SELECT COALESCE(SUM(-m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO sold_base,sold_cost,sale_count,sale_evidence_count,sale_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='SALE';

          SELECT COALESCE(SUM(m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO returned_base,returned_cost,return_count,return_evidence_count,return_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND (m.kind='RETURN' OR (
              NEW.nonstock_salvage_event_id IS NOT NULL AND NEW.order_partial_return_id IS NULL AND NEW.order_return_id IS NULL
              AND m.kind='REFUND' AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q WHERE q.shop_id=m.shop_id AND q.invoice_line_id=m.invoice_line_id AND q.reversal_movement_id=m.id AND q.sale_movement_id=m.reverses_id)))
            AND m.id<>NEW.id;

          next_cumulative:=returned_base+NEW.delta_pieces;
          IF sold_base>0 AND next_cumulative<=sold_base
            AND sale_count=sale_evidence_count AND sale_count=sale_cost_count AND sale_count>0
            AND return_count=return_evidence_count AND return_count=return_cost_count
            AND returned_cost<=sold_cost
          THEN
            target_recovered:=floor((2::numeric*sold_cost*next_cumulative
                +sold_base)/(2::numeric*sold_base))::bigint;
            recognized_cost:=target_recovered-returned_cost;
            IF recognized_cost>=0 AND recognized_cost<=sold_cost-returned_cost THEN
              next_asset:=v.known_asset_minor+recognized_cost;
              next_unknown:=0;reason:=NULL;
              -- Carry the original verified receipt/opening source identities.
              -- An original SALE movement ID is NOT a purchase receipt.
              SELECT COALESCE(jsonb_agg(DISTINCT src.value),'[]'::jsonb)
              INTO evidence
              FROM stock_movements m JOIN cogs_stock_events e
                ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
              JOIN LATERAL jsonb_array_elements(e.source_evidence) src(value) ON true
              WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
                AND m.product_id=NEW.product_id AND m.kind='SALE'
                AND e.cost_minor IS NOT NULL;
              IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
                recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
                next_asset:=v.known_asset_minor;next_unknown:=NEW.after_pieces;
              END IF;
            END IF;
          END IF;
        END;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='REFUND' AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
      AND NEW.location_id IS NOT NULL AND NEW.invoice_line_id IS NOT NULL AND NEW.reverses_id IS NOT NULL
      AND NEW.delta_pieces>0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
      AND unit='PCS' AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      THEN
      -- Protected original inspected immediate return writer only. For a mixed
      -- line, the existing deferred guard verifies the exact intact/damaged
      -- partition in the same transaction. Allocate the immutable sale WAC
      -- by the physical restored share; no asset recovery for missing units.
      IF v.unknown_base=0 THEN
        SELECT floor((2::numeric*e.cost_minor*NEW.delta_pieces+(-sale.delta_pieces))/(2::numeric*(-sale.delta_pieces)))::bigint,e.source_evidence INTO prior_cost,evidence
        FROM public.stock_movements sale
        JOIN public.cogs_stock_events e ON e.shop_id=sale.shop_id AND e.stock_movement_id=sale.id
          AND e.product_id=sale.product_id AND e.invoice_line_id=sale.invoice_line_id AND e.kind='SALE'
        JOIN public.invoice_lines l ON l.shop_id=sale.shop_id AND l.id=sale.invoice_line_id
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        JOIN public.refund_records r ON r.shop_id=i.shop_id AND r.invoice_id=i.id
        WHERE sale.shop_id=NEW.shop_id AND sale.id=NEW.reverses_id AND sale.kind='SALE'
          AND sale.product_id=NEW.product_id AND sale.invoice_line_id=NEW.invoice_line_id
          AND sale.location_id=NEW.location_id AND l.source_location_id=NEW.location_id
          AND sale.handover_line_id IS NULL AND sale.delta_pieces<0 AND -sale.delta_pieces>=NEW.delta_pieces
          AND l.product_id=NEW.product_id AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
          AND l.quantity*COALESCE(l.selling_factor,1)=-sale.delta_pieces
          AND (sale.delta_pieces=-NEW.delta_pieces OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
            WHERE g.shop_id=sale.shop_id AND g.invoice_line_id=sale.invoice_line_id AND g.product_id=sale.product_id AND g.source_kind='SALE' AND g.location_id=sale.location_id))
          AND NOT i.tracked_order AND i.status='POSTED' AND i.paid_minor=i.total_minor
          AND i.cashier_user_id=sale.actor_user_id
          AND r.xmin::text=pg_current_xact_id()::text AND r.actor_user_id=NEW.actor_user_id
          AND r.amount_minor=i.total_minor AND r.partial_return_id IS NULL
          AND e.physical_base=sale.delta_pieces AND e.on_hand_before=sale.before_pieces AND e.on_hand_after=sale.after_pieces
          AND e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL
          AND e.asset_before-e.asset_after=e.cost_minor AND e.cost_minor IS NOT NULL
          AND jsonb_array_length(e.source_evidence) BETWEEN 1 AND 500
          AND NOT EXISTS(SELECT 1 FROM public.stock_movements x WHERE x.shop_id=sale.shop_id AND x.reverses_id=sale.id AND x.id<>NEW.id);
        IF FOUND AND prior_cost IS NOT NULL AND v.known_asset_minor+prior_cost<=9007199254740991 THEN
          recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
        END IF;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;evidence:='[]'::jsonb;
      END IF;
    ELSIF NEW.kind='VOID' THEN
      SELECT cost_minor INTO prior_cost FROM cogs_stock_events
        WHERE shop_id=NEW.shop_id AND stock_movement_id=NEW.reverses_id AND kind='SALE';
      IF FOUND AND prior_cost IS NOT NULL AND v.unknown_base=0 THEN
        recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
      ELSE
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSE
      -- Manual IN/OUT/CORRECTION, unqualified DAMAGE, uncertain returns or old stock:
      -- do not fabricate COGS without an authenticated immutable source.
      reason:='MISSING_COST_EVIDENCE';next_unknown:=NEW.after_pieces;
    END IF;
    IF NEW.after_pieces=0 THEN next_asset:=0;next_unknown:=0; END IF;
    IF next_asset<0 OR next_asset>9007199254740991 THEN
      RAISE EXCEPTION 'COGS_ASSET_BOUNDS' USING ERRCODE='23514';
    END IF;
    UPDATE cogs_product_valuations SET
      on_hand_base=NEW.after_pieces,unknown_base=next_unknown,
      known_asset_minor=next_asset,version=version+1,updated_at=now()
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
    INSERT INTO cogs_stock_events
      (shop_id,product_id,stock_movement_id,invoice_line_id,
       source_purchase_receipt_line_id,kind,physical_base,on_hand_before,on_hand_after,
       valuation_version,asset_before,asset_after,unknown_before,unknown_after,
       cost_minor,unknown_reason,source_evidence)
    VALUES (NEW.shop_id,NEW.product_id,NEW.id,NEW.invoice_line_id,
      NEW.purchase_receipt_line_id,NEW.kind,NEW.delta_pieces,
      NEW.before_pieces,NEW.after_pieces,v.version+1,
      v.known_asset_minor,next_asset,v.unknown_base,next_unknown,
      recognized_cost,reason,evidence);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'COGS_SIDECAR_SKIPPED: SQLSTATE %, event %, cause %',
      SQLSTATE,NEW.id,SQLERRM;
    -- Never prevent the clinical equivalent of a valid billing operation.
  END;
  RETURN NEW;
END $$;
