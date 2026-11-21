-- Exact physical warranty repair custody on the original claim and serial event histories.
-- Customer-owned units remain DELIVERED commercially; no quantity or financial movement.
-- No replacement completion is authorized here: that must use original governed exchange writer.
ALTER TABLE public.warranty_claim_events
 ADD COLUMN physical_action text,
 ADD COLUMN service_location_id uuid,
 ADD COLUMN serial_unit_id uuid,
 ADD CONSTRAINT warranty_service_event_scope UNIQUE(shop_id,id),
 ADD CONSTRAINT warranty_service_location_fk FOREIGN KEY(shop_id,service_location_id) REFERENCES public.inventory_locations(shop_id,id),
 ADD CONSTRAINT warranty_service_unit_fk FOREIGN KEY(shop_id,serial_unit_id) REFERENCES public.electronics_serial_units(shop_id,id),
 ADD CONSTRAINT warranty_service_physical_fields CHECK(
 (physical_action IS NULL AND service_location_id IS NULL AND serial_unit_id IS NULL)
 OR (physical_action IN('RECEIVE','HAND_BACK') AND service_location_id IS NOT NULL AND serial_unit_id IS NOT NULL
 AND ((physical_action='RECEIVE' AND status='IN_REPAIR') OR (physical_action='HAND_BACK' AND status IN('RESOLVED','REJECTED')))));
CREATE UNIQUE INDEX warranty_service_physical_action_once ON public.warranty_claim_events(shop_id,claim_id,physical_action) WHERE physical_action IS NOT NULL;
ALTER TABLE public.electronics_serial_events ADD COLUMN warranty_service_event_id uuid,
 ADD CONSTRAINT serial_warranty_service_event_fk FOREIGN KEY(shop_id,warranty_service_event_id) REFERENCES public.warranty_claim_events(shop_id,id),
 ADD CONSTRAINT serial_warranty_service_type CHECK((warranty_service_event_id IS NOT NULL)=(event_type IN('WARRANTY_REPAIR_RECEIVED','WARRANTY_REPAIR_HANDED_BACK'))),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN
 ('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED',
 'TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST','QUARANTINE_RELEASED',
 'WARRANTY_REPAIR_RECEIVED','WARRANTY_REPAIR_HANDED_BACK'));
