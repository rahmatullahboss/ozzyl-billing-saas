-- QA-only successor to original #84 / supplier WAC / refund WAC. No new ledger.
-- Preserve existing transfer event and original global stock movement. Route
-- the existing loss posting through the NOLOGIN canonical bill poster.
CREATE OR REPLACE FUNCTION public.g16_post_original_transfer_loss(p_shop uuid,p_actor uuid,p_session text,p_event uuid,p_product uuid,p_qty bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $loss$
DECLARE p record; e record; v_qty bigint; v_move uuid; v_source uuid; v_dest uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_LOSS_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_LOSS_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT ev.event_detail,ev.transfer_id,t.source_location_id,t.destination_location_id,t.status INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.actor_user_id=p_actor AND ev.action='RECEIVE' AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR e.status NOT IN('DISPATCHED','PARTIALLY_RECEIVED') OR COALESCE(length(btrim(e.event_detail->>'inspectionEvidence')),0)<12
 OR jsonb_typeof(e.event_detail->'lines') IS DISTINCT FROM 'array' OR p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000000000
 THEN RAISE EXCEPTION 'G16_LOSS_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_source FROM public.inventory_locations WHERE shop_id=p_shop AND id=e.source_location_id AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_LOSS_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_dest FROM public.inventory_locations WHERE shop_id=p_shop AND id=e.destination_location_id AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_LOSS_DESTINATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_source IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_source,p_actor,'OWNER'); END IF;
 IF v_dest IS NOT NULL AND v_dest IS DISTINCT FROM v_source THEN PERFORM public.g16_lock_active_branch(p_shop,v_dest,p_actor,'OWNER'); END IF;
 SELECT l.dispatched_base-l.accepted_base-l.quarantined_base-l.lost_base-l.returned_base INTO v_qty
 FROM public.branch_transfer_lines l JOIN LATERAL jsonb_array_elements(e.event_detail->'lines') j
 ON j->>'lineId'=l.id::text WHERE l.shop_id=p_shop AND l.transfer_id=e.transfer_id AND l.product_id=p_product
 AND j->>'lostBase'=p_qty::text AND (SELECT count(*) FROM jsonb_array_elements(e.event_detail->'lines') x WHERE x->>'lineId'=l.id::text)=1;
 IF NOT FOUND OR v_qty<p_qty OR EXISTS(SELECT 1 FROM public.stock_movements WHERE shop_id=p_shop AND product_id=p_product AND kind='OUT' AND reason='G16 approved transfer loss '||p_event::text)
 THEN RAISE EXCEPTION 'G16_LOSS_QUANTITY_OR_REPLAY_INVALID' USING ERRCODE='23514'; END IF;
 SELECT id,stock_on_hand,reserved_pieces,unit_code,track_stock INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=p_product FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR p.stock_on_hand-p.reserved_pieces<p_qty THEN RAISE EXCEPTION 'G16_LOSS_STOCK_INVALID' USING ERRCODE='23514'; END IF;
 -- Preserve all original physical validation at the route and serial/pharmacy
 -- deferred custody guards. No location credit or collection is posted here.
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=p_product AND stock_on_hand=p.stock_on_hand;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_LOSS_STOCK_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
 VALUES(p_shop,p_product,p_actor,'OUT',-p_qty,p.stock_on_hand,p.stock_on_hand-p_qty,'G16 approved transfer loss '||p_event::text) RETURNING id INTO v_move;
 IF p.unit_code='PCS' AND (NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move
    AND product_id=p_product AND physical_base=-p_qty AND on_hand_after=p.stock_on_hand-p_qty)
    OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=p_product AND on_hand_base=p.stock_on_hand-p_qty))
 THEN RAISE EXCEPTION 'G16_LOSS_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN v_move;
END $loss$;
ALTER FUNCTION public.g16_post_original_transfer_loss(uuid,uuid,text,uuid,uuid,bigint) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_post_original_transfer_loss(uuid,uuid,text,uuid,uuid,bigint) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_post_original_transfer_loss(uuid,uuid,text,uuid,uuid,bigint) TO ozzyl_g16_executor;
CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD; unit TEXT; received_cost BIGINT;
        prior_cost BIGINT; recognized_cost BIGINT; next_asset BIGINT;
        next_unknown BIGINT; reason TEXT; evidence JSONB;
