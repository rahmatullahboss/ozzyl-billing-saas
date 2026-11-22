-- QA-only: physical salvage eligibility, NOT a stock/cost receipt.
-- Original nonstock serial events remain the sole custody evidence source.
ALTER TABLE public.electronics_serial_events
 DROP CONSTRAINT serial_nonstock_fields,
 ADD CONSTRAINT serial_nonstock_fields CHECK(
   (event_type IN('NONSTOCK_HELD','NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED') AND nonstock_origin_event_id IS NOT NULL
     AND nonstock_location_id IS NOT NULL AND length(btrim(coalesce(nonstock_reference,''))) BETWEEN 5 AND 120
     AND length(btrim(note))>=12 AND invoice_line_id IS NOT NULL)
   OR (event_type NOT IN('NONSTOCK_HELD','NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED') AND nonstock_origin_event_id IS NULL
     AND nonstock_location_id IS NULL AND nonstock_reference IS NULL)),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED','TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST','QUARANTINE_RELEASED','WARRANTY_REPAIR_RECEIVED','WARRANTY_REPAIR_HANDED_BACK','NONSTOCK_HELD','NONSTOCK_DISPOSED','STOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED'));

-- Marker is schema-only so older runtime cannot accidentally interpret the
-- inspection as a disposition; no privileges or additional stock writer.
CREATE FUNCTION public.g16_nonstock_salvage_inspection_ready() RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_nonstock_salvage_inspection_ready() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type IN('NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED') THEN
   IF NEW.nonstock_origin_event_id IS NULL OR session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
     OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events h WHERE h.shop_id=NEW.shop_id AND h.unit_id=NEW.unit_id AND h.nonstock_origin_event_id=NEW.nonstock_origin_event_id
       AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=NEW.nonstock_location_id AND h.invoice_line_id=NEW.invoice_line_id)
     OR EXISTS(SELECT 1 FROM public.electronics_serial_events d WHERE d.shop_id=NEW.shop_id AND d.unit_id=NEW.unit_id AND d.nonstock_origin_event_id=NEW.nonstock_origin_event_id AND d.event_type='NONSTOCK_DISPOSED')
     OR (NEW.event_type='NONSTOCK_SALVAGE_REJECTED' AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events i WHERE i.shop_id=NEW.shop_id AND i.unit_id=NEW.unit_id AND i.nonstock_origin_event_id=NEW.nonstock_origin_event_id AND i.event_type='NONSTOCK_SALVAGE_INSPECTED' AND i.nonstock_location_id=NEW.nonstock_location_id))
   THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 IF NEW.nonstock_origin_event_id IS NOT NULL AND session_user='ozzyl_app' AND current_user='ozzyl_g16_bill_poster'
 AND EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
 JOIN public.g16_immediate_refund_lines q ON q.shop_id=e.shop_id AND q.invoice_line_id=e.invoice_line_id AND e.unit_id=ANY(COALESCE(q.damaged_unit_ids,q.serial_unit_ids))
 WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_origin_event_id AND e.event_type='RETURNED' AND e.order_partial_return_id IS NULL
 AND e.handover_line_id IS NULL AND e.unit_id=NEW.unit_id AND e.invoice_line_id=NEW.invoice_line_id AND u.state='RETURN_NONSTOCK'
 AND u.invoice_line_id=e.invoice_line_id AND q.damaged_serial_keys IS NOT NULL AND q.actor_user_id=e.actor_user_id)
 THEN
  IF public.g16_immediate_damaged_refund_member(NEW.shop_id,NEW.invoice_line_id,NEW.unit_id,false) THEN RETURN NEW; END IF;
 END IF;
 IF NEW.nonstock_origin_event_id IS NOT NULL AND (
 session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NOT EXISTS(
  SELECT 1 FROM public.electronics_serial_events e
  JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
  JOIN public.invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.partial_return_id=e.order_partial_return_id AND l.invoice_line_id=e.invoice_line_id
  WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_origin_event_id AND e.event_type='RETURNED'
    AND e.unit_id=NEW.unit_id AND e.invoice_line_id=NEW.invoice_line_id AND u.state='RETURN_NONSTOCK'
    AND u.invoice_line_id=e.invoice_line_id AND NOT l.restockable AND l.restocked_pieces=0
    AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id)))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_disposition(p_shop uuid,p_unit uuid,p_origin uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,p_action text,p_serial text,p_reference text,p_note text,p_confirmed boolean)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; orig record; loc record; hold record; eid uuid; product uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_action NOT IN('HOLD','DISPOSE','SALVAGE_INSPECT','SALVAGE_REJECT') OR p_confirmed IS DISTINCT FROM true
 OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 120 OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT product_id INTO product FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=product FOR UPDATE;
 SELECT id,state,serial_key,invoice_line_id,handover_line_id INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR u.state<>'RETURN_NONSTOCK' OR u.serial_key IS DISTINCT FROM upper(btrim(p_serial))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_UNIT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT e.*,l.invoice_id INTO orig FROM public.electronics_serial_events e
 JOIN public.invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.partial_return_id=e.order_partial_return_id AND l.invoice_line_id=e.invoice_line_id
 WHERE e.shop_id=p_shop AND e.id=p_origin AND e.unit_id=p_unit AND e.invoice_line_id=u.invoice_line_id
  AND e.event_type='RETURNED' AND NOT l.restockable AND l.restocked_pieces=0 AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id);
 IF NOT FOUND THEN
  SELECT e.*,l.invoice_id INTO orig FROM public.electronics_serial_events e
   JOIN public.g16_immediate_refund_lines q ON q.shop_id=e.shop_id AND q.invoice_line_id=e.invoice_line_id AND e.unit_id=ANY(COALESCE(q.damaged_unit_ids,q.serial_unit_ids))
   JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   WHERE e.shop_id=p_shop AND e.id=p_origin AND e.unit_id=p_unit AND e.invoice_line_id=u.invoice_line_id
   AND e.event_type='RETURNED' AND e.order_partial_return_id IS NULL AND e.handover_line_id IS NULL
   AND q.damaged_serial_keys IS NOT NULL AND q.actor_user_id=e.actor_user_id
   AND public.g16_immediate_damaged_refund_member(p_shop,u.invoice_line_id,p_unit,false);
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO loc FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND kind='QUARANTINE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_DISPOSED')
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_ALREADY_DISPOSED' USING ERRCODE='23514'; END IF;
 SELECT * INTO hold FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_HELD';
 IF (p_action='HOLD' AND hold.id IS NOT NULL) OR (p_action IN('DISPOSE','SALVAGE_INSPECT','SALVAGE_REJECT') AND (hold.id IS NULL OR hold.nonstock_location_id IS DISTINCT FROM p_location))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_HOLD_MISMATCH' USING ERRCODE='23514'; END IF;
 -- Inspection is not a recovery movement. It preserves nonstock custody and
 -- blocks disposal until a contradictory physical inspection is recorded.
 IF p_action='SALVAGE_INSPECT' AND EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_INSPECTED')
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_ALREADY_INSPECTED' USING ERRCODE='23514'; END IF;
 IF p_action IN('DISPOSE','SALVAGE_REJECT') THEN
   IF EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_INSPECTED')
     AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_REJECTED') THEN
      IF p_action='DISPOSE' THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_REVIEW_REQUIRED' USING ERRCODE='23514'; END IF;
   ELSIF p_action='SALVAGE_REJECT' THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_NOT_PENDING' USING ERRCODE='23514';
   END IF;
 END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,product);
 INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,nonstock_origin_event_id,nonstock_location_id,nonstock_reference)
 VALUES(p_shop,p_unit,CASE p_action WHEN 'HOLD' THEN 'NONSTOCK_HELD' WHEN 'SALVAGE_INSPECT' THEN 'NONSTOCK_SALVAGE_INSPECTED' WHEN 'SALVAGE_REJECT' THEN 'NONSTOCK_SALVAGE_REJECTED' ELSE 'NONSTOCK_DISPOSED' END,u.invoice_line_id,u.handover_line_id,p_actor,btrim(p_note),p_origin,p_location,btrim(p_reference))
 RETURNING id INTO eid;
 RETURN eid;
END $f$;
