-- Agent 4 P0 physical original customer return. QA_ONLY / NOT_ADMITTED.
-- Strictly extends original G16 partial-return, pharmacy094 batch return, original
-- g16_pharmacy_lot_location view and location guards. No parallel stock or refund.
-- Requires Agent4 claims, handover and partial-release proposals after A00 110.
-- The existing stock_movements has original sale movement FK but no per-batch
-- event ID in A00. Add nullable exact source FK on SAME original stock ledger.
ALTER TABLE public.stock_movements ADD COLUMN pharmacy_original_batch_sale_event_id uuid;
ALTER TABLE public.stock_movements ADD CONSTRAINT pharmacy_return_original_batch_sale_fk
 FOREIGN KEY (shop_id,pharmacy_original_batch_sale_event_id)
 REFERENCES public.pharmacy_batch_events(shop_id,id) DEFERRABLE INITIALLY DEFERRED;

DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) INTO f;
 needle:=$old$OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR x->>'originalSaleMovementId' IS NOT NULL$old$;
 replacement:=$new$OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR ((x->>'originalSaleMovementId' IS NOT NULL OR x->>'originalBatchSaleEventId' IS NOT NULL)
       AND NOT (received>0 AND x->'restockable'='true'::jsonb
         AND x->>'originalSaleMovementId' IS NOT NULL AND x->>'originalBatchSaleEventId' IS NOT NULL
         AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
           WHERE pc.shop_id=p_shop AND pc.product_id=l.product_id)))
   OR (received>0 AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
        WHERE pc.shop_id=p_shop AND pc.product_id=l.product_id)
       AND (x->>'originalSaleMovementId' IS NULL OR x->>'originalBatchSaleEventId' IS NULL
            OR x->'restockable' IS DISTINCT FROM 'true'::jsonb))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_PARTIAL_RECEIPT_SOURCE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$AND (received>0 OR to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL)$old$;
 replacement:=$new$AND to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NULL$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_PARTIAL_PHARMACY_GUARD_DRIFT'; END IF;
 f:=replace(f,needle,replacement);

 needle:=$old$release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;$old$;
 replacement:=$new$release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;
 v_original_batch uuid; v_saleable bigint;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_RETURN_VARIABLES_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$IF restore>0 THEN
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id) RETURNING id INTO move_id;$old$;
 replacement:=$new$IF restore>0 THEN
   IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id) THEN
     SELECT b.id,b.saleable_pieces INTO v_original_batch,v_saleable
       FROM public.pharmacy_batch_events e
       JOIN public.pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
       JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
       WHERE e.shop_id=p_shop AND e.id=(x->>'originalBatchSaleEventId')::uuid AND e.kind='SALE'
         AND m.id=(x->>'originalSaleMovementId')::uuid AND m.invoice_line_id=l.id
         AND m.kind='SALE' AND m.handover_line_id IS NOT NULL AND m.location_id=l.source_location_id
         AND e.pieces-COALESCE((SELECT sum(ret.pieces) FROM public.pharmacy_batch_events ret
           WHERE ret.shop_id=e.shop_id AND ret.original_sale_event_id=e.id AND ret.kind='QUARANTINE_RETURN'),0)>=restore
       FOR UPDATE OF b;
     IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
     -- Conservative original batch hold before inserting the physical return.
     -- In-flight claims on the affected original lot fail closed (never released).
     IF v_saleable>0 THEN
       PERFORM public.pharmacy_g16_hold_lot(p_shop,v_original_batch,l.source_location_id,'QUARANTINE',
         'Original inspected customer return; conservative batch hold',
         'Original partial return '||p_return::text,p_actor,p_session);
     END IF;
   END IF;
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id,pharmacy_original_sale_movement_id,pharmacy_original_batch_sale_event_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id,
      CASE WHEN EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id)
        THEN (x->>'originalSaleMovementId')::uuid END,
      CASE WHEN EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id)
        THEN (x->>'originalBatchSaleEventId')::uuid END) RETURNING id INTO move_id;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_PARTIAL_RETURN_POSTER_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- Existing restricted lot verifier checks posted COGS evidence read-only;
-- it receives no financial INSERT/UPDATE/DELETE privilege.
GRANT SELECT ON public.cogs_stock_events TO ozzyl_g16_pharmacy_verifier;


