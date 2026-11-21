-- Bind recoverable request identity to immutable ORIGINAL warranty event, not mutable app idempotency cache alone.
ALTER TABLE public.warranty_claim_events ADD COLUMN command_key text,
 ADD CONSTRAINT warranty_service_command_key_format CHECK(command_key IS NULL OR command_key ~ '^[A-Za-z0-9_-]{16,100}$');
CREATE UNIQUE INDEX warranty_service_command_once ON public.warranty_claim_events(shop_id,claim_id,command_key) WHERE command_key IS NOT NULL;
CREATE FUNCTION public.g16_apply_warranty_repair(p_shop uuid,p_claim uuid,p_actor uuid,p_session text,p_next text,p_note text,p_serial text,p_location uuid,p_confirm boolean,p_key text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE c record; u record; i uuid; loc record; rec record; eid uuid; action text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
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
 INSERT INTO public.warranty_claim_events(shop_id,claim_id,status,note,actor_user_id,physical_action,service_location_id,serial_unit_id,command_key)
 VALUES(p_shop,p_claim,p_next,btrim(p_note),p_actor,action,p_location,CASE WHEN action IS NOT NULL THEN u.id END,p_key) RETURNING id INTO eid;
 IF action IS NOT NULL THEN
  INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,warranty_service_event_id)
  VALUES(p_shop,u.id,CASE action WHEN 'RECEIVE' THEN 'WARRANTY_REPAIR_RECEIVED' ELSE 'WARRANTY_REPAIR_HANDED_BACK' END,
   u.invoice_line_id,u.handover_line_id,p_actor,left(btrim(p_note),400),eid);
 END IF;
 RETURN eid;
END $fn$;
ALTER FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text) TO ozzyl_app;
REVOKE EXECUTE ON FUNCTION public.g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean) FROM ozzyl_app;
-- Plain claim events must never assert a protected command key.
CREATE FUNCTION public.g16_warranty_command_key_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.command_key IS NOT NULL AND (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
 OR NOT EXISTS(SELECT 1 FROM public.warranty_claims c JOIN public.g16_shop_authority a ON a.shop_id=c.shop_id AND a.mode='ACTIVE'
 WHERE c.shop_id=NEW.shop_id AND c.id=NEW.claim_id AND c.serial_unit_id IS NOT NULL AND c.status=NEW.status
 AND c.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_WARRANTY_COMMAND_KEY_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_warranty_command_key_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_warranty_command_key_guard BEFORE INSERT ON public.warranty_claim_events FOR EACH ROW EXECUTE FUNCTION public.g16_warranty_command_key_guard();
