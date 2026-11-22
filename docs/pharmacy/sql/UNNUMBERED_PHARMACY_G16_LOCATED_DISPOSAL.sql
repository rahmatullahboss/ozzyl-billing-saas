-- Forward candidate after manufacturer/GRN cost and G16 quarantine.
ALTER TABLE public.pharmacy_lot_custody_actions ADD COLUMN location_id uuid;
ALTER TABLE public.pharmacy_lot_custody_actions ADD CONSTRAINT pharmacy_g16_disposal_location_fk
 FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id);
ALTER TABLE public.pharmacy_lot_custody_actions ADD CONSTRAINT pharmacy_g16_disposal_location_kind
 CHECK(location_id IS NULL OR kind='DISPOSE');
CREATE OR REPLACE VIEW public.pharmacy_g16_lot_locations WITH (security_invoker=true) AS
 SELECT shop_id,product_id,batch_id,location_id,sum(delta)::bigint AS physical_base
 FROM (
   SELECT e.shop_id,e.product_id,e.batch_id,m.location_id,
      (e.saleable_delta+e.quarantine_delta)::bigint AS delta
   FROM public.pharmacy_batch_events e JOIN public.stock_movements m
     ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id AND m.product_id=e.product_id
   WHERE m.location_id IS NOT NULL AND e.kind IN('RECEIVE','SALE')
   UNION ALL
   SELECT v.shop_id,v.product_id,v.batch_id,e.location_id,e.delta_physical_base
   FROM public.pharmacy_g16_transfer_evidence v JOIN public.location_stock_events e
     ON e.shop_id=v.shop_id AND e.source_id=v.event_id AND e.product_id=v.product_id
   WHERE e.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
   UNION ALL
   SELECT a.shop_id,a.product_id,a.batch_id,m.location_id,a.physical_delta
   FROM public.pharmacy_lot_custody_actions a JOIN public.stock_movements m
    ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id AND m.product_id=a.product_id
   WHERE a.kind='DISPOSE' AND m.kind='DAMAGE' AND m.location_id IS NOT NULL
 ) movements GROUP BY shop_id,product_id,batch_id,location_id;



CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind='ADJUST' THEN
   IF NEW.delta_physical_base>=0 OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.pharmacy_lot_custody_actions a
     WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_physical_base
       AND a.location_id=NEW.location_id AND a.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCATION_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.source_kind NOT IN('GRN','SALE','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
   OR NEW.delta_reserved_base<>0
   OR (NEW.source_kind IN('GRN','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE') AND NEW.delta_physical_base<=0)
   OR (NEW.source_kind IN('SALE','TRANSFER_DISPATCH') AND NEW.delta_physical_base>=0)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind LIKE 'TRANSFER_%' AND NOT EXISTS(
   SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
   JOIN public.branch_transfers t ON t.shop_id=v.shop_id AND t.id=v.transfer_id
   JOIN public.branch_transfer_events ev ON ev.shop_id=v.shop_id AND ev.id=v.event_id
   WHERE v.shop_id=NEW.shop_id AND v.event_id=NEW.source_id AND v.product_id=NEW.product_id
    AND v.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text AND
     ((NEW.source_kind='TRANSFER_DISPATCH' AND v.action='DISPATCH' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=-(v.item->>'dispatchBase')::bigint)
     OR (NEW.source_kind='TRANSFER_ACCEPT' AND v.action='RECEIVE' AND NEW.location_id=t.destination_location_id
       AND NEW.delta_physical_base=(v.item->>'acceptedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_QUARANTINE' AND v.action='RECEIVE'
       AND EXISTS(SELECT 1 FROM public.inventory_locations q JOIN public.inventory_locations d
         ON d.shop_id=q.shop_id AND d.id=t.destination_location_id
         WHERE q.shop_id=NEW.shop_id AND q.id=NEW.location_id AND q.kind='QUARANTINE'
          AND q.active AND q.branch_id IS NOT DISTINCT FROM d.branch_id
          AND q.id::text=ev.event_detail->>'quarantineLocationId')
       AND NEW.delta_physical_base=(v.item->>'quarantinedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_RETURN' AND v.action='RETURN_RECEIVE' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=(v.item->>'receivedBackBase')::bigint)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;




CREATE OR REPLACE FUNCTION public.pharmacy_g16_movement_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_active boolean; v_source uuid; v_kind text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 SELECT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
   INTO v_active;
 IF NOT v_active AND NEW.location_id IS NULL THEN RETURN NEW; END IF;
 IF v_active AND NEW.kind='DAMAGE' AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
        AND a.kind='DISPOSE' AND a.location_id=NEW.location_id AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_pieces
        AND a.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text
        AND e.source_kind='ADJUST' AND e.location_id=NEW.location_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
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
CREATE OR REPLACE FUNCTION public.pharmacy_g16_verify_partition_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF NEW.source_kind NOT LIKE 'TRANSFER_%' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)
       OR (NEW.source_kind='ADJUST' AND m.kind='DAMAGE' AND EXISTS(
         SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=m.shop_id AND a.stock_movement_id=m.id
          AND a.id=NEW.source_id AND a.location_id=NEW.location_id AND a.kind='DISPOSE'))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;
-- Internal pharmacy projection, called only by existing no-login G16 poster.
CREATE FUNCTION public.pharmacy_g16_prepare_disposal(
 p_shop uuid,p_batch uuid,p_location uuid,p_pieces bigint,p_reason text,p_evidence text,p_actor uuid,p_move uuid
) RETURNS TABLE(action_id uuid,product_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE b record; prod uuid; v_id uuid;
BEGIN
 IF p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid OR
    p_pieces IS NULL OR p_pieces NOT BETWEEN 1 AND 1000000000 OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 OR
    p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 8 AND 200
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.pharmacy_operator_approvals a
   ON a.shop_id=m.shop_id AND a.user_id=m.user_id
   WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL AND a.active
    AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests v
     WHERE v.shop_id=p_shop AND v.operator_user_id=p_actor AND v.status='VERIFIED'
       AND v.verified_by IS NOT NULL AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
       AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later
          WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id AND (later.requested_at,later.id)>(v.requested_at,v.id)))
   FOR SHARE OF m,a)
 THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT b0.product_id INTO prod FROM public.pharmacy_batches b0 WHERE b0.shop_id=p_shop AND b0.id=p_batch;
 IF prod IS NULL THEN RAISE EXCEPTION 'PHARMACY_BATCH_NOT_FOUND' USING ERRCODE='23503'; END IF;
 PERFORM 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=prod FOR UPDATE;
 SELECT * INTO b FROM public.pharmacy_batches b0 WHERE b0.shop_id=p_shop AND b0.id=p_batch FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_cost_evidence c WHERE c.shop_id=p_shop AND c.batch_id=p_batch)
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=p_shop AND c.product_id=prod)
 OR b.saleable_pieces<>0 OR b.quarantined_pieces<p_pieces
 OR p_pieces>COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
   WHERE v.shop_id=p_shop AND v.batch_id=p_batch AND v.location_id=p_location),0)
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations a WHERE a.shop_id=p_shop AND a.product_id=prod AND a.enabled)
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCAL_HELD_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(p_shop,prod);
 INSERT INTO public.pharmacy_lot_custody_actions(shop_id,product_id,batch_id,kind,pieces,saleable_delta,quarantine_delta,physical_delta,stock_movement_id,reason,evidence_reference,actor_user_id,location_id)
 VALUES(p_shop,prod,p_batch,'DISPOSE',p_pieces,0,-p_pieces,-p_pieces,p_move,btrim(p_reason),btrim(p_evidence),p_actor,p_location)
 RETURNING id INTO v_id;
 UPDATE public.pharmacy_batches SET quarantined_pieces=quarantined_pieces-p_pieces WHERE shop_id=p_shop AND id=p_batch;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'PHARMACY_CONTROLLED_DISPOSAL',p_batch,
   jsonb_build_object('actionId',v_id,'movementId',p_move,'locationId',p_location,'pieces',p_pieces,'evidenceReference',p_evidence));
 RETURN QUERY SELECT v_id,prod;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_prepare_disposal(uuid,uuid,uuid,bigint,text,text,uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_prepare_disposal(uuid,uuid,uuid,bigint,text,text,uuid,uuid) TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.pharmacy_g16_dispose_lot(
 p_shop uuid,p_batch uuid,p_location uuid,p_revision bigint,p_pieces bigint,p_reason text,p_evidence text,p_actor uuid,p_session text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE prep record; p record; s record; v_branch uuid; v_move uuid:=gen_random_uuid();
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations
   WHERE shop_id=p_shop AND id=p_location AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT * INTO prep FROM public.pharmacy_g16_prepare_disposal(p_shop,p_batch,p_location,p_pieces,p_reason,p_evidence,p_actor,v_move);
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO p FROM public.catalog_products
   WHERE shop_id=p_shop AND id=prep.product_id FOR UPDATE;
 SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock
   WHERE shop_id=p_shop AND location_id=p_location AND product_id=prep.product_id FOR UPDATE;
 IF NOT FOUND OR p_revision IS NULL OR s.revision<>p_revision OR s.reserved_base<>0 OR p.reserved_pieces<>0
   OR s.physical_base<p_pieces OR p.stock_on_hand<p_pieces OR NOT p.track_stock OR p.unit_code<>'PCS'
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_STALE_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-p_pieces,revision=revision+1
   WHERE shop_id=p_shop AND location_id=p_location AND product_id=prep.product_id;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_location,prep.product_id,'ADJUST',prep.action_id,s.physical_base,-p_pieces,s.physical_base-p_pieces,0,0,0,p_actor);
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_pieces,updated_at=now() WHERE shop_id=p_shop AND id=prep.product_id;
 INSERT INTO public.stock_movements(id,shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
 VALUES(v_move,p_shop,prep.product_id,p_actor,'DAMAGE',-p_pieces,p.stock_on_hand,p.stock_on_hand-p_pieces,btrim(p_reason),p_location);
 IF NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move
   AND product_id=prep.product_id AND physical_base=-p_pieces AND on_hand_after=p.stock_on_hand-p_pieces)
 OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=prep.product_id AND on_hand_base=p.stock_on_hand-p_pieces)
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN prep.action_id;
END $fn$;
ALTER FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) TO ozzyl_app;
