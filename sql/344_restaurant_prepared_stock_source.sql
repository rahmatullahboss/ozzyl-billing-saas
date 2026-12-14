-- REST-09D candidate: canonical prepared food ingredient consumption.
-- Never called from normal checkout. No public/normal app table mutation grant.
-- Owner-only explicit PREPARED confirmation, exactly one original KOT, G16 ACTIVE
-- and verified source WAC. GL/food-waste posting NOT enabled by this migration.
CREATE TABLE public.restaurant_preparation_intents(
 shop_id uuid NOT NULL,batch_id uuid NOT NULL,product_id uuid NOT NULL,
 source_location_id uuid NOT NULL,stock_movement_id uuid NOT NULL,
 required_base_units bigint NOT NULL CHECK(required_base_units BETWEEN 1 AND 1000000000),
 PRIMARY KEY(shop_id,batch_id,product_id),UNIQUE(shop_id,stock_movement_id),
 FOREIGN KEY(shop_id,batch_id) REFERENCES public.restaurant_preparation_batches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,source_location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,stock_movement_id) REFERENCES public.stock_movements(shop_id,id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE public.restaurant_preparation_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_intents_shop ON public.restaurant_preparation_intents FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_preparation_intents FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_preparation_intents TO ozzyl_app;
CREATE TRIGGER restaurant_preparation_intents_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_intents FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

-- Only the no-login canonical poster can write a physical prepared event.
GRANT SELECT,INSERT ON public.restaurant_preparation_batches,public.restaurant_preparation_portions,
 public.restaurant_preparation_ingredients,public.restaurant_preparation_intents TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.restaurant_kitchen_dispatches,public.restaurant_ticket_items,
 public.restaurant_tickets,public.restaurant_recipe_versions,public.restaurant_recipe_components,
 public.pharmacy_product_controls,public.cogs_opening_evidence,public.cogs_stock_events
 TO ozzyl_g16_bill_poster;
GRANT UPDATE(version) ON public.restaurant_tickets TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)
 TO ozzyl_g16_bill_poster;

-- The existing 055 sidecar may still ignore regular OUT. It is verified WAC
-- only for an exact, immutable, definer-owned source intent AND matching G16
-- physical location event in the same transaction. No general OUT promotion.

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
    ELSIF NEW.kind='SALE' OR
      (NEW.kind='OUT' AND EXISTS(
        SELECT 1 FROM public.restaurant_preparation_intents ri
        JOIN public.restaurant_preparation_batches rb ON rb.shop_id=ri.shop_id AND rb.id=ri.batch_id
        JOIN public.location_stock_events le ON le.shop_id=ri.shop_id
          AND le.location_id=ri.source_location_id AND le.product_id=ri.product_id
          AND le.source_kind='ADJUST' AND le.source_id=ri.stock_movement_id
          AND le.delta_physical_base=-ri.required_base_units
          AND le.actor_user_id=rb.prepared_by
          AND le.xmin::text=pg_current_xact_id()::text
        WHERE ri.shop_id=NEW.shop_id AND ri.product_id=NEW.product_id
          AND ri.stock_movement_id=NEW.id
          AND ri.required_base_units=-NEW.delta_pieces
          AND ri.source_location_id=NEW.location_id
          AND rb.prepared_by=NEW.actor_user_id
          AND NEW.invoice_line_id IS NULL
      )) THEN
      IF v.unknown_base=0 AND v.on_hand_base>0 AND
          v.known_asset_minor>=0 AND NEW.delta_pieces<0 THEN
        recognized_cost:=floor((2::numeric*v.known_asset_minor*
          (-NEW.delta_pieces)+v.on_hand_base)/(2::numeric*v.on_hand_base))::bigint;
        next_asset:=v.known_asset_minor-recognized_cost;
        next_unknown:=0;reason:=NULL;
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
    ELSIF NEW.kind='VOID' THEN
      SELECT cost_minor INTO prior_cost FROM cogs_stock_events
        WHERE shop_id=NEW.shop_id AND stock_movement_id=NEW.reverses_id AND kind='SALE';
      IF FOUND AND prior_cost IS NOT NULL AND v.unknown_base=0 THEN
        recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
      ELSE
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSE
      -- Manual IN/OUT/CORRECTION/DAMAGE, uncertain returns or old stock:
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

-- Generic OUT must not be able to forge restaurant preparation provenance.
CREATE FUNCTION public.restaurant_preparation_out_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.kind='OUT' AND NEW.reason LIKE 'Restaurant prepared KOT %' THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
     OR NOT EXISTS(SELECT 1 FROM public.restaurant_preparation_intents i
       JOIN public.restaurant_preparation_batches b ON b.shop_id=i.shop_id AND b.id=i.batch_id
       WHERE i.shop_id=NEW.shop_id AND i.stock_movement_id=NEW.id
         AND i.product_id=NEW.product_id AND i.source_location_id=NEW.location_id
         AND i.required_base_units=-NEW.delta_pieces
         AND b.prepared_by=NEW.actor_user_id
         AND NEW.reason='Restaurant prepared KOT '||b.ticket_id::text)
   THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_SOURCE_INVALID' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.restaurant_preparation_out_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER restaurant_preparation_out_evidence BEFORE INSERT ON public.stock_movements
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_out_guard();
