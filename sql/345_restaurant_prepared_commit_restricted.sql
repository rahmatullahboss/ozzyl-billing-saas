-- REST-09E candidate. Commit PREPARED stock only inside one owner-authorized
-- transaction. Separate GL/WIP/food-waste posting remains blocked; REST08
-- mapped-recipe billing guard must NOT be lifted by deploying this SQL.
CREATE TABLE public.restaurant_ingredient_posting_authority(
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id),
 enabled boolean NOT NULL DEFAULT false,
 approved_at timestamptz,
 approved_by uuid REFERENCES public.users(id),
 CHECK(NOT enabled OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);
ALTER TABLE public.restaurant_ingredient_posting_authority ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_ingredient_posting_authority FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_ingredient_posting_shop ON public.restaurant_ingredient_posting_authority FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_ingredient_posting_authority FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_ingredient_posting_authority TO ozzyl_app,ozzyl_g16_bill_poster;

-- Explicit read-only source validation mirrors original COGS eligibility.
-- A nonempty source array or unknown_base=0 alone is NOT evidence of
-- historically valid original purchase price/quantity/receipt linkage.
GRANT SELECT ON public.purchase_receipt_lines,public.purchase_order_lines,
 public.product_pack_allocations,public.product_bundle_components
 TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.restaurant_ingredient_source_verified(p_shop uuid,p_product uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $proof$
 SELECT
 (EXISTS(SELECT 1 FROM public.cogs_opening_evidence o
    WHERE o.shop_id=p_shop AND o.product_id=p_product)
  OR EXISTS(SELECT 1 FROM public.cogs_stock_events e
    JOIN public.purchase_receipt_lines pr ON pr.shop_id=e.shop_id
      AND pr.id=e.source_purchase_receipt_line_id AND pr.product_id=e.product_id
    JOIN public.purchase_order_lines pol ON pol.shop_id=pr.shop_id
      AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id
      AND pol.product_id=pr.product_id
      AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
      AND pr.received_cost_minor=round(pr.received_pack_quantity*pol.unit_cost_minor)
    JOIN public.stock_movements m ON m.shop_id=e.shop_id
      AND m.id=e.stock_movement_id AND m.product_id=e.product_id
      AND m.purchase_receipt_line_id=pr.id AND m.kind='PURCHASE'
      AND m.delta_pieces=pr.received_base_units
      AND m.before_pieces=pr.stock_before AND m.after_pieces=pr.stock_after
    WHERE e.shop_id=p_shop AND e.product_id=p_product AND e.kind='PURCHASE'
      AND e.physical_base=m.delta_pieces AND e.on_hand_before=m.before_pieces
      AND e.on_hand_after=m.after_pieces AND e.valuation_version>=2
      AND e.cost_minor IS NULL AND e.unknown_reason='NON_SALE_PURCHASE_ASSET'
      AND e.asset_after-e.asset_before=pr.received_cost_minor))
 AND NOT EXISTS(
   SELECT 1 FROM public.cogs_stock_events e
   WHERE e.shop_id=p_shop AND e.product_id=p_product AND e.kind='PURCHASE'
    AND NOT EXISTS(
      SELECT 1 FROM public.purchase_receipt_lines pr
      JOIN public.purchase_order_lines pol ON pol.shop_id=pr.shop_id
        AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id
        AND pol.product_id=pr.product_id
        AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
        AND pr.received_cost_minor=round(pr.received_pack_quantity*pol.unit_cost_minor)
      JOIN public.stock_movements m ON m.shop_id=e.shop_id
        AND m.id=e.stock_movement_id AND m.product_id=e.product_id
        AND m.purchase_receipt_line_id=pr.id AND m.kind='PURCHASE'
        AND m.delta_pieces=pr.received_base_units AND m.before_pieces=pr.stock_before
        AND m.after_pieces=pr.stock_after
      WHERE pr.shop_id=e.shop_id AND pr.product_id=e.product_id
        AND pr.id=e.source_purchase_receipt_line_id
        AND e.physical_base=m.delta_pieces AND e.on_hand_before=m.before_pieces
        AND e.on_hand_after=m.after_pieces AND e.valuation_version>=2
        AND e.cost_minor IS NULL AND e.unknown_reason='NON_SALE_PURCHASE_ASSET'
        AND e.asset_after-e.asset_before=pr.received_cost_minor))
$proof$;
REVOKE ALL ON FUNCTION public.restaurant_ingredient_source_verified(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.restaurant_ingredient_source_verified(uuid,uuid)
 TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.restaurant_post_prepared_ingredients(
 p_shop uuid,p_ticket uuid,p_location uuid,p_actor uuid,p_session_hash text,
 p_epoch bigint,p_request_key text,p_items jsonb
) RETURNS TABLE(batch_id uuid,exact_replay boolean,total_verified_cost_minor bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $rest_prepared$
DECLARE
 v_ticket record;v_kot record;v_loc record;v_authority record;
 v_source jsonb;v_recipe jsonb;v_item jsonb;v_component jsonb;v_old bigint;
 v_published_count integer;v_aggregate record;v_total_count integer;
 v_portions bigint;v_max bigint;v_item_id uuid;v_menu uuid;v_recipe_version integer;
 v_count integer;v_distinct integer;v_lines integer;v_batch uuid;
 v_fingerprint text;v_prior record;v_need record;v_product record;
 v_location record;v_val record;v_cost record;v_movement uuid;
 v_global_physical bigint;v_global_reserved bigint;v_transit bigint;v_claimed bigint;
 v_required bigint;v_cost_minor bigint;v_total numeric:=0;
 v_cost_sha text;v_has_source boolean;
BEGIN
 IF session_user<>'ozzyl_app'
   OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR p_shop IS NULL OR p_ticket IS NULL OR p_location IS NULL OR p_actor IS NULL
   OR p_session_hash !~ '^[a-f0-9]{64}$' OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   OR p_epoch IS NULL OR p_items IS NULL OR jsonb_typeof(p_items)<>'array'
   OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_INPUT_DENIED' USING ERRCODE='42501'; END IF;
 -- Independent, privileged-only release authority: DEFAULT OFF.
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_ingredient_posting_authority a
   WHERE a.shop_id=p_shop AND a.enabled AND a.approved_by IS NOT NULL)
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_POSTING_DISABLED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,'OWNER',true);
 IF NOT public.restaurant_scaffold_write_allowed_locked(p_actor,p_session_hash,p_shop,true)
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_SHOP_DISABLED' USING ERRCODE='42501'; END IF;
 SELECT mode,epoch INTO v_authority FROM public.g16_shop_authority
   WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND OR v_authority.mode<>'ACTIVE' OR v_authority.epoch<>p_epoch
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_G16_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT id,branch_id INTO v_loc FROM public.inventory_locations
   WHERE shop_id=p_shop AND id=p_location AND active AND kind='SALEABLE'
    AND branch_id IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,v_loc.branch_id,p_actor,'OWNER');
 -- Serialize every preparation and replay for this same ticket.
 SELECT id,status,version INTO v_ticket FROM public.restaurant_tickets
  WHERE shop_id=p_shop AND id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_TICKET_NOT_FOUND' USING ERRCODE='23514'; END IF;
 SELECT id,ticket_version,snapshot_sha256,snapshot_json INTO v_kot
   FROM public.restaurant_kitchen_dispatches WHERE shop_id=p_shop AND ticket_id=p_ticket;
 IF NOT FOUND OR v_kot.snapshot_json IS NULL
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_KOT_NOT_FOUND' USING ERRCODE='23514'; END IF;
 v_source:=v_kot.snapshot_json#>'{ingredientEvidence,plan}';
 IF v_source IS NULL OR v_source->>'kind'<>'RESTAURANT_KOT_INGREDIENT_PLAN'
   OR (v_source->>'version')::integer<>1 OR v_source->>'complete'<>'true'
   OR jsonb_typeof(v_source->'recipes')<>'array'
   OR jsonb_array_length(v_source->'recipes') NOT BETWEEN 1 AND 100
   OR jsonb_typeof(v_source->'missingItems')<>'array'
   OR jsonb_array_length(v_source->'missingItems')<>0
   OR (v_source->>'stockPosted')<>'false'
   OR (v_source->>'cogsPosted')<>'false'
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_KOT_INCOMPLETE' USING ERRCODE='23514'; END IF;
 v_fingerprint:=encode(sha256(convert_to(
  p_shop::text||':'||p_ticket::text||':'||p_location::text||':'||
  v_kot.snapshot_sha256||':'||(v_kot.snapshot_json#>>'{ingredientEvidence,sha256}')||':'||
  p_items::text,'UTF8')),'hex');
 SELECT b.id,b.batch_fingerprint INTO v_prior FROM public.restaurant_preparation_batches b
   WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket AND b.request_key=p_request_key;
 IF FOUND THEN
  IF v_prior.batch_fingerprint<>v_fingerprint OR NOT EXISTS(
    SELECT 1 FROM public.restaurant_preparation_ingredients i
    JOIN public.stock_movements m ON m.shop_id=i.shop_id AND m.id=i.stock_movement_id
    JOIN public.cogs_stock_events c ON c.shop_id=i.shop_id AND c.id=i.cogs_stock_event_id
    WHERE i.shop_id=p_shop AND i.batch_id=v_prior.id AND m.product_id=i.product_id
      AND m.location_id=i.source_location_id AND m.delta_pieces=-i.consumed_base_units
      AND c.stock_movement_id=m.id AND c.cost_minor=i.verified_cost_minor
      AND c.unknown_reason IS NULL)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_REPLAY_DRIFT' USING ERRCODE='23514'; END IF;
  RETURN QUERY SELECT v_prior.id,true,COALESCE(sum(i.verified_cost_minor),0)::bigint
   FROM public.restaurant_preparation_ingredients i
   WHERE i.shop_id=p_shop AND i.batch_id=v_prior.id;
  RETURN;
 END IF;
 IF v_ticket.status<>'SENT_TO_KITCHEN'
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_TICKET_STATE' USING ERRCODE='23514'; END IF;
 SELECT count(*)::integer,count(DISTINCT x->>'ticketItemId')::integer
   INTO v_count,v_distinct FROM jsonb_array_elements(p_items) x;
 IF v_count<>v_distinct THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_DUPLICATE_ITEM' USING ERRCODE='23514'; END IF;
 -- Preflight ALL original portions before creating any new source row.
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value) LOOP
  IF jsonb_typeof(v_item)<>'object' OR jsonb_typeof(v_item->'portions')<>'number'
     OR (v_item->>'portions') !~ '^[1-9][0-9]{0,5}$'
     OR (v_item->>'ticketItemId') !~ '^[a-f0-9-]{36}$'
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PORTION_INVALID' USING ERRCODE='23514'; END IF;
  v_item_id:=(v_item->>'ticketItemId')::uuid;
  v_portions:=(v_item->>'portions')::bigint;
  SELECT count(*) INTO v_count
    FROM jsonb_array_elements(v_source->'recipes') AS t(value)
    WHERE value->>'ticketItemId'=v_item_id::text;
  SELECT value INTO v_recipe
    FROM jsonb_array_elements(v_source->'recipes') AS t(value)
    WHERE value->>'ticketItemId'=v_item_id::text LIMIT 1;
  IF v_count<>1 OR v_recipe IS NULL
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_RECIPE_NOT_FOUND' USING ERRCODE='23514'; END IF;
  v_max:=(v_recipe->>'portions')::bigint;
  v_menu:=(v_recipe->>'menuProductId')::uuid;
  v_recipe_version:=(v_recipe->>'recipeVersion')::integer;
  IF v_max NOT BETWEEN 1 AND 100000 OR v_portions>v_max
    OR NOT EXISTS(SELECT 1 FROM public.restaurant_ticket_items ti
       WHERE ti.shop_id=p_shop AND ti.ticket_id=p_ticket AND ti.id=v_item_id
        AND ti.product_id=v_menu AND ti.qty=v_max AND ti.status<>'VOIDED')
    OR NOT EXISTS(SELECT 1 FROM public.restaurant_recipe_versions rv
       WHERE rv.shop_id=p_shop AND rv.menu_product_id=v_menu
         AND rv.version=v_recipe_version AND rv.snapshot_sha256=v_recipe->>'recipeSha256')
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_ORIGINAL_RECIPE_DRIFT' USING ERRCODE='23514'; END IF;
  -- Require EVERY component to match the immutable DB recipe row. SHA
  -- alone is not sufficient: this definer must distrust a direct SQL caller
  -- even if the HTTP layer normally checks the KOT digest first.
  IF jsonb_typeof(v_recipe->'components')<>'array' OR
     jsonb_array_length(v_recipe->'components') NOT BETWEEN 1 AND 30
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COMPONENT_SCOPE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO v_published_count FROM public.restaurant_recipe_components c
    WHERE c.shop_id=p_shop AND c.menu_product_id=v_menu
      AND c.recipe_version=v_recipe_version;
  IF v_published_count<>jsonb_array_length(v_recipe->'components')
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COMPONENT_COUNT_DRIFT' USING ERRCODE='23514'; END IF;
  FOR v_component IN SELECT value FROM jsonb_array_elements(v_recipe->'components') AS t(value) LOOP
    IF jsonb_typeof(v_component->'perPortionBaseUnits')<>'string'
      OR (v_component->>'perPortionBaseUnits') !~ '^[1-9][0-9]{0,9}
   FROM public.restaurant_preparation_portions pi
   WHERE pi.shop_id=p_shop AND pi.ticket_id=p_ticket AND pi.ticket_item_id=v_item_id;
  IF v_old<0 OR v_old+v_portions>v_max
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PORTION_OVERFLOW' USING ERRCODE='23514'; END IF;
 END LOOP;
 -- Independently reconcile the KOT's pre-aggregated requirement against
 -- all original published recipe components (not only today's partial amount).
 IF jsonb_typeof(v_source->'ingredientTotals')<>'array'
   OR jsonb_array_length(v_source->'ingredientTotals') NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_AGGREGATE_SCOPE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_total_count FROM (
   SELECT (comp.value->>'ingredientProductId') AS product_id,
          comp.value->>'unitCode' AS unit_code
   FROM jsonb_array_elements(v_source->'recipes') rec(value)
   CROSS JOIN LATERAL jsonb_array_elements(rec.value->'components') comp(value)
   GROUP BY 1,2
 ) totals;
 IF v_total_count<>jsonb_array_length(v_source->'ingredientTotals')
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_AGGREGATE_COUNT_DRIFT' USING ERRCODE='23514'; END IF;
 FOR v_aggregate IN
  SELECT comp.value->>'ingredientProductId' AS product_id,
         comp.value->>'unitCode' AS unit_code,
         sum((comp.value->>'requiredBaseUnits')::numeric) AS required
   FROM jsonb_array_elements(v_source->'recipes') rec(value)
   CROSS JOIN LATERAL jsonb_array_elements(rec.value->'components') comp(value)
   GROUP BY 1,2
 LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_source->'ingredientTotals') total(value)
    WHERE total.value->>'productId'=v_aggregate.product_id
      AND total.value->>'unitCode'=v_aggregate.unit_code
      AND total.value->>'requiredBaseUnits'=v_aggregate.required::bigint::text)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_AGGREGATE_DRIFT' USING ERRCODE='23514'; END IF;
 END LOOP;
 v_batch:=gen_random_uuid();
 INSERT INTO public.restaurant_preparation_batches
  (shop_id,id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,
   original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by)
 VALUES(p_shop,v_batch,p_ticket,v_kot.id,p_location,p_request_key,
  v_kot.snapshot_sha256,v_kot.snapshot_json#>>'{ingredientEvidence,sha256}',
  v_fingerprint,p_actor);
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value) LOOP
  v_item_id:=(v_item->>'ticketItemId')::uuid;
  SELECT value INTO v_recipe FROM jsonb_array_elements(v_source->'recipes') AS t(value)
    WHERE value->>'ticketItemId'=v_item_id::text;
  INSERT INTO public.restaurant_preparation_portions
    (shop_id,batch_id,ticket_id,ticket_item_id,newly_prepared_portions,original_kot_portions,original_recipe_sha256)
  VALUES(p_shop,v_batch,p_ticket,v_item_id,(v_item->>'portions')::integer,
    (v_recipe->>'portions')::integer,v_recipe->>'recipeSha256');
 END LOOP;
 v_lines:=0;
 -- Original immutable recipe components, never the mutable latest recipe.
 -- One canonical product lock at a time in UUID order prevents cost/stock races.
 FOR v_need IN
   SELECT (part.value->>'ingredientProductId')::uuid AS product_id,
       part.value->>'unitCode' AS unit_code,
       sum((part.value->>'perPortionBaseUnits')::numeric*(req.value->>'portions')::numeric)::numeric AS required
   FROM jsonb_array_elements(p_items) req(value)
   JOIN LATERAL jsonb_array_elements(v_source->'recipes') rec(value)
      ON rec.value->>'ticketItemId'=req.value->>'ticketItemId'
   CROSS JOIN LATERAL jsonb_array_elements(rec.value->'components') part(value)
   GROUP BY 1,2 ORDER BY 1,2
 LOOP
  v_lines:=v_lines+1;
  IF v_lines>100 OR v_need.required<1 OR v_need.required>1000000000
      OR v_need.required<>trunc(v_need.required)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_INGREDIENT_BOUNDS' USING ERRCODE='23514'; END IF;
  v_required:=v_need.required::bigint;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO v_product
   FROM public.catalog_products WHERE shop_id=p_shop AND id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM v_need.unit_code
     OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
        WHERE pc.shop_id=p_shop AND pc.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.catalog_product_variants cv
        WHERE cv.shop_id=p_shop AND cv.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_pack_allocations pa
        WHERE pa.shop_id=p_shop AND pa.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_bundle_components bc
        WHERE bc.shop_id=p_shop AND bc.product_id=v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PRODUCT_INELIGIBLE' USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO v_location
    FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location
      AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_required
      OR v_product.stock_on_hand-v_product.reserved_pieces<v_required
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_SHORTAGE' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(physical_base),0),coalesce(sum(reserved_base),0)
    INTO v_global_physical,v_global_reserved FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0)
    INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  IF v_global_physical+v_transit<>v_product.stock_on_hand OR
     v_global_reserved<>v_product.reserved_pieces OR
     v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_CONSERVATION_DRIFT' USING ERRCODE='23514'; END IF;
  SELECT * INTO v_val FROM public.cogs_product_valuations
    WHERE shop_id=p_shop AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_val.on_hand_base<>v_product.stock_on_hand OR v_val.unknown_base<>0
    OR v_val.known_asset_minor IS NULL OR v_val.on_hand_base<=0
    OR NOT public.restaurant_ingredient_source_verified(p_shop,v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_ORIGINAL_COST_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_minor:=floor((2::numeric*v_val.known_asset_minor*v_required+v_val.on_hand_base)
      /(2::numeric*v_val.on_hand_base))::bigint;
  v_movement:=gen_random_uuid();
  INSERT INTO public.restaurant_preparation_intents
     (shop_id,batch_id,product_id,source_location_id,stock_movement_id,required_base_units)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_movement,v_required);
  UPDATE public.location_stock SET physical_base=physical_base-v_required,revision=revision+1
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_need.product_id
       AND revision=v_location.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.location_stock_events
    (shop_id,location_id,product_id,source_kind,source_id,
     before_physical_base,delta_physical_base,after_physical_base,
     before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,p_location,v_need.product_id,'ADJUST',v_movement,
    v_location.physical_base,-v_required,v_location.physical_base-v_required,
    v_location.reserved_base,0,v_location.reserved_base,p_actor);
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_required,updated_at=now()
    WHERE shop_id=p_shop AND id=v_need.product_id
      AND stock_on_hand-reserved_pieces>=v_required;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_GLOBAL_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.stock_movements
    (id,shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
  VALUES(v_movement,p_shop,v_need.product_id,p_actor,'OUT',-v_required,
    v_product.stock_on_hand,v_product.stock_on_hand-v_required,
    'Restaurant prepared KOT '||p_ticket::text,p_location);
  SELECT e.id,e.cost_minor,e.unknown_reason,e.source_evidence,e.asset_before,e.asset_after,
      e.on_hand_before,e.on_hand_after INTO v_cost
    FROM public.cogs_stock_events e
    WHERE e.shop_id=p_shop AND e.stock_movement_id=v_movement;
  IF NOT FOUND OR v_cost.cost_minor IS DISTINCT FROM v_cost_minor
     OR v_cost.unknown_reason IS NOT NULL OR v_cost.asset_before<>v_val.known_asset_minor
     OR v_cost.asset_after<>v_val.known_asset_minor-v_cost_minor
     OR v_cost.on_hand_before<>v_val.on_hand_base
     OR v_cost.on_hand_after<>v_val.on_hand_base-v_required
     OR jsonb_typeof(v_cost.source_evidence)<>'array'
     OR jsonb_array_length(v_cost.source_evidence) NOT BETWEEN 1 AND 500
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COGS_POSTING_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_sha:=encode(sha256(convert_to(v_cost.source_evidence::text,'UTF8')),'hex');
  INSERT INTO public.restaurant_preparation_ingredients
    (shop_id,batch_id,product_id,source_location_id,unit_code,consumed_base_units,
     stock_movement_id,cogs_stock_event_id,verified_cost_minor,original_cost_source_digest)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_need.unit_code,v_required,
   v_movement,v_cost.id,v_cost_minor,v_cost_sha);
  v_total:=v_total+v_cost_minor;
  IF v_total>9007199254740991 THEN
    RAISE EXCEPTION 'RESTAURANT_PREPARED_COST_LIMIT' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF v_lines<1 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_EMPTY_SOURCE' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT v_batch,false,v_total::bigint;
