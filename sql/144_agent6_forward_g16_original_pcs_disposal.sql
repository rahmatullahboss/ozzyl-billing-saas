-- QA ONLY. Forward-only exact PCS quarantine disposal. Requires original quarantine history.
-- The original movement and COGS sidecar remain the only stock/cost authority.
ALTER TABLE public.g16_pcs_quarantine_events
 DROP CONSTRAINT g16_pcs_quarantine_events_action_check,
 DROP CONSTRAINT g16_pcs_quarantine_events_check,
 DROP CONSTRAINT g16_pcs_quarantine_events_check1,
 ADD COLUMN stock_movement_id uuid,
 ADD CONSTRAINT g16_pcs_disposal_movement_fk FOREIGN KEY(shop_id,stock_movement_id) REFERENCES public.stock_movements(shop_id,id),
 ADD CONSTRAINT g16_pcs_disposal_movement_unique UNIQUE(shop_id,stock_movement_id),
 ADD CONSTRAINT g16_pcs_quarantine_action_v2 CHECK(action IN('HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION','RELEASE','DISPOSE')),
 ADD CONSTRAINT g16_pcs_quarantine_route_v2 CHECK((source_location_id=destination_location_id)=(action='DISPOSE')),
 ADD CONSTRAINT g16_pcs_quarantine_origin_v2 CHECK(CASE WHEN action IN('RELEASE','DISPOSE') THEN num_nonnulls(origin_hold_id,origin_transfer_event_id)=1 ELSE num_nonnulls(origin_hold_id,origin_transfer_event_id)=0 END),
 ADD CONSTRAINT g16_pcs_quarantine_disposal_v2 CHECK((action='DISPOSE')=(stock_movement_id IS NOT NULL));
GRANT SELECT,INSERT ON public.g16_pcs_quarantine_events TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.branch_transfers,public.branch_transfer_events TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_guard_pcs_disposal_receipt() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NEW.action='DISPOSE' AND current_user<>'ozzyl_g16_bill_poster' THEN
   RAISE EXCEPTION 'G16_PCS_DISPOSAL_WRITER_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER g16_pcs_disposal_receipt_guard BEFORE INSERT ON public.g16_pcs_quarantine_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_guard_pcs_disposal_receipt();
REVOKE ALL ON FUNCTION public.g16_guard_pcs_disposal_receipt() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

