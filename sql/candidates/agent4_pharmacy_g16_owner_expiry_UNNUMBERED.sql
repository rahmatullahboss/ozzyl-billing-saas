-- Agent 4: original owner-authorized medicine reservation expiry (QA only).
-- The existing G16 expiring-order scanner, original authenticated delegation,
-- restricted worker and original RELEASE writer stay authoritative.
-- Requires the four previous Agent4 candidates and A00 110. NOT_ADMITTED.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_expiry_ordinary_line(uuid,uuid)'::regprocedure) INTO f;
 needle:='AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)';
 replacement:=$new$AND (
   NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
   OR (
     l.reserved_pieces=COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=l.shop_id AND c.product_id=l.product_id AND c.invoice_line_id=l.id
         AND c.location_id=l.source_location_id),0)
     AND NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=l.shop_id AND c.invoice_line_id=l.id
       AND (c.reserved_base<=0 OR c.product_id<>l.product_id OR c.location_id<>l.source_location_id))
     AND EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence c JOIN public.location_stock_events e
       ON e.shop_id=c.shop_id AND e.id=c.location_event_id AND e.product_id=c.product_id AND e.location_id=c.location_id
       WHERE c.shop_id=l.shop_id AND c.invoice_line_id=l.id AND c.delta_reserved_base>0
         AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_physical_base=0)
   )
 )$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_EXPIRY_ORIGINAL_LINE_OWNER_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;


-- A SKU may offer Strip/Box selling units even when THIS original reservation
-- is an exact 1-base-unit PCS invoice. Admit only pharmacy PCS with the proven
-- batch claim; retain the ordinary-product multi-unit expiry denial.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_expiry_ordinary_line(uuid,uuid)'::regprocedure) INTO f;
 needle:='AND NOT EXISTS(SELECT 1 FROM public.product_selling_units e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id AND e.base_units_per_unit<>1)';
 replacement:=$new$AND (NOT EXISTS(SELECT 1 FROM public.product_selling_units e
   WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id AND e.base_units_per_unit<>1)
   OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
     WHERE c.shop_id=l.shop_id AND c.product_id=l.product_id))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_EXPIRY_MEDICINE_CATALOG_UNITS_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy_g16_attribute_original_claim()'::regprocedure) INTO f;
 needle:='v_line record; v_batch record; v_remaining bigint; v_take bigint; v_line_id uuid; v_partial boolean:=false;';
 replacement:='v_line record; v_batch record; v_remaining bigint; v_take bigint; v_line_id uuid; v_partial boolean:=false; v_worker boolean:=pg_has_role(session_user,''ozzyl_g16_expiry_executor'',''USAGE'');';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_EXPIRY_CLAIM_DECLARATION_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$IF session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_SCOPE_DENIED' USING ERRCODE='42501'; END IF;$old$;
 replacement:=$new$IF (session_user<>'ozzyl_app' AND NOT (v_worker AND NEW.source_kind='RELEASE'))
    OR NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 IF v_worker AND session_user<>'ozzyl_app' THEN
   PERFORM public.g16_assert_expiry_worker_scope(NEW.shop_id);
   IF NOT EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
     WHERE l.shop_id=NEW.shop_id AND l.id=NEW.source_id AND l.product_id=NEW.product_id
       AND i.reservation_auto_release_by=NEW.actor_user_id AND i.paid_minor=0 AND i.status='POSTED'
       AND i.reservation_expires_on<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
       AND NOT EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id)
       AND NOT EXISTS(SELECT 1 FROM public.invoice_handovers h WHERE h.shop_id=i.shop_id AND h.invoice_id=i.id))
   THEN RAISE EXCEPTION 'PHARMACY_G16_EXPIRY_OWNER_DELEGATION_REQUIRED' USING ERRCODE='42501'; END IF;
 END IF;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_EXPIRY_CLAIM_SCOPE_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_location_guard()'::regprocedure) INTO f;
 needle:=$old$IF session_user='ozzyl_app' AND NEW.shop_id IS NOT DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
  AND NEW.source_kind IN('RESERVE','HANDOVER','RELEASE')$old$;
 replacement:=$new$IF (session_user='ozzyl_app' OR (NEW.source_kind='RELEASE'
    AND pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE')))
  AND NEW.shop_id IS NOT DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
  AND NEW.source_kind IN('RESERVE','HANDOVER','RELEASE')$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_EXPIRY_LOCATION_GUARD_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