END $rest_prepared$;
REVOKE ALL ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb) TO ozzyl_app;

      OR (v_component->>'requiredBaseUnits') !~ '^[1-9][0-9]{0,9}
   FROM public.restaurant_preparation_portions pi
   WHERE pi.shop_id=p_shop AND pi.ticket_id=p_ticket AND pi.ticket_item_id=v_item_id;
  IF v_old<0 OR v_old+v_portions>v_max
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PORTION_OVERFLOW' USING ERRCODE='23514'; END IF;
 END LOOP;
 v_batch:=gen_random_uuid();
 INSERT INTO public.restaurant_preparation_batches
  (shop_id,id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,
   original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by)
 VALUES(p_shop,v_batch,p_ticket,v_kot.id,p_location,p_request_key,
  v_kot.snapshot_sha256,v_kot.snapshot_json#>>'{ingredientEvidence,sha256}',
  v_fingerprint,p_actor);
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value) LOOP
  v_item_id:=(v_item->>'ticketItemId')::uuid;
  SELECT value INTO v_recipe FROM jsonb_array_elements(v_source->'recipes') AS t(value)
    WHERE value->>'ticketItemId'=v_item_id::text;
  INSERT INTO public.restaurant_preparation_portions
    (shop_id,batch_id,ticket_id,ticket_item_id,newly_prepared_portions,original_kot_portions,original_recipe_sha256)
  VALUES(p_shop,v_batch,p_ticket,v_item_id,(v_item->>'portions')::integer,
    (v_recipe->>'portions')::integer,v_recipe->>'recipeSha256');
 END LOOP;
 v_lines:=0;
 -- Original immutable recipe components, never the mutable latest recipe.
 -- One canonical product lock at a time in UUID order prevents cost/stock races.
 FOR v_need IN
   SELECT (part.value->>'ingredientProductId')::uuid AS product_id,
       part.value->>'unitCode' AS unit_code,
       sum((part.value->>'perPortionBaseUnits')::numeric*(req.value->>'portions')::numeric)::numeric AS required
   FROM jsonb_array_elements(p_items) req(value)
   JOIN LATERAL jsonb_array_elements(v_source->'recipes') rec(value)
      ON rec.value->>'ticketItemId'=req.value->>'ticketItemId'
   CROSS JOIN LATERAL jsonb_array_elements(rec.value->'components') part(value)
   GROUP BY 1,2 ORDER BY 1,2
 LOOP
  v_lines:=v_lines+1;
  IF v_lines>100 OR v_need.required<1 OR v_need.required>1000000000
      OR v_need.required<>trunc(v_need.required)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_INGREDIENT_BOUNDS' USING ERRCODE='23514'; END IF;
  v_required:=v_need.required::bigint;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO v_product
   FROM public.catalog_products WHERE shop_id=p_shop AND id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM v_need.unit_code
     OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
        WHERE pc.shop_id=p_shop AND pc.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.catalog_product_variants cv
        WHERE cv.shop_id=p_shop AND cv.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_pack_allocations pa
        WHERE pa.shop_id=p_shop AND pa.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_bundle_components bc
        WHERE bc.shop_id=p_shop AND bc.product_id=v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PRODUCT_INELIGIBLE' USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO v_location
    FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location
      AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_required
      OR v_product.stock_on_hand-v_product.reserved_pieces<v_required
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_SHORTAGE' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(physical_base),0),coalesce(sum(reserved_base),0)
    INTO v_global_physical,v_global_reserved FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0)
    INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  IF v_global_physical+v_transit<>v_product.stock_on_hand OR
     v_global_reserved<>v_product.reserved_pieces OR
     v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_CONSERVATION_DRIFT' USING ERRCODE='23514'; END IF;
  SELECT * INTO v_val FROM public.cogs_product_valuations
    WHERE shop_id=p_shop AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_val.on_hand_base<>v_product.stock_on_hand OR v_val.unknown_base<>0
    OR v_val.known_asset_minor IS NULL OR v_val.on_hand_base<=0
    OR NOT public.restaurant_ingredient_source_verified(p_shop,v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_ORIGINAL_COST_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_minor:=floor((2::numeric*v_val.known_asset_minor*v_required+v_val.on_hand_base)
      /(2::numeric*v_val.on_hand_base))::bigint;
  v_movement:=gen_random_uuid();
  INSERT INTO public.restaurant_preparation_intents
     (shop_id,batch_id,product_id,source_location_id,stock_movement_id,required_base_units)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_movement,v_required);
  UPDATE public.location_stock SET physical_base=physical_base-v_required,revision=revision+1
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_need.product_id
       AND revision=v_location.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.location_stock_events
    (shop_id,location_id,product_id,source_kind,source_id,
     before_physical_base,delta_physical_base,after_physical_base,
     before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,p_location,v_need.product_id,'ADJUST',v_movement,
    v_location.physical_base,-v_required,v_location.physical_base-v_required,
    v_location.reserved_base,0,v_location.reserved_base,p_actor);
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_required,updated_at=now()
    WHERE shop_id=p_shop AND id=v_need.product_id
      AND stock_on_hand-reserved_pieces>=v_required;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_GLOBAL_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.stock_movements
    (id,shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
  VALUES(v_movement,p_shop,v_need.product_id,p_actor,'OUT',-v_required,
    v_product.stock_on_hand,v_product.stock_on_hand-v_required,
    'Restaurant prepared KOT '||p_ticket::text,p_location);
  SELECT e.id,e.cost_minor,e.unknown_reason,e.source_evidence,e.asset_before,e.asset_after,
      e.on_hand_before,e.on_hand_after INTO v_cost
    FROM public.cogs_stock_events e
    WHERE e.shop_id=p_shop AND e.stock_movement_id=v_movement;
  IF NOT FOUND OR v_cost.cost_minor IS DISTINCT FROM v_cost_minor
     OR v_cost.unknown_reason IS NOT NULL OR v_cost.asset_before<>v_val.known_asset_minor
     OR v_cost.asset_after<>v_val.known_asset_minor-v_cost_minor
     OR v_cost.on_hand_before<>v_val.on_hand_base
     OR v_cost.on_hand_after<>v_val.on_hand_base-v_required
     OR jsonb_typeof(v_cost.source_evidence)<>'array'
     OR jsonb_array_length(v_cost.source_evidence) NOT BETWEEN 1 AND 500
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COGS_POSTING_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_sha:=encode(sha256(convert_to(v_cost.source_evidence::text,'UTF8')),'hex');
  INSERT INTO public.restaurant_preparation_ingredients
    (shop_id,batch_id,product_id,source_location_id,unit_code,consumed_base_units,
     stock_movement_id,cogs_stock_event_id,verified_cost_minor,original_cost_source_digest)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_need.unit_code,v_required,
   v_movement,v_cost.id,v_cost_minor,v_cost_sha);
  v_total:=v_total+v_cost_minor;
  IF v_total>9007199254740991 THEN
    RAISE EXCEPTION 'RESTAURANT_PREPARED_COST_LIMIT' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF v_lines<1 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_EMPTY_SOURCE' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT v_batch,false,v_total::bigint;
