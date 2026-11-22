-- Agent B proposal: immutable opening command key; existing claim/event authority only.
-- Apply after serial_p0_g16_warranty_receipt_key_UNNUMBERED.sql; no admission.
CREATE UNIQUE INDEX warranty_open_command_once ON public.warranty_claim_events(shop_id,command_key) WHERE status='OPEN' AND command_key IS NOT NULL;
CREATE FUNCTION public.g16_open_exact_warranty_claim(p_shop uuid,p_unit uuid,p_actor uuid,p_session text,p_complaint text,p_coverage uuid,p_key text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; original record; coverage record; v_invoice uuid; v_line uuid; cid uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
 OR length(btrim(coalesce(p_complaint,''))) NOT BETWEEN 5 AND 800
 THEN RAISE EXCEPTION 'G16_WARRANTY_OPEN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_OPEN_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT l.invoice_id,l.id INTO v_invoice,v_line FROM public.electronics_serial_units s
 JOIN public.invoice_lines l ON l.shop_id=s.shop_id AND l.id=s.invoice_line_id
 WHERE s.shop_id=p_shop AND s.id=p_unit AND s.state='DELIVERED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_SERIAL_NOT_DELIVERED' USING ERRCODE='23514'; END IF;
 SELECT id,status INTO original FROM public.invoices WHERE shop_id=p_shop AND id=v_invoice FOR UPDATE;
 IF NOT FOUND OR original.status<>'POSTED' THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT id,product_id,state,serial_number,serial_key,invoice_line_id,handover_line_id INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR u.state<>'DELIVERED' OR u.invoice_line_id IS DISTINCT FROM v_line
 OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_warranties w WHERE w.shop_id=p_shop AND w.unit_id=u.id AND w.invoice_line_id=v_line
 AND w.started_at<=clock_timestamp() AND (w.brand_expires_at>clock_timestamp() OR w.shop_expires_at>clock_timestamp()))
 OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=p_shop AND e.unit_id=u.id AND e.invoice_line_id=v_line AND e.event_type='DELIVERED'
 AND e.handover_line_id IS NOT DISTINCT FROM u.handover_line_id)
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_ENTITLEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_coverage IS NOT NULL THEN
  SELECT invoice_id,invoice_line_id,product_id,started_at,expires_at INTO coverage FROM public.warranty_coverages WHERE shop_id=p_shop AND id=p_coverage;
  IF NOT FOUND OR coverage.invoice_id<>v_invoice OR coverage.invoice_line_id<>v_line OR coverage.product_id<>u.product_id
  OR coverage.started_at IS NULL OR coverage.started_at>clock_timestamp() OR coverage.expires_at<=clock_timestamp()
  OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=v_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND invoice_line_id=v_line)
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND invoice_line_id=v_line)
  THEN RAISE EXCEPTION 'G16_WARRANTY_COVERAGE_MISMATCH_OR_RETURNED' USING ERRCODE='23514'; END IF;
 END IF;
 INSERT INTO public.warranty_claims(shop_id,coverage_id,serial_unit_id,serial_invoice_line_id,serial_number,complaint,created_by)
 VALUES(p_shop,p_coverage,u.id,v_line,u.serial_number,btrim(p_complaint),p_actor) RETURNING id INTO cid;
 INSERT INTO public.warranty_claim_events(shop_id,claim_id,status,note,actor_user_id,command_key)
 VALUES(p_shop,cid,'OPEN',btrim(p_complaint),p_actor,p_key);
 RETURN cid;
END $f$;
ALTER FUNCTION public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text) TO ozzyl_app;
REVOKE EXECUTE ON FUNCTION public.g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid) FROM ozzyl_app;
