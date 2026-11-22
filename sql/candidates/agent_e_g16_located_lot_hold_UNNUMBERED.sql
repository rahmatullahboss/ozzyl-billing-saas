-- QA-only successor to canonical A00 #100. Physical location stays unchanged.
-- No automatic stock release, sale approval, physical or financial movement.
ALTER TABLE public.pharmacy_lot_custody_actions DROP CONSTRAINT pharmacy_g16_disposal_location_kind;
ALTER TABLE public.pharmacy_lot_custody_actions ADD CONSTRAINT pharmacy_g16_disposal_location_kind CHECK(location_id IS NULL OR kind IN('DISPOSE','RECALL','QUARANTINE','EXPIRE_HOLD'));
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
  SELECT COALESCE(sum(x.pieces),0) AS pieces FROM public.pharmacy_lot_custody_actions x
   WHERE x.shop_id=b.shop_id AND x.product_id=b.product_id AND x.batch_id=b.id AND x.kind IN('RECALL','EXPIRE_HOLD','QUARANTINE') AND x.location_id IS NOT NULL
 ) localhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)-COALESCE((SELECT sum(sr.from_saleable) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces+localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.pharmacy_lot_custody_actions x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.kind='DISPOSE'),0)=b.quarantined_pieces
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
-- Narrow irreversible recall column permission for the existing private poster,
-- coupled to the immutable same-transaction original hold action.
GRANT UPDATE(recalled) ON public.pharmacy_batches TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_pharmacy_guard_recall_flag() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
 BEGIN
 IF current_user='ozzyl_g16_bill_poster' AND NEW.recalled IS DISTINCT FROM OLD.recalled THEN
  IF OLD.recalled OR NOT NEW.recalled OR NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
   WHERE a.shop_id=OLD.shop_id AND a.batch_id=OLD.id AND a.product_id=OLD.product_id AND a.kind='RECALL'
   AND a.location_id IS NOT NULL AND a.pieces=OLD.saleable_pieces AND a.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'PHARMACY_RECALL_ORIGINAL_ACTION_REQUIRED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
 END $guard$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_guard_recall_flag() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_pharmacy_guard_recall_flag BEFORE UPDATE OF recalled ON public.pharmacy_batches FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_guard_recall_flag();

-- Restriction is safety-only; owner may restrict despite revoked dispensing credential.
-- Full physical quarantine movement/disposal remains a distinct governed workflow.
CREATE FUNCTION public.pharmacy_g16_hold_lot(p_shop uuid,p_batch uuid,p_location uuid,p_kind text,p_reason text,p_evidence text,p_actor uuid,p_session text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $hold$
 DECLARE b record; p record; s record; prod uuid; v_branch uuid; action_id uuid:=gen_random_uuid(); qty bigint;
 BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN('RECALL','QUARANTINE','EXPIRE_HOLD') OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300
 OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 8 AND 200 THEN RAISE EXCEPTION 'PHARMACY_CUSTODY_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND active AND kind IN('SALEABLE','QUARANTINE') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_HOLD_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT product_id INTO prod FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=prod FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<>0
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=prod)
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch AND product_id=prod FOR UPDATE;
 IF NOT FOUND OR b.saleable_pieces+b.quarantined_pieces<=0 OR b.saleable_pieces>0 AND b.quarantined_pieces>0
 OR NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=prod AND v.batch_id=p_batch AND v.location_proven AND v.source_location_id=p_location AND v.transit_line_id IS NULL)
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_EXACT_LOCATED_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base INTO s FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location AND product_id=prod FOR UPDATE;
 IF NOT FOUND OR s.reserved_base<>0 OR s.physical_base<b.saleable_pieces+b.quarantined_pieces
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_LOCATION_STOCK_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_kind='EXPIRE_HOLD' AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR p_kind='RECALL' AND b.recalled OR p_kind<>'RECALL' AND b.saleable_pieces=0
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_INVALID_STATE' USING ERRCODE='23514'; END IF;
 qty=b.saleable_pieces;
 INSERT INTO public.pharmacy_lot_custody_actions(id,shop_id,product_id,batch_id,kind,pieces,saleable_delta,quarantine_delta,physical_delta,reason,evidence_reference,actor_user_id,location_id)
 VALUES(action_id,p_shop,prod,p_batch,p_kind,qty,-qty,qty,0,btrim(p_reason),btrim(p_evidence),p_actor,p_location);
 UPDATE public.pharmacy_batches SET saleable_pieces=0,quarantined_pieces=quarantined_pieces+qty,recalled=(recalled OR p_kind='RECALL') WHERE shop_id=p_shop AND id=p_batch;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'PHARMACY_BATCH_RESTRICTED',p_batch,jsonb_build_object('actionId',action_id,'kind',p_kind,'pieces',qty,'locationId',p_location,'evidenceReference',p_evidence,'physicalStockChanged',false));
 RETURN action_id;
 END $hold$;
ALTER FUNCTION public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text) FROM PUBLIC,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text) TO ozzyl_app;

-- Independent existing read-only verifier proves no loss, no phantom stock,
-- and a held exact original batch at its current physical location.
CREATE FUNCTION public.g16_pharmacy_hold_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
 BEGIN
 IF NEW.kind NOT IN('RECALL','QUARANTINE','EXPIRE_HOLD') OR NEW.location_id IS NULL THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id AND v.batch_id=NEW.batch_id AND v.location_proven AND v.source_location_id=NEW.location_id AND v.transit_line_id IS NULL AND v.saleable_pieces=0 AND v.quarantined_pieces>=NEW.pieces)
 THEN RAISE EXCEPTION 'PHARMACY_HOLD_ORIGINAL_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
 END $verify$;
ALTER FUNCTION public.g16_pharmacy_hold_complete() OWNER TO ozzyl_g16_pharmacy_verifier;
REVOKE ALL ON FUNCTION public.g16_pharmacy_hold_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_pharmacy_hold_complete AFTER INSERT ON public.pharmacy_lot_custody_actions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_hold_complete();