END $rest_prepared$;
REVOKE ALL ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb) TO ozzyl_app;

      OR ((v_component->>'perPortionBaseUnits')::numeric*v_max)::text
            IS DISTINCT FROM v_component->>'requiredBaseUnits'
      OR NOT EXISTS(SELECT 1 FROM public.restaurant_recipe_components c
        WHERE c.shop_id=p_shop AND c.menu_product_id=v_menu
          AND c.recipe_version=v_recipe_version
          AND c.ingredient_product_id=(v_component->>'ingredientProductId')::uuid
          AND c.unit_code=v_component->>'unitCode'
          AND c.base_units_per_portion=(v_component->>'perPortionBaseUnits')::bigint)
    THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COMPONENT_DRIFT' USING ERRCODE='23514'; END IF;
  END LOOP;
  SELECT COALESCE(sum(pi.newly_prepared_portions),0) INTO v_old
   FROM public.restaurant_preparation_portions pi
   WHERE pi.shop_id=p_shop AND pi.ticket_id=p_ticket AND pi.ticket_item_id=v_item_id;
  IF v_old<0 OR v_old+v_portions>v_max
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PORTION_OVERFLOW' USING ERRCODE='23514'; END IF;
 END LOOP;
 v_batch:=gen_random_uuid();
 INSERT INTO public.restaurant_preparation_batches
  (shop_id,id,ticket_id,kitchen_dispatch_id,source_location_id,request_key,
   original_kot_sha256,ingredient_evidence_sha256,batch_fingerprint,prepared_by)
 VALUES(p_shop,v_batch,p_ticket,v_kot.id,p_location,p_request_key,
  v_kot.snapshot_sha256,v_kot.snapshot_json#>>'{ingredientEvidence,sha256}',
  v_fingerprint,p_actor);
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value) LOOP
  v_item_id:=(v_item->>'ticketItemId')::uuid;
  SELECT value INTO v_recipe FROM jsonb_array_elements(v_source->'recipes') AS t(value)
    WHERE value->>'ticketItemId'=v_item_id::text;
  INSERT INTO public.restaurant_preparation_portions
    (shop_id,batch_id,ticket_id,ticket_item_id,newly_prepared_portions,original_kot_portions,original_recipe_sha256)
  VALUES(p_shop,v_batch,p_ticket,v_item_id,(v_item->>'portions')::integer,
    (v_recipe->>'portions')::integer,v_recipe->>'recipeSha256');
 END LOOP;
 v_lines:=0;
 -- Original immutable recipe components, never the mutable latest recipe.
 -- One canonical product lock at a time in UUID order prevents cost/stock races.
 FOR v_need IN
   SELECT (part.value->>'ingredientProductId')::uuid AS product_id,
       part.value->>'unitCode' AS unit_code,
       sum((part.value->>'perPortionBaseUnits')::numeric*(req.value->>'portions')::numeric)::numeric AS required
   FROM jsonb_array_elements(p_items) req(value)
   JOIN LATERAL jsonb_array_elements(v_source->'recipes') rec(value)
      ON rec.value->>'ticketItemId'=req.value->>'ticketItemId'
   CROSS JOIN LATERAL jsonb_array_elements(rec.value->'components') part(value)
   GROUP BY 1,2 ORDER BY 1,2
 LOOP
  v_lines:=v_lines+1;
  IF v_lines>100 OR v_need.required<1 OR v_need.required>1000000000
      OR v_need.required<>trunc(v_need.required)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_INGREDIENT_BOUNDS' USING ERRCODE='23514'; END IF;
  v_required:=v_need.required::bigint;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO v_product
   FROM public.catalog_products WHERE shop_id=p_shop AND id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM v_need.unit_code
     OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
        WHERE pc.shop_id=p_shop AND pc.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.catalog_product_variants cv
        WHERE cv.shop_id=p_shop AND cv.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_pack_allocations pa
        WHERE pa.shop_id=p_shop AND pa.product_id=v_need.product_id)
     OR EXISTS(SELECT 1 FROM public.product_bundle_components bc
        WHERE bc.shop_id=p_shop AND bc.product_id=v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_PRODUCT_INELIGIBLE' USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO v_location
    FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location
      AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_required
      OR v_product.stock_on_hand-v_product.reserved_pieces<v_required
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_SHORTAGE' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(physical_base),0),coalesce(sum(reserved_base),0)
    INTO v_global_physical,v_global_reserved FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0)
    INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_need.product_id;
  SELECT coalesce(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_need.product_id;
  IF v_global_physical+v_transit<>v_product.stock_on_hand OR
     v_global_reserved<>v_product.reserved_pieces OR
     v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_CONSERVATION_DRIFT' USING ERRCODE='23514'; END IF;
  SELECT * INTO v_val FROM public.cogs_product_valuations
    WHERE shop_id=p_shop AND product_id=v_need.product_id FOR UPDATE;
  IF NOT FOUND OR v_val.on_hand_base<>v_product.stock_on_hand OR v_val.unknown_base<>0
    OR v_val.known_asset_minor IS NULL OR v_val.on_hand_base<=0
    OR NOT public.restaurant_ingredient_source_verified(p_shop,v_need.product_id)
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_ORIGINAL_COST_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_minor:=floor((2::numeric*v_val.known_asset_minor*v_required+v_val.on_hand_base)
      /(2::numeric*v_val.on_hand_base))::bigint;
  v_movement:=gen_random_uuid();
  INSERT INTO public.restaurant_preparation_intents
     (shop_id,batch_id,product_id,source_location_id,stock_movement_id,required_base_units)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_movement,v_required);
  UPDATE public.location_stock SET physical_base=physical_base-v_required,revision=revision+1
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_need.product_id
       AND revision=v_location.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_LOCATION_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.location_stock_events
    (shop_id,location_id,product_id,source_kind,source_id,
     before_physical_base,delta_physical_base,after_physical_base,
     before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,p_location,v_need.product_id,'ADJUST',v_movement,
    v_location.physical_base,-v_required,v_location.physical_base-v_required,
    v_location.reserved_base,0,v_location.reserved_base,p_actor);
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_required,updated_at=now()
    WHERE shop_id=p_shop AND id=v_need.product_id
      AND stock_on_hand-reserved_pieces>=v_required;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_GLOBAL_RACE' USING ERRCODE='40001'; END IF;
  INSERT INTO public.stock_movements
    (id,shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
  VALUES(v_movement,p_shop,v_need.product_id,p_actor,'OUT',-v_required,
    v_product.stock_on_hand,v_product.stock_on_hand-v_required,
    'Restaurant prepared KOT '||p_ticket::text,p_location);
  SELECT e.id,e.cost_minor,e.unknown_reason,e.source_evidence,e.asset_before,e.asset_after,
      e.on_hand_before,e.on_hand_after INTO v_cost
    FROM public.cogs_stock_events e
    WHERE e.shop_id=p_shop AND e.stock_movement_id=v_movement;
  IF NOT FOUND OR v_cost.cost_minor IS DISTINCT FROM v_cost_minor
     OR v_cost.unknown_reason IS NOT NULL OR v_cost.asset_before<>v_val.known_asset_minor
     OR v_cost.asset_after<>v_val.known_asset_minor-v_cost_minor
     OR v_cost.on_hand_before<>v_val.on_hand_base
     OR v_cost.on_hand_after<>v_val.on_hand_base-v_required
     OR jsonb_typeof(v_cost.source_evidence)<>'array'
     OR jsonb_array_length(v_cost.source_evidence) NOT BETWEEN 1 AND 500
  THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_COGS_POSTING_UNVERIFIED' USING ERRCODE='23514'; END IF;
  v_cost_sha:=encode(sha256(convert_to(v_cost.source_evidence::text,'UTF8')),'hex');
  INSERT INTO public.restaurant_preparation_ingredients
    (shop_id,batch_id,product_id,source_location_id,unit_code,consumed_base_units,
     stock_movement_id,cogs_stock_event_id,verified_cost_minor,original_cost_source_digest)
  VALUES(p_shop,v_batch,v_need.product_id,p_location,v_need.unit_code,v_required,
   v_movement,v_cost.id,v_cost_minor,v_cost_sha);
  v_total:=v_total+v_cost_minor;
  IF v_total>9007199254740991 THEN
    RAISE EXCEPTION 'RESTAURANT_PREPARED_COST_LIMIT' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF v_lines<1 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_EMPTY_SOURCE' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT v_batch,false,v_total::bigint;
END $rest_prepared$;
REVOKE ALL ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_post_prepared_ingredients(uuid,uuid,uuid,uuid,text,bigint,text,jsonb) TO ozzyl_app;
