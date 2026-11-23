-- Agent 4 P0: original ACTIVE pharmacy partial unhanded releases.
-- No new refund writer or physical stock mutation. QA_ONLY / NOT_ADMITTED.
-- Requires agent4_pharmacy_g16_claims and handover proposal.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy_g16_attribute_original_claim()'::regprocedure) INTO f;
 needle:='v_line record; v_batch record; v_remaining bigint; v_take bigint; v_line_id uuid;';
 replacement:='v_line record; v_batch record; v_remaining bigint; v_take bigint; v_line_id uuid; v_partial boolean:=false;';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN
  RAISE EXCEPTION 'AGENT4_CLAIM_DECLARATION_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$ ELSE
   v_line_id:=NEW.source_id;
 END IF;$old$;
 replacement:=$new$ ELSIF NEW.source_kind='RELEASE' THEN
   SELECT a.invoice_line_id INTO v_line_id
    FROM public.invoice_order_partial_return_lines a
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id
   WHERE a.shop_id=NEW.shop_id AND r.actor_user_id=NEW.actor_user_id
     AND a.released_pieces=-NEW.delta_reserved_base
     AND md5(a.partial_return_id::text||':'||a.invoice_line_id::text)::uuid=NEW.source_id
     AND r.xmin::text=pg_current_xact_id()::text
     AND a.xmin::text=pg_current_xact_id()::text;
   v_partial:=FOUND;
   IF NOT v_partial THEN v_line_id:=NEW.source_id; END IF;
 ELSE
   v_line_id:=NEW.source_id;
 END IF;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CLAIM_PARTIAL_SOURCE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$OR v_line.reserved_pieces<>0
     OR EXISTS(SELECT 1 FROM public.line_location_reservations c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id)$old$;
 replacement:=$new$OR (NOT v_partial AND (v_line.reserved_pieces<>0
     OR EXISTS(SELECT 1 FROM public.line_location_reservations c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id)))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CLAIM_PARTIAL_RELEASE_RULE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$IF v_batch.used_base<1 OR v_batch.used_base>v_remaining
     THEN RAISE EXCEPTION 'PHARMACY_G16_RELEASE_OVERFLOW' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence
      (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
     VALUES(NEW.shop_id,NEW.id,v_line_id,NEW.product_id,v_batch.id,NEW.location_id,-v_batch.used_base);
     v_remaining:=v_remaining-v_batch.used_base;$old$;
 replacement:=$new$IF v_batch.used_base<1
     THEN RAISE EXCEPTION 'PHARMACY_G16_RELEASE_OVERFLOW' USING ERRCODE='23514'; END IF;
     v_take:=LEAST(v_remaining,v_batch.used_base);
     IF v_take=0 THEN EXIT; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence
      (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
     VALUES(NEW.shop_id,NEW.id,v_line_id,NEW.product_id,v_batch.id,NEW.location_id,-v_take);
     v_remaining:=v_remaining-v_take;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CLAIM_PARTIAL_AMOUNT_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- Reconcile only the existing original partial-return owner. Physical customer
-- receipt remains closed pending exact batch-sale and quarantine proof.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) INTO f;
 needle:=$old$OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
    OR EXISTS(SELECT 1 FROM public.product_pack_allocations$old$;
 replacement:=$new$OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
      AND (received>0 OR to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL))
    OR EXISTS(SELECT 1 FROM public.product_pack_allocations$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_RETURN_CUSTODY_OWNER_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
