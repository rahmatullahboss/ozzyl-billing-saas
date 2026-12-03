-- Proposed only: additive location evidence on original cycle count.
-- Requires g16 stock, original tracked order and supplier-return candidates. No migration admission.
ALTER TABLE public.inventory_cycle_counts
 ADD COLUMN location_id uuid,
 ADD COLUMN location_revision bigint,
 ADD COLUMN location_observed_base bigint,
 ADD COLUMN location_reserved_base bigint,
 ADD COLUMN location_counted_base bigint,
 ADD COLUMN authority_epoch bigint,
 ADD CONSTRAINT g16_count_location_fk FOREIGN KEY(shop_id,location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id),
 ADD CONSTRAINT g16_count_location_evidence CHECK(
 (location_id IS NULL AND location_revision IS NULL AND location_observed_base IS NULL AND location_reserved_base IS NULL AND location_counted_base IS NULL AND authority_epoch IS NULL)
 OR (location_id IS NOT NULL AND location_revision IS NOT NULL AND location_revision>=0 AND authority_epoch IS NOT NULL AND authority_epoch>0
 AND location_observed_base IS NOT NULL AND location_reserved_base IS NOT NULL AND location_counted_base IS NOT NULL
 AND location_observed_base BETWEEN 0 AND 1000000000 AND location_reserved_base BETWEEN 0 AND location_observed_base
 AND location_counted_base BETWEEN location_reserved_base AND 1000000000
 AND location_counted_base-location_observed_base=variance_base_units));
GRANT SELECT ON public.inventory_cycle_counts TO ozzyl_g16_bill_poster;
GRANT UPDATE(status,resolved_by,resolved_at,stock_movement_id) ON public.inventory_cycle_counts TO ozzyl_g16_bill_poster;

-- Existing 068 trigger continues to verify original movement/global quantities.
-- Additional fence: explicit local counts cannot be approved by the legacy app writer.
CREATE FUNCTION public.g16_guard_location_count_resolution() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $f$
BEGIN
 IF ROW(NEW.location_id,NEW.location_revision,NEW.location_observed_base,NEW.location_reserved_base,NEW.location_counted_base,NEW.authority_epoch)
 IS DISTINCT FROM ROW(OLD.location_id,OLD.location_revision,OLD.location_observed_base,OLD.location_reserved_base,OLD.location_counted_base,OLD.authority_epoch)
 THEN RAISE EXCEPTION 'G16_COUNT_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF OLD.location_id IS NOT NULL AND NEW.status='APPROVED' AND current_user<>'ozzyl_g16_bill_poster'
 THEN RAISE EXCEPTION 'G16_COUNT_APPROVAL_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER g16_count_resolution_guard BEFORE UPDATE ON public.inventory_cycle_counts FOR EACH ROW EXECUTE FUNCTION public.g16_guard_location_count_resolution();

CREATE FUNCTION public.g16_approve_original_location_count(p_shop uuid,p_count uuid,p_actor uuid,p_session text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE c record; p record; l record; a record; v_branch uuid; v_movement uuid; v_delta bigint;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'G16_COUNT_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 SELECT epoch,mode INTO a FROM public.g16_shop_authority WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO c FROM public.inventory_cycle_counts WHERE shop_id=p_shop AND id=p_count FOR UPDATE;
 IF NOT FOUND OR c.status<>'PENDING' OR c.location_id IS NULL OR a.mode IS DISTINCT FROM 'ACTIVE' OR a.epoch IS DISTINCT FROM c.authority_epoch
 THEN RAISE EXCEPTION 'G16_COUNT_AUTHORITY_OR_SOURCE_STALE' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=c.location_id AND active AND kind IN('SALEABLE','WAREHOUSE') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_COUNT_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces,stock_revision INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=c.product_id FOR UPDATE;
 IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR c.unit_code<>'PCS' OR p.stock_revision<>c.observed_stock_revision OR p.stock_on_hand<>c.observed_base_units OR p.reserved_pieces<>c.observed_reserved_base_units
 THEN RAISE EXCEPTION 'G16_COUNT_GLOBAL_STALE' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id)
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
 THEN RAISE EXCEPTION 'G16_COUNT_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO l FROM public.location_stock WHERE shop_id=p_shop AND location_id=c.location_id AND product_id=p.id FOR UPDATE;
 IF NOT FOUND OR l.revision<>c.location_revision OR l.physical_base<>c.location_observed_base OR l.reserved_base<>c.location_reserved_base
 THEN RAISE EXCEPTION 'G16_COUNT_LOCATION_STALE' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(physical_base),0),COALESCE(SUM(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
 SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
 SELECT COALESCE(SUM(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
 IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces
 THEN RAISE EXCEPTION 'G16_COUNT_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 v_delta:=c.variance_base_units;
 IF c.location_counted_base<l.reserved_base OR p.stock_on_hand+v_delta<>c.counted_base_units OR c.counted_base_units<p.reserved_pieces
 OR (v_delta<>0 AND (c.reason IS NULL OR length(btrim(c.reason))<5))
 THEN RAISE EXCEPTION 'G16_COUNT_VARIANCE_INVALID' USING ERRCODE='23514'; END IF;
 IF v_delta<>0 THEN
  UPDATE public.location_stock SET physical_base=c.location_counted_base,revision=revision+1
    WHERE shop_id=p_shop AND product_id=p.id AND location_id=c.location_id AND revision=l.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_COUNT_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,c.location_id,p.id,'ADJUST',p_count,l.physical_base,v_delta,c.location_counted_base,l.reserved_base,0,l.reserved_base,p_actor);
  UPDATE public.catalog_products SET stock_on_hand=c.counted_base_units,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND stock_on_hand=p.stock_on_hand;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_COUNT_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
  VALUES(p_shop,p.id,p_actor,'CORRECTION',v_delta,p.stock_on_hand,c.counted_base_units,left('Cycle Count '||p_count||': '||c.reason,300),c.location_id) RETURNING id INTO v_movement;
 END IF;
 UPDATE public.inventory_cycle_counts SET status='APPROVED',resolved_by=p_actor,resolved_at=now(),stock_movement_id=v_movement
 WHERE shop_id=p_shop AND id=p_count AND status='PENDING';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_COUNT_ALREADY_RESOLVED' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('countId',p_count,'status','APPROVED','stockOnHandBaseUnits',c.location_counted_base::text,
 'globalStockOnHandBaseUnits',c.counted_base_units::text,'varianceBaseUnits',v_delta::text,'stockMovementId',v_movement,'locationId',c.location_id);
END $f$;
REVOKE ALL ON FUNCTION public.g16_approve_original_location_count(uuid,uuid,uuid,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_approve_original_location_count(uuid,uuid,uuid,text) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_approve_original_location_count(uuid,uuid,uuid,text) TO ozzyl_app;
