-- A00 review-only proposed forward successor after original #246 / total 232.
-- Based on exact original Agent4 physical Pharmacy batch-return source patch.
-- The later #236 manual refund selector accidentally replaced original G16
-- partial return routine, removing the signed Pharmacy customer-return path.
-- Reinstall ONLY the original Pharmacy-facing fragments into that last writer;
-- retain funded G10 cash, multi-source, serial mixed, cost and restricted roles.
-- NOT_ADMITTED: never append/number/apply to Production before independent A2.
DO $preflight$
DECLARE p record; f text;
BEGIN
 SELECT pr.prosecdef,pr.proowner::regrole::text AS owner,
   pg_get_functiondef(pr.oid) AS definition,
   pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pr.prosrc,'UTF8')),'hex') AS prosrc_sha256
 INTO p
 FROM pg_catalog.pg_proc pr WHERE pr.oid=to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)');
 IF p IS NULL OR p.prosecdef IS DISTINCT FROM true OR p.owner IS DISTINCT FROM 'ozzyl_g16_bill_poster'
    OR p.prosrc_sha256 IS DISTINCT FROM '2ca4ff9c92bc1cf62876b624e9c75f9c8c494061b8c0f9f5e8255356a116bfdf'
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_WRITER_IDENTITY_DRIFT'; END IF;
 f:=p.definition;
 IF position('ORDER BY CASE WHEN method' in f)=0
    OR position('SERIAL_PARTIAL_MIXED_PARTITION_INVALID' in f)=0
    OR position('G16_PARTIAL_RETURN_REFUND_INVALID' in f)=0
    OR position('G16_PARTIAL_RETURN_RECEIPT_INVALID' in f)=0
    OR to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NULL
    OR NOT EXISTS(SELECT 1 FROM pg_attribute
        WHERE attrelid='public.stock_movements'::regclass
          AND attname='pharmacy_original_batch_sale_event_id' AND NOT attisdropped)
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_236_AND_PHARMACY_DEPENDENCY_DRIFT'; END IF;
 IF pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER')
 THEN RAISE EXCEPTION 'A00_PG247_APP_PRIVILEGE_ESCALATION' USING ERRCODE='42501'; END IF;
END $preflight$;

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
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_PARTIAL_RECEIPT_SOURCE_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)$old$;
 replacement:=$new$OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
      AND ((received>0 AND to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NULL)
         OR (received=0 AND to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL)))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_PARTIAL_PHARMACY_GUARD_DRIFT'; END IF;
 f:=replace(f,needle,replacement);

 needle:=$old$release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;$old$;
 replacement:=$new$release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;
 v_original_batch uuid; v_saleable bigint;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_RETURN_VARIABLES_DRIFT'; END IF;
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
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_PARTIAL_RETURN_POSTER_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
DO $postflight$
DECLARE f text; p record;
BEGIN
 SELECT pg_get_functiondef(oid) INTO f FROM pg_proc
   WHERE oid='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure;
 SELECT prosecdef,proowner::regrole::text AS owner INTO p FROM pg_proc
   WHERE oid='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure;
 IF f NOT LIKE '%PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED%'
   OR f NOT LIKE '%SERIAL_PARTIAL_MIXED_PARTITION_INVALID%'
   OR f NOT LIKE '%ORDER BY CASE WHEN method%'
   OR f NOT LIKE '%v_damaged_ids%'
   OR p.prosecdef IS DISTINCT FROM true
   OR p.owner IS DISTINCT FROM 'ozzyl_g16_bill_poster'
 THEN RAISE EXCEPTION 'A00_PG247_ORIGINAL_REFUND_OR_PHARMACY_POSTFLIGHT_INVALID'; END IF;
END $postflight$;
