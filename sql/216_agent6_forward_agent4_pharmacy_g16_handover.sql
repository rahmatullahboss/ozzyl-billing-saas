-- Agent 4 P0 continuation, QA-only and NOT_ADMITTED.
-- Patch original G16 order, the SAME pharmacy092 batch writer and SAME
-- g16_pharmacy_lot_location history view; no competing physical stock engine.
-- Requires agent4_pharmacy_g16_claims_UNNUMBERED.sql and complete A00 110.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)'::regprocedure) INTO f;
 needle:=$old$IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=p_shop AND c.product_id=v_product.id)
  THEN RAISE EXCEPTION 'G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;$old$;
 replacement:=$new$IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=p_shop AND c.product_id=v_product.id)
    AND (to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL
      OR EXISTS(SELECT 1 FROM public.product_pack_allocations a
         WHERE a.shop_id=p_shop AND a.product_id=v_product.id AND a.enabled)
      OR EXISTS(SELECT 1 FROM public.electronics_serial_units u
         WHERE u.shop_id=p_shop AND u.product_id=v_product.id))
  THEN RAISE EXCEPTION 'G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_G16_ORDER_OWNER_DRIFT'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- The existing restricted pharmacy verifier reads this original handover proof;
-- it gets no INSERT/UPDATE/DELETE or additional stock-writing capability.
GRANT SELECT ON public.invoice_handover_lines,public.invoice_handovers TO ozzyl_g16_pharmacy_verifier;

-- The current historical lot-location view currently verifies only immediate
-- SALE events. Admit original invoice_handover_lines + HANDOVER event instead,
-- without relaxing any of its GRN / quantity / transfer / hold proofs.
DO $patch$
DECLARE v text; i integer; j integer; previous text; replace_with text;
BEGIN
 SELECT pg_get_viewdef('public.g16_pharmacy_lot_location'::regclass,true) INTO v;
 i:=strpos(v,$a$WHEN a.kind = 'SALE'::text THEN$a$);
 IF i=0 OR (length(v)-length(replace(v,$a$WHEN a.kind = 'SALE'::text THEN$a$,'')))/length($a$WHEN a.kind = 'SALE'::text THEN$a$)<>1
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_LOT_VIEW_SALE_DRIFT'; END IF;
 j:=strpos(substring(v from i),$a$ELSE false$a$);
 IF j=0 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_LOT_VIEW_CASE_DRIFT'; END IF;
 previous:=substring(v from i for j-1);
 IF position($a$m.handover_line_id IS NULL$a$ in previous)=0
 THEN RAISE EXCEPTION 'AGENT4_ORIGINAL_LOT_VIEW_HANDOVER_SOURCE_DRIFT'; END IF;
 replace_with:=$new$WHEN a.kind = 'SALE'::text THEN
     m.kind = 'SALE'::text AND m.location_id IS NOT NULL
     AND m.product_id=b.product_id AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
     AND (
       (m.handover_line_id IS NULL AND EXISTS(
         SELECT 1 FROM public.location_stock_events e
         WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id
           AND e.location_id=m.location_id AND e.source_kind='SALE'
           AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
           AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0))
       OR (m.handover_line_id IS NOT NULL AND EXISTS(
         SELECT 1 FROM public.invoice_handover_lines hl
         JOIN public.invoice_handovers h2 ON h2.shop_id=hl.shop_id AND h2.id=hl.handover_id
         JOIN public.location_stock_events e ON e.shop_id=hl.shop_id
           AND e.source_kind='HANDOVER' AND e.source_id=hl.id
         WHERE hl.shop_id=m.shop_id AND hl.id=m.handover_line_id
           AND hl.invoice_line_id=m.invoice_line_id AND h2.actor_user_id=m.actor_user_id
           AND e.location_id=m.location_id AND e.product_id=m.product_id
           AND e.actor_user_id=m.actor_user_id
           AND e.delta_physical_base=m.delta_pieces
           AND e.delta_reserved_base=m.delta_pieces))
     )
                    $new$;
 v:=substring(v from 1 for i-1)||replace_with||substring(v from i+j-1);
 EXECUTE 'CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS '||v;
END $patch$;