-- Existing authorized whole-lot hold may coexist with OTHER original batch
-- reservations. It must still deny a hold on a batch with live exact claims;
-- never silently invalidate a customer's reserved batch.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text)'::regprocedure) INTO f;
 needle:='OR NOT p.track_stock OR p.unit_code<>''PCS'' OR p.reserved_pieces<>0';
 replacement:=$new$OR NOT p.track_stock OR p.unit_code<>'PCS'
 OR (p_kind NOT IN('RECALL','EXPIRE_HOLD') AND EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c
   WHERE c.shop_id=p_shop AND c.product_id=prod AND c.batch_id=p_batch AND c.reserved_base>0))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_HOLD_OTHER_BATCH_CLAIMS_SOURCE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:='IF NOT FOUND OR s.reserved_base<>0 OR s.physical_base<b.saleable_pieces+b.quarantined_pieces';
 replacement:='IF NOT FOUND OR s.physical_base<b.saleable_pieces+b.quarantined_pieces';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_HOLD_OTHER_LOCATION_CLAIMS_SOURCE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 EXECUTE f;
END $patch$;

-- Exact original customer return trigger: only a same-transaction original
-- partial-return line can restore received physical base into QUARANTINE.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy094_original_lot_return()'::regprocedure) INTO f;
 needle:=$old$IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    THEN RAISE EXCEPTION 'PHARMACY_LOCATION_RETURN_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;$old$;
 replacement:=$new$IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
    IF session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
      OR NEW.kind<>'RETURN' OR NEW.location_id IS NULL OR NEW.delta_pieces<=0
      OR NEW.pharmacy_original_sale_movement_id IS NULL OR NEW.pharmacy_original_batch_sale_event_id IS NULL
      OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines line
        JOIN public.invoice_order_partial_returns r ON r.shop_id=line.shop_id AND r.id=line.partial_return_id
        JOIN public.pharmacy_batch_events orig_ev ON orig_ev.shop_id=r.shop_id AND orig_ev.id=NEW.pharmacy_original_batch_sale_event_id AND orig_ev.kind='SALE'
        JOIN public.stock_movements m ON m.shop_id=orig_ev.shop_id AND m.id=orig_ev.stock_movement_id
        JOIN public.pharmacy_original_grn_cost_evidence grn ON grn.shop_id=orig_ev.shop_id AND grn.batch_id=orig_ev.batch_id
        WHERE line.shop_id=NEW.shop_id AND line.partial_return_id=NEW.order_partial_return_id
          AND line.invoice_line_id=NEW.invoice_line_id AND line.restocked_pieces=NEW.delta_pieces
          AND line.inspected AND line.restockable AND line.xmin::text=pg_current_xact_id()::text
          AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text
          AND orig_ev.product_id=NEW.product_id AND m.id=NEW.pharmacy_original_sale_movement_id
          AND m.invoice_line_id=NEW.invoice_line_id AND m.kind='SALE' AND m.handover_line_id IS NOT NULL
          AND m.location_id=NEW.location_id AND m.product_id=NEW.product_id
          AND orig_ev.pieces-COALESCE((SELECT sum(ret.pieces) FROM public.pharmacy_batch_events ret
            WHERE ret.shop_id=orig_ev.shop_id AND ret.original_sale_event_id=orig_ev.id AND ret.kind='QUARANTINE_RETURN'),0)>=NEW.delta_pieces)
    THEN RAISE EXCEPTION 'PHARMACY_G16_RETURN_ORIGINAL_SALE_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.memberships m
      JOIN public.pharmacy_operator_approvals a ON a.shop_id=m.shop_id AND a.user_id=m.user_id
      JOIN public.pharmacy_operator_verification_requests v ON v.shop_id=a.shop_id AND v.operator_user_id=a.user_id
      WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
        AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL AND a.active
        AND v.status='VERIFIED' AND v.verified_at IS NOT NULL
        AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
        AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later
          WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
            AND (later.requested_at,later.id)>(v.requested_at,v.id))
       FOR SHARE OF m,a,v)
    THEN RAISE EXCEPTION 'PHARMACY_G16_RETURN_OPERATOR_NOT_VERIFIED' USING ERRCODE='42501'; END IF;
   END IF;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY094_ACTIVE_RETURN_GUARD_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$AND e.kind='SALE' AND e.product_id=NEW.product_id
     ORDER BY b.expires_on,e.id FOR UPDATE OF e,b$old$;
 replacement:=$new$AND e.kind='SALE' AND e.product_id=NEW.product_id
       AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
         OR e.id=NEW.pharmacy_original_batch_sale_event_id)
     ORDER BY b.expires_on,e.id FOR UPDATE OF e,b$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY094_EXACT_ORIGINAL_BATCH_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- Proof marker for the original partial-return owner to fail closed unless this
-- exact guarded source/lot return bridge has been admitted together.
CREATE FUNCTION public.pharmacy_g16_verify_customer_return() RETURNS boolean
LANGUAGE sql SECURITY INVOKER AS $verify$ SELECT true $verify$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_customer_return() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_verify_customer_return() TO ozzyl_g16_bill_poster;