CREATE FUNCTION public.g16_dispose_original_pcs_quarantine(
 p_shop uuid,p_actor uuid,p_session text,p_product uuid,p_location uuid,p_revision bigint,
 p_qty bigint,p_hold uuid,p_transfer uuid,p_evidence text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE p record; s record; v_branch uuid; v_remaining bigint; v_physical bigint; v_reserved bigint;
 v_transit bigint; v_claims bigint; v_event uuid:=gen_random_uuid(); v_move uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN
  RAISE EXCEPTION 'G16_PCS_DISPOSAL_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000000000 OR p_revision IS NULL OR p_revision<0
 OR num_nonnulls(p_hold,p_transfer)<>1 OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 12 AND 1000
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND active AND kind='QUARANTINE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT id,track_stock,active,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products
 WHERE shop_id=p_shop AND id=p_product FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR NOT p.active OR p.unit_code<>'PCS'
 OR EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p_product AND serial_tracking_enabled)
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=p_shop AND product_id=p_product AND base_units_per_unit<>1)
 OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=p_product)
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product FOR UPDATE;
 IF NOT FOUND OR s.revision<>p_revision OR s.reserved_base<>0 OR s.physical_base<p_qty
 OR p.stock_on_hand-p.reserved_pieces<p_qty THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_STALE_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p_product;
 SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p_product;
 SELECT COALESCE(sum(reserved_base),0) INTO v_claims FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p_product;
 IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claims<>p.reserved_pieces
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 IF p_hold IS NOT NULL THEN
  SELECT h.quantity_base-COALESCE((SELECT sum(r.quantity_base) FROM public.g16_pcs_quarantine_events r
    WHERE r.shop_id=h.shop_id AND r.origin_hold_id=h.id AND r.action IN('RELEASE','DISPOSE')),0)
  INTO v_remaining FROM public.g16_pcs_quarantine_events h
  WHERE h.shop_id=p_shop AND h.id=p_hold AND h.product_id=p_product AND h.destination_location_id=p_location
   AND h.action IN('HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION')
   AND EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
    AND e.source_kind='ADJUST' AND e.location_id=h.destination_location_id AND e.product_id=h.product_id
    AND e.delta_physical_base=h.quantity_base AND e.delta_reserved_base=0 AND e.actor_user_id=h.actor_user_id)
   AND EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
    AND e.source_kind='ADJUST' AND e.location_id=h.source_location_id AND e.product_id=h.product_id
    AND e.delta_physical_base=-h.quantity_base AND e.delta_reserved_base=0 AND e.actor_user_id=h.actor_user_id);
 ELSE
  SELECT e.delta_physical_base-COALESCE((SELECT sum(r.quantity_base) FROM public.g16_pcs_quarantine_events r
    WHERE r.shop_id=e.shop_id AND r.product_id=e.product_id AND r.origin_transfer_event_id=t.id AND r.action IN('RELEASE','DISPOSE')),0)
  INTO v_remaining FROM public.location_stock_events e JOIN public.branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
   JOIN public.branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
   JOIN public.inventory_locations d ON d.shop_id=h.shop_id AND d.id=h.destination_location_id
  WHERE e.shop_id=p_shop AND t.id=p_transfer AND e.product_id=p_product AND e.location_id=p_location
   AND t.action='RECEIVE' AND e.source_kind='TRANSFER_QUARANTINE' AND e.delta_physical_base>0
   AND e.delta_reserved_base=0 AND e.actor_user_id=t.actor_user_id AND t.event_detail->>'quarantineLocationId'=e.location_id::text
   AND d.branch_id IS NOT DISTINCT FROM v_branch;
 END IF;
 IF NOT FOUND OR v_remaining IS NULL OR v_remaining<p_qty
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_ORIGIN_EXHAUSTED' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-p_qty,revision=revision+1
 WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product AND revision=s.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_LOCATION_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=p_product AND stock_on_hand=p.stock_on_hand AND reserved_pieces=p.reserved_pieces;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
 VALUES(p_shop,p_product,p_actor,'DAMAGE',-p_qty,p.stock_on_hand,p.stock_on_hand-p_qty,left('G16 quarantine disposal '||v_event||': '||p_evidence,300),p_location) RETURNING id INTO v_move;
 -- Existing finance sidecar must actually record the reduction. It currently
 -- deliberately marks manual loss unknown; no guessed cost or cash posting.
 IF NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move
   AND product_id=p_product AND physical_base=-p_qty AND on_hand_after=p.stock_on_hand-p_qty)
 OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=p_product AND on_hand_base=p.stock_on_hand-p_qty)
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_location,p_product,'ADJUST',v_event,s.physical_base,-p_qty,s.physical_base-p_qty,0,0,0,p_actor);
 INSERT INTO public.g16_pcs_quarantine_events(shop_id,id,product_id,source_location_id,destination_location_id,action,quantity_base,origin_hold_id,origin_transfer_event_id,actor_user_id,inspection_evidence,stock_movement_id)
 VALUES(p_shop,v_event,p_product,p_location,p_location,'DISPOSE',p_qty,p_hold,p_transfer,p_actor,btrim(p_evidence),v_move);
 RETURN jsonb_build_object('eventId',v_event,'action','DISPOSE','quantityBase',p_qty,'stockMovementId',v_move,'valuationStatus','REVIEW_REQUIRED','moneyPosted',false);
END $f$;
REVOKE ALL ON FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text) TO ozzyl_g16_executor;