BEGIN
  BEGIN
    SELECT unit_code INTO unit FROM catalog_products
      WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
    INSERT INTO cogs_product_valuations
      (shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor)
    VALUES(NEW.shop_id,NEW.product_id,unit,NEW.before_pieces,NEW.before_pieces,0)
    ON CONFLICT (shop_id,product_id) DO NOTHING;
    SELECT * INTO v FROM cogs_product_valuations
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;

    next_asset:=v.known_asset_minor;
    next_unknown:=v.unknown_base;
    recognized_cost:=NULL;
    reason:='MISSING_COST_EVIDENCE';
    evidence:='[]'::jsonb;
    IF v.on_hand_base<>NEW.before_pieces OR v.unit_code<>unit THEN
      -- Older out-of-band inventory activity: coverage becomes unknown, not 0.
      next_asset:=0;next_unknown:=NEW.after_pieces;
      reason:='STALE_SOURCE_VERSION';
    ELSIF NEW.kind='PURCHASE' THEN
      SELECT l.received_cost_minor INTO received_cost
      FROM purchase_receipt_lines l
      JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
      WHERE l.shop_id=NEW.shop_id AND l.id=NEW.purchase_receipt_line_id
        AND l.product_id=NEW.product_id
        AND l.received_base_units=NEW.delta_pieces
        AND l.stock_before=NEW.before_pieces AND l.stock_after=NEW.after_pieces;
      IF NOT FOUND THEN
        next_asset:=0;next_unknown:=NEW.after_pieces;
        reason:='MISSING_RECEIPT_PROVENANCE';
      ELSE
        next_asset:=v.known_asset_minor+received_cost;
        -- A pre-existing unknown opening taints future WAC until owner approval
        -- or all stock is physically exhausted. Never invent historical cost.
        IF v.unknown_base>0 THEN next_unknown:=NEW.after_pieces; END IF;
        reason:='NON_SALE_PURCHASE_ASSET';
        evidence:=jsonb_build_array(jsonb_build_object(
          'kind','VERIFIED_RECEIPT','referenceId',NEW.purchase_receipt_line_id::text,
          'sourceVersion',NEW.id::text));
      END IF;
    ELSIF NEW.kind='SALE' OR (
       NEW.kind='OUT' AND current_user='ozzyl_g16_bill_poster'
       AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
       AND NEW.location_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND unit='PCS' AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev JOIN public.branch_transfer_lines l ON l.shop_id=ev.shop_id AND l.transfer_id=ev.transfer_id
         JOIN LATERAL jsonb_array_elements(ev.event_detail->'lines') j ON j->>'lineId'=l.id::text
         WHERE ev.shop_id=NEW.shop_id AND ev.actor_user_id=NEW.actor_user_id AND ev.action='RECEIVE'
         AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
         AND l.product_id=NEW.product_id AND j->>'lostBase'=(-NEW.delta_pieces)::text)
       AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) OR (
       current_user='ozzyl_g16_bill_poster'
       AND (
         (NEW.kind='DAMAGE' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
          AND EXISTS(SELECT 1 FROM public.inventory_locations WHERE shop_id=NEW.shop_id AND id=NEW.location_id AND active AND kind='QUARANTINE'))
         OR
         (NEW.kind='SUPPLIER_RETURN' AND session_user='ozzyl_app'
          AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
            JOIN public.purchase_receipt_lines l ON l.shop_id=r.shop_id AND l.id=r.purchase_receipt_line_id AND l.product_id=r.product_id AND l.receipt_id=r.receipt_id
            JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
            WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
             AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_pieces
             AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
             AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
             AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
             AND EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=r.shop_id AND m.product_id=r.product_id
               AND m.purchase_receipt_line_id=l.id AND m.kind='PURCHASE'
               AND m.delta_pieces=l.received_base_units
               AND ((r.damaged_quarantine_location_id IS NULL AND m.location_id=NEW.location_id)
                 OR (r.damaged_quarantine_location_id=NEW.location_id AND EXISTS(SELECT 1 FROM public.inventory_locations q
                    WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE'))))
            ))
       )
       AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND NEW.location_id IS NOT NULL AND unit='PCS'
       AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND (NOT EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND base_units_per_unit<>1)
          OR EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND serial_tracking_enabled))
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) THEN
      IF v.unknown_base=0 AND v.on_hand_base>0 AND
          v.known_asset_minor>=0 AND NEW.delta_pieces<0 THEN
        recognized_cost:=floor((2::numeric*v.known_asset_minor*
          (-NEW.delta_pieces)+v.on_hand_base)/(2::numeric*v.on_hand_base))::bigint;
        next_asset:=v.known_asset_minor-recognized_cost;
        next_unknown:=0;reason:=NULL;
        -- A sale, qualified disposal or ordinary supplier return consumes the same original shop WAC.
        -- A stock pool may contain BOTH approved opening inventory and
        -- later verified purchases. The cost provenance must not erase either.
        -- If there are too many source records to prove completeness, fail
        -- closed to UNKNOWN, never present a partial provenance as full COGS.
        SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s."referenceId"),'[]'::jsonb)
          INTO evidence FROM (
          SELECT 'VERIFIED_RECEIPT'::text AS kind,
                 e.source_purchase_receipt_line_id::text AS "referenceId",
                 e.valuation_version::text AS "sourceVersion"
            FROM cogs_stock_events e
            WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
              AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id IS NOT NULL
          UNION ALL
          SELECT 'APPROVED_OPENING'::text AS kind,
                 o.id::text AS "referenceId",
                 o.recorded_at::text AS "sourceVersion"
            FROM cogs_opening_evidence o
            WHERE o.shop_id=NEW.shop_id AND o.product_id=NEW.product_id
          LIMIT 501
          ) s;
        IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
          evidence:='[]'::jsonb;
          recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
          next_asset:=0;next_unknown:=NEW.after_pieces;
        END IF;
      ELSE
        reason:='MIXED_UNKNOWN_STOCK';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='RETURN' THEN
      -- Restore previously recognized physical COGS only for an actual
      -- inspected/received tracked return. Never infer a current catalog cost
      -- or cash refund from the return. Cumulative half-up allocates the
      -- original immutable sale cost across several partial return events.
      IF v.unknown_base=0 AND NEW.invoice_line_id IS NOT NULL
          AND NEW.delta_pieces>0
          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL)
      THEN
        DECLARE
          sold_base BIGINT; sold_cost BIGINT; sale_count BIGINT; sale_evidence_count BIGINT;
          sale_cost_count BIGINT;
          returned_base BIGINT; returned_cost BIGINT; return_count BIGINT;
          return_evidence_count BIGINT; return_cost_count BIGINT;
          next_cumulative BIGINT; target_recovered BIGINT;
        BEGIN
          SELECT COALESCE(SUM(-m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO sold_base,sold_cost,sale_count,sale_evidence_count,sale_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='SALE';

          SELECT COALESCE(SUM(m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO returned_base,returned_cost,return_count,return_evidence_count,return_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='RETURN'
            AND m.id<>NEW.id;

          next_cumulative:=returned_base+NEW.delta_pieces;
          IF sold_base>0 AND next_cumulative<=sold_base
            AND sale_count=sale_evidence_count AND sale_count=sale_cost_count AND sale_count>0
            AND return_count=return_evidence_count AND return_count=return_cost_count
            AND returned_cost<=sold_cost
          THEN
            target_recovered:=floor((2::numeric*sold_cost*next_cumulative
                +sold_base)/(2::numeric*sold_base))::bigint;
            recognized_cost:=target_recovered-returned_cost;
            IF recognized_cost>=0 AND recognized_cost<=sold_cost-returned_cost THEN
              next_asset:=v.known_asset_minor+recognized_cost;
              next_unknown:=0;reason:=NULL;
              -- Carry the original verified receipt/opening source identities.
              -- An original SALE movement ID is NOT a purchase receipt.
              SELECT COALESCE(jsonb_agg(DISTINCT src.value),'[]'::jsonb)
              INTO evidence
              FROM stock_movements m JOIN cogs_stock_events e
                ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
              JOIN LATERAL jsonb_array_elements(e.source_evidence) src(value) ON true
              WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
                AND m.product_id=NEW.product_id AND m.kind='SALE'
                AND e.cost_minor IS NOT NULL;
              IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
                recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
                next_asset:=v.known_asset_minor;next_unknown:=NEW.after_pieces;
              END IF;
            END IF;
          END IF;
        END;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='REFUND' AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
      AND NEW.location_id IS NOT NULL AND NEW.invoice_line_id IS NOT NULL AND NEW.reverses_id IS NOT NULL
      AND NEW.delta_pieces>0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
      AND unit='PCS' AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      THEN
      -- Protected original inspected immediate return writer only. For a mixed
      -- line, the existing deferred guard verifies the exact intact/damaged
      -- partition in the same transaction. Allocate the immutable sale WAC
      -- by the physical restored share; no asset recovery for missing units.
      IF v.unknown_base=0 THEN
        SELECT floor((2::numeric*e.cost_minor*NEW.delta_pieces+(-sale.delta_pieces))/(2::numeric*(-sale.delta_pieces)))::bigint,e.source_evidence INTO prior_cost,evidence
        FROM public.stock_movements sale
        JOIN public.cogs_stock_events e ON e.shop_id=sale.shop_id AND e.stock_movement_id=sale.id
          AND e.product_id=sale.product_id AND e.invoice_line_id=sale.invoice_line_id AND e.kind='SALE'
        JOIN public.invoice_lines l ON l.shop_id=sale.shop_id AND l.id=sale.invoice_line_id
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        JOIN public.refund_records r ON r.shop_id=i.shop_id AND r.invoice_id=i.id
        WHERE sale.shop_id=NEW.shop_id AND sale.id=NEW.reverses_id AND sale.kind='SALE'
          AND sale.product_id=NEW.product_id AND sale.invoice_line_id=NEW.invoice_line_id
          AND sale.location_id=NEW.location_id AND l.source_location_id=NEW.location_id
          AND sale.handover_line_id IS NULL AND sale.delta_pieces<0 AND -sale.delta_pieces>=NEW.delta_pieces
          AND l.product_id=NEW.product_id AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
          AND l.quantity*COALESCE(l.selling_factor,1)=-sale.delta_pieces
          AND (sale.delta_pieces=-NEW.delta_pieces OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
            WHERE g.shop_id=sale.shop_id AND g.invoice_line_id=sale.invoice_line_id AND g.product_id=sale.product_id AND g.source_kind='SALE' AND g.location_id=sale.location_id))
          AND NOT i.tracked_order AND i.status='POSTED' AND i.paid_minor=i.total_minor
          AND i.cashier_user_id=sale.actor_user_id
          AND r.xmin::text=pg_current_xact_id()::text AND r.actor_user_id=NEW.actor_user_id
          AND r.amount_minor=i.total_minor AND r.partial_return_id IS NULL
          AND e.physical_base=sale.delta_pieces AND e.on_hand_before=sale.before_pieces AND e.on_hand_after=sale.after_pieces
          AND e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL
          AND e.asset_before-e.asset_after=e.cost_minor AND e.cost_minor IS NOT NULL
          AND jsonb_array_length(e.source_evidence) BETWEEN 1 AND 500
          AND NOT EXISTS(SELECT 1 FROM public.stock_movements x WHERE x.shop_id=sale.shop_id AND x.reverses_id=sale.id AND x.id<>NEW.id);
        IF FOUND AND prior_cost IS NOT NULL AND v.known_asset_minor+prior_cost<=9007199254740991 THEN
          recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
        END IF;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;evidence:='[]'::jsonb;
      END IF;
    ELSIF NEW.kind='VOID' THEN
      SELECT cost_minor INTO prior_cost FROM cogs_stock_events
        WHERE shop_id=NEW.shop_id AND stock_movement_id=NEW.reverses_id AND kind='SALE';
      IF FOUND AND prior_cost IS NOT NULL AND v.unknown_base=0 THEN
        recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
      ELSE
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSE
      -- Manual IN/OUT/CORRECTION, unqualified DAMAGE, uncertain returns or old stock:
      -- do not fabricate COGS without an authenticated immutable source.
      reason:='MISSING_COST_EVIDENCE';next_unknown:=NEW.after_pieces;
    END IF;
    IF NEW.after_pieces=0 THEN next_asset:=0;next_unknown:=0; END IF;
    IF next_asset<0 OR next_asset>9007199254740991 THEN
      RAISE EXCEPTION 'COGS_ASSET_BOUNDS' USING ERRCODE='23514';
    END IF;
    UPDATE cogs_product_valuations SET
      on_hand_base=NEW.after_pieces,unknown_base=next_unknown,
      known_asset_minor=next_asset,version=version+1,updated_at=now()
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
    INSERT INTO cogs_stock_events
      (shop_id,product_id,stock_movement_id,invoice_line_id,
       source_purchase_receipt_line_id,kind,physical_base,on_hand_before,on_hand_after,
       valuation_version,asset_before,asset_after,unknown_before,unknown_after,
       cost_minor,unknown_reason,source_evidence)
    VALUES (NEW.shop_id,NEW.product_id,NEW.id,NEW.invoice_line_id,
      NEW.purchase_receipt_line_id,NEW.kind,NEW.delta_pieces,
      NEW.before_pieces,NEW.after_pieces,v.version+1,
      v.known_asset_minor,next_asset,v.unknown_base,next_unknown,
      recognized_cost,reason,evidence);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'COGS_SIDECAR_SKIPPED: SQLSTATE %, event %, cause %',
      SQLSTATE,NEW.id,SQLERRM;
    -- Never prevent the clinical equivalent of a valid billing operation.
  END;
  RETURN NEW;
END $$;