CREATE UNIQUE INDEX serial_warranty_service_event_once ON public.electronics_serial_events(shop_id,warranty_service_event_id) WHERE warranty_service_event_id IS NOT NULL;
GRANT SELECT ON public.warranty_claims,public.warranty_claim_events,public.electronics_serial_warranties TO ozzyl_g16_bill_poster;
GRANT UPDATE(status,updated_at) ON public.warranty_claims TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.warranty_claim_events TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_warranty_repair_status_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF OLD.serial_unit_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=OLD.shop_id AND mode='ACTIVE')
  AND (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app')
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_PROTECTED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
CREATE TRIGGER g16_warranty_repair_status_guard BEFORE UPDATE ON public.warranty_claims FOR EACH ROW EXECUTE FUNCTION public.g16_warranty_repair_status_guard();
CREATE FUNCTION public.g16_warranty_repair_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.physical_action IS NOT NULL AND (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app')
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_PHYSICAL_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
CREATE TRIGGER g16_warranty_repair_event_guard BEFORE INSERT ON public.warranty_claim_events FOR EACH ROW EXECUTE FUNCTION public.g16_warranty_repair_event_guard();
CREATE FUNCTION public.g16_warranty_serial_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.warranty_service_event_id IS NOT NULL AND (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
  OR NOT EXISTS(SELECT 1 FROM public.warranty_claim_events e JOIN public.warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
  WHERE e.shop_id=NEW.shop_id AND e.id=NEW.warranty_service_event_id AND e.serial_unit_id=NEW.unit_id
  AND c.serial_unit_id=NEW.unit_id AND c.serial_invoice_line_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
  AND e.physical_action=CASE NEW.event_type WHEN 'WARRANTY_REPAIR_RECEIVED' THEN 'RECEIVE' ELSE 'HAND_BACK' END
  AND e.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_WARRANTY_SERIAL_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
CREATE TRIGGER g16_warranty_serial_event_guard BEFORE INSERT ON public.electronics_serial_events FOR EACH ROW EXECUTE FUNCTION public.g16_warranty_serial_event_guard();
CREATE FUNCTION public.g16_serial_open_claim_return_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK')
 AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=OLD.shop_id AND mode='ACTIVE')
 AND EXISTS(SELECT 1 FROM public.warranty_claims c WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
 AND c.serial_invoice_line_id=OLD.invoice_line_id AND c.status IN('OPEN','IN_REPAIR','REPLACEMENT_APPROVED'))
 THEN RAISE EXCEPTION 'G16_SERIAL_OPEN_WARRANTY_CLAIM' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $g$;
CREATE TRIGGER g16_serial_open_claim_return_guard BEFORE UPDATE ON public.electronics_serial_units FOR EACH ROW EXECUTE FUNCTION public.g16_serial_open_claim_return_guard();
REVOKE ALL ON FUNCTION public.g16_warranty_repair_status_guard(),public.g16_warranty_repair_event_guard(),public.g16_warranty_serial_event_guard(),public.g16_serial_open_claim_return_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

CREATE FUNCTION public.g16_apply_warranty_repair(p_shop uuid,p_claim uuid,p_actor uuid,p_session text,p_next text,p_note text,p_serial text,p_location uuid,p_confirm boolean)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE c record; u record; i uuid; loc record; rec record; eid uuid; action text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR p_next NOT IN('IN_REPAIR','RESOLVED','REJECTED','REPLACEMENT_APPROVED')
  OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 3 AND 800
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT l.invoice_id INTO i FROM public.warranty_claims wc JOIN public.invoice_lines l ON l.shop_id=wc.shop_id AND l.id=wc.serial_invoice_line_id
 WHERE wc.shop_id=p_shop AND wc.id=p_claim AND wc.serial_unit_id IS NOT NULL;
 PERFORM 1 FROM public.invoices WHERE shop_id=p_shop AND id=i AND status='POSTED' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT su.id,su.state,su.serial_key,su.invoice_line_id,su.handover_line_id INTO u FROM public.electronics_serial_units su
 JOIN public.warranty_claims wc ON wc.shop_id=su.shop_id AND wc.serial_unit_id=su.id
 WHERE wc.shop_id=p_shop AND wc.id=p_claim FOR UPDATE OF su;
 SELECT * INTO c FROM public.warranty_claims WHERE shop_id=p_shop AND id=p_claim FOR UPDATE;
 IF NOT FOUND OR u.id IS NULL OR u.state<>'DELIVERED' OR u.invoice_line_id IS DISTINCT FROM c.serial_invoice_line_id
 OR upper(btrim(c.serial_number)) IS DISTINCT FROM u.serial_key OR c.serial_unit_id IS DISTINCT FROM u.id
 OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_warranties w WHERE w.shop_id=p_shop AND w.unit_id=u.id
 AND w.invoice_line_id=u.invoice_line_id AND w.started_at IS NOT NULL AND w.started_at<=c.created_at AND
  (w.brand_expires_at>c.created_at OR w.shop_expires_at>c.created_at))
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_ORIGINAL_ENTITLEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO rec FROM public.warranty_claim_events WHERE shop_id=p_shop AND claim_id=p_claim AND physical_action='RECEIVE';
 IF c.status='OPEN' AND p_next='IN_REPAIR' THEN action:='RECEIVE';
 ELSIF c.status='IN_REPAIR' AND p_next IN('RESOLVED','REJECTED') THEN action:='HAND_BACK';
 ELSIF c.status='OPEN' AND p_next IN('REJECTED','REPLACEMENT_APPROVED') THEN action:=NULL;
 ELSIF c.status='IN_REPAIR' AND p_next='REPLACEMENT_APPROVED' THEN
  IF rec.id IS NULL THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
  action:=NULL;
 ELSIF c.status='REPLACEMENT_APPROVED' AND p_next='REJECTED' THEN
  action:=CASE WHEN rec.id IS NOT NULL THEN 'HAND_BACK' ELSE NULL END;
 ELSE RAISE EXCEPTION 'G16_WARRANTY_REPLACEMENT_OR_TRANSITION_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
 IF action IS NOT NULL THEN
  IF p_confirm IS DISTINCT FROM true OR upper(btrim(coalesce(p_serial,''))) IS DISTINCT FROM u.serial_key
   OR p_location IS NULL OR length(btrim(p_note))<12
  THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_PHYSICAL_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT * INTO loc FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND active AND kind IN('WAREHOUSE','QUARANTINE') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
  IF action='RECEIVE' AND rec.id IS NOT NULL OR action='HAND_BACK' AND (rec.id IS NULL OR rec.service_location_id IS DISTINCT FROM p_location)
  THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_RECEIPT_MISMATCH' USING ERRCODE='23514'; END IF;
 ELSIF p_confirm IS TRUE OR p_serial IS NOT NULL OR p_location IS NOT NULL THEN
  RAISE EXCEPTION 'G16_WARRANTY_REPAIR_UNEXPECTED_PHYSICAL_EVIDENCE' USING ERRCODE='23514';
 END IF;
 UPDATE public.warranty_claims SET status=p_next,updated_at=clock_timestamp() WHERE shop_id=p_shop AND id=p_claim AND status=c.status;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_REPAIR_STATUS_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.warranty_claim_events(shop_id,claim_id,status,note,actor_user_id,physical_action,service_location_id,serial_unit_id)
 VALUES(p_shop,p_claim,p_next,btrim(p_note),p_actor,action,p_location,CASE WHEN action IS NOT NULL THEN u.id END) RETURNING id INTO eid;
 IF action IS NOT NULL THEN
  INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,warranty_service_event_id)
  VALUES(p_shop,u.id,CASE action WHEN 'RECEIVE' THEN 'WARRANTY_REPAIR_RECEIVED' ELSE 'WARRANTY_REPAIR_HANDED_BACK' END,
   u.invoice_line_id,u.handover_line_id,p_actor,left(btrim(p_note),400),eid);
 END IF;
 RETURN eid;
END $fn$;
ALTER FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean) TO ozzyl_app;