-- Existing original location event: allow positive RETURN only when the actual
-- same-tx original stock movement and held batch receipt exist.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_location_guard()'::regprocedure) INTO f;
 needle:=$old$ IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;$old$;
 -- The existing AGENT4 claim admission already allows RESERVE/RELEASE/HANDOVER.
 -- Insert the new physical receipt lane before that exact remaining denial.
 replacement:=$new$
 IF session_user='ozzyl_app' AND NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND NEW.delta_reserved_base=0
  AND NEW.shop_id IS NOT DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  AND EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.pharmacy_batch_events b
     ON b.shop_id=m.shop_id AND b.stock_movement_id=m.id
    WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.kind='RETURN'
      AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
      AND m.actor_user_id=NEW.actor_user_id AND m.xmin::text=pg_current_xact_id()::text
      AND m.delta_pieces=NEW.delta_physical_base
      AND m.pharmacy_original_sale_movement_id IS NOT NULL
      AND b.kind='QUARANTINE_RETURN' AND b.pieces=m.delta_pieces
      AND b.original_sale_event_id=m.pharmacy_original_batch_sale_event_id
      AND b.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CUSTOMER_RETURN_LOCATION_GUARD_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_location_complete()'::regprocedure) INTO f;
 needle:=$old$IF NEW.source_kind='RETURN' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a$old$;
 replacement:=$new$IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 AND NOT EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CUSTOMER_RETURN_SUPPLIER_COMPLETION_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$ PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);$old$;
 replacement:=$new$
 IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND NOT EXISTS(
  SELECT 1 FROM public.stock_movements m JOIN public.pharmacy_batch_events b
   ON b.shop_id=m.shop_id AND b.stock_movement_id=m.id
  JOIN public.cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
   WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.kind='RETURN'
     AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
     AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
     AND b.kind='QUARANTINE_RETURN' AND b.pieces=NEW.delta_physical_base
     AND b.original_sale_event_id=m.pharmacy_original_batch_sale_event_id
     AND c.physical_base=NEW.delta_physical_base AND c.on_hand_after=m.after_pieces)
 THEN RAISE EXCEPTION 'PHARMACY_G16_RETURN_BATCH_COGS_PROOF_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_CUSTOMER_RETURN_COMPLETION_PROOF_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- Update SAME canonical lot-location history view to recognize verified
-- QUARANTINE_RETURN batch event and inbound original location movement.
DO $patch$
DECLARE v text; needle text; replacement text; i integer; j integer;
BEGIN
 SELECT pg_get_viewdef('public.g16_pharmacy_lot_location'::regclass,true) INTO v;
 i:=strpos(v,$a$WHEN a.kind = 'SALE'::text THEN$a$);
 j:=CASE WHEN i>0 THEN strpos(substring(v from i),$a$ELSE false$a$) ELSE 0 END;
 IF j=0 THEN RAISE EXCEPTION 'AGENT4_RETURN_LOT_HISTORY_CASE_DRIFT'; END IF;
 v:=substring(v from 1 for i+j-2)||$new$
                    WHEN a.kind = 'QUARANTINE_RETURN'::text THEN
                      m.kind='RETURN' AND m.location_id IS NOT NULL AND m.product_id=b.product_id
                      AND m.pharmacy_original_batch_sale_event_id=a.original_sale_event_id
                      AND a.pieces=m.delta_pieces AND m.delta_pieces>0
                      AND EXISTS(SELECT 1 FROM public.pharmacy_batch_events sold
                        JOIN public.stock_movements sm ON sm.shop_id=sold.shop_id AND sm.id=sold.stock_movement_id
                        JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN'
                          AND e.source_id=m.id AND e.location_id=m.location_id
                        WHERE sold.shop_id=a.shop_id AND sold.id=a.original_sale_event_id
                          AND sold.batch_id=a.batch_id AND sold.kind='SALE'
                          AND sm.id=m.pharmacy_original_sale_movement_id AND sm.kind='SALE'
                          AND sm.invoice_line_id=m.invoice_line_id AND sm.handover_line_id IS NOT NULL
                          AND sm.location_id=m.location_id
                          AND e.product_id=m.product_id AND e.actor_user_id=m.actor_user_id
                          AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
                    $new$||substring(v from i+j-1);
 needle:=$a$SELECT m.location_id,
                            NULL::uuid AS uuid,
                            NULL::text AS text,
                            - sr.returned_pieces$a$;
 replacement:=$new$SELECT m.location_id,
                            NULL::uuid AS uuid,
                            NULL::text AS text,
                            e.pieces
                           FROM pharmacy_batch_events e
                             JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
                          WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='QUARANTINE_RETURN'
                        UNION ALL
                         SELECT m.location_id,
                            NULL::uuid AS uuid,
                            NULL::text AS text,
                            - sr.returned_pieces$new$;
 IF (length(v)-length(replace(v,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_RETURN_LOCATION_PROJECTION_DRIFT'; END IF;
 v:=replace(v,needle,replacement);
 EXECUTE 'CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS '||v;
END $patch$;