-- Preserve the full prior pharmacy092 supplier, disposal, FEFO and return
-- implementation. Make only the original tracked-hand-over batch path aware of
-- immutable reserved lots. Immediate sale must subtract every existing claim.
DO $patch$
DECLARE f text; i integer; j integer; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy092_apply_canonical_movement()'::regprocedure) INTO f;
 i:=strpos(f,$a$OR NEW.kind<>'SALE' OR NEW.location_id IS NULL OR NEW.handover_line_id IS NOT NULL$a$);
 IF i=0 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_ACTIVE_GUARD_DRIFT'; END IF;
 j:=strpos(substring(f from i),$a$OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v$a$);
 IF j=0 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_G16_LOT_GUARD_DRIFT'; END IF;
 replacement:=$new$OR NEW.kind<>'SALE' OR NEW.location_id IS NULL
      OR NOT (
        (NEW.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
         WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
           AND e.source_kind='SALE' AND e.source_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
           AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0
           AND e.xmin::text=pg_current_xact_id()::text))
        OR (NEW.handover_line_id IS NOT NULL AND EXISTS(
          SELECT 1 FROM public.invoice_handover_lines hl
          JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
          LEFT JOIN public.line_location_reservations lr ON lr.shop_id=hl.shop_id AND lr.invoice_line_id=hl.invoice_line_id
          WHERE hl.shop_id=NEW.shop_id AND hl.id=NEW.handover_line_id
            AND hl.invoice_line_id=NEW.invoice_line_id AND h.actor_user_id=NEW.actor_user_id
            AND hl.xmin::text=pg_current_xact_id()::text
            AND NEW.delta_pieces<0
            AND EXISTS(SELECT 1 FROM public.invoice_lines il WHERE il.shop_id=hl.shop_id
              AND il.id=hl.invoice_line_id AND il.product_id=NEW.product_id
              AND il.source_location_id=NEW.location_id
              AND il.reserved_pieces=COALESCE(lr.reserved_base,0))
            AND EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c
              WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=NEW.invoice_line_id
                AND c.product_id=NEW.product_id AND c.location_id=NEW.location_id AND c.reserved_base>0)
          ))
      )
      $new$;
 f:=substring(f from 1 for i-1)||replacement||substring(f from i+j-1);

 needle:='SELECT COALESCE(l.selling_factor,1),l.quantity,l.base_stock_units,l.selling_unit_id';
 replacement:=$new$SELECT COALESCE(l.selling_factor,1),
        CASE WHEN i.tracked_order THEN (SELECT hl.quantity FROM public.invoice_handover_lines hl
          WHERE hl.shop_id=l.shop_id AND hl.id=NEW.handover_line_id AND hl.invoice_line_id=l.id)
          ELSE l.quantity END,l.base_stock_units,l.selling_unit_id$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_QUANTITY_SNAPSHOT_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$AND l.unit_code='PCS' AND NOT i.tracked_order AND i.status='POSTED'
        AND l.xmin::text=pg_current_xact_id()::text AND i.xmin::text=pg_current_xact_id()::text
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL;$old$;
 replacement:=$new$AND l.unit_code='PCS' AND i.status='POSTED'
        AND ((NOT i.tracked_order AND l.xmin::text=pg_current_xact_id()::text
          AND i.xmin::text=pg_current_xact_id()::text)
          OR (i.tracked_order AND NEW.handover_line_id IS NOT NULL
            AND EXISTS(SELECT 1 FROM public.invoice_handover_lines hl
              JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
              WHERE hl.shop_id=l.shop_id AND hl.id=NEW.handover_line_id
                AND hl.invoice_line_id=l.id AND h.actor_user_id=NEW.actor_user_id
                AND hl.xmin::text=pg_current_xact_id()::text)))
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL;$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_INVOICE_SNAPSHOT_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 needle:='(v_selling_unit IS NOT NULL AND v_base IS DISTINCT FROM stock_needed)';
 replacement:=$new$(v_selling_unit IS NOT NULL AND
          (v_base IS NULL OR (NEW.handover_line_id IS NULL AND v_base IS DISTINCT FROM stock_needed)
            OR (NEW.handover_line_id IS NOT NULL AND v_base<stock_needed)))$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_BASE_SNAPSHOT_DRIFT'; END IF;
 f:=replace(f,needle,replacement);

 i:=strpos(f,$a$FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches$a$);
 IF i=0 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_FEFO_SOURCE_DRIFT'; END IF;
 j:=strpos(substring(f from i),$a$ORDER BY expires_on,id FOR UPDATE$a$);
 IF j=0 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_FEFO_ORDER_DRIFT'; END IF;
 needle:=substring(f from i for j-1)||$a$ORDER BY expires_on,id FOR UPDATE$a$;
 replacement:=$new$FOR b IN SELECT pb.id,pb.saleable_pieces,pb.expires_on,
      GREATEST(0,CASE WHEN NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
          WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN pb.saleable_pieces
        WHEN NEW.handover_line_id IS NULL
        THEN pb.saleable_pieces-COALESCE((SELECT sum(c.reserved_base)
          FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=pb.shop_id AND c.batch_id=pb.id),0)
        ELSE COALESCE((SELECT c.reserved_base FROM public.pharmacy_g16_batch_claims c
          WHERE c.shop_id=pb.shop_id AND c.batch_id=pb.id
            AND c.invoice_line_id=NEW.invoice_line_id AND c.location_id=NEW.location_id),0)
        END)::bigint AS allocatable
     FROM public.pharmacy_batches pb
       LEFT JOIN public.g16_pharmacy_lot_location v ON v.shop_id=pb.shop_id AND v.product_id=pb.product_id AND v.batch_id=pb.id
     WHERE pb.shop_id=NEW.shop_id AND pb.product_id=NEW.product_id
       AND NOT pb.recalled AND pb.expires_on>current_day AND pb.saleable_pieces>0
       AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
         OR (pb.quarantined_pieces=0 AND v.location_proven
           AND v.transit_line_id IS NULL AND v.source_location_id=NEW.location_id))
     ORDER BY pb.expires_on,pb.id FOR UPDATE OF pb$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_FEFO_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 needle:='cut=LEAST(stock_needed,(b.saleable_pieces/v_factor)*v_factor);';
 replacement:='cut=LEAST(stock_needed,(b.allocatable/v_factor)*v_factor);';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_FEFO_QUANTITY_DRIFT'; END IF;
 f:=replace(f,needle,replacement);
 -- New original batch claim is a G16-only concept. For pre-ACTIVE original
 -- receipt/sale retain the former selection path under the same writer.
 IF position($a$IF NEW.kind='SALE' THEN$a$ in f)=0
 THEN RAISE EXCEPTION 'AGENT4_PHARMACY092_ORIGINAL_SALE_DRIFT'; END IF;
 EXECUTE f;
END $patch$;
