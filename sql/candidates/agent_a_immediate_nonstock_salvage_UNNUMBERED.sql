-- QA-only successor to #90 and exact Agent C original WAC successors.
-- Reuse the same recovery event and original stock movement/valuation writer.
-- Immediate refund recovery is a later physical RETURN, not another financial refund.
ALTER TABLE public.stock_movements DROP CONSTRAINT stock_movements_check1,
 ADD CONSTRAINT stock_nonstock_salvage_shape CHECK(nonstock_salvage_event_id IS NULL OR (kind='RETURN' AND delta_pieces=1 AND order_return_id IS NULL AND invoice_line_id IS NOT NULL AND location_id IS NOT NULL)),
 DROP CONSTRAINT stock_order_return_evidence,
 ADD CONSTRAINT stock_order_return_evidence CHECK((kind='RETURN')=((order_return_id IS NOT NULL OR order_partial_return_id IS NOT NULL OR nonstock_salvage_event_id IS NOT NULL) AND NOT (order_return_id IS NOT NULL AND order_partial_return_id IS NOT NULL)));

CREATE FUNCTION public.g16_immediate_salvage_pending(p_shop uuid,p_unit uuid,p_origin uuid,p_source uuid,p_dest uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(SELECT 1 FROM public.electronics_serial_units u
 JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id AND e.id=p_origin AND e.unit_id=u.id AND e.event_type='RETURNED' AND e.invoice_line_id=u.invoice_line_id AND e.handover_line_id IS NULL AND e.order_partial_return_id IS NULL AND e.order_return_id IS NULL
 JOIN public.invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id AND l.product_id=u.product_id AND l.source_location_id=p_dest
 JOIN public.invoices inv ON inv.shop_id=l.shop_id AND inv.id=l.invoice_id AND NOT inv.tracked_order AND inv.status='REFUNDED'
 JOIN public.g16_immediate_refund_lines q ON q.shop_id=l.shop_id AND q.invoice_line_id=l.id AND q.location_id=p_dest AND q.actor_user_id=e.actor_user_id
 JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id AND r.invoice_id=inv.id AND r.actor_user_id=q.actor_user_id AND r.partial_return_id IS NULL
 JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND u.id=ANY(g.unit_ids) AND g.location_id=p_dest AND g.source_kind='SALE'
 JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id AND m.box_id IS NULL AND m.location_id=p_dest
 JOIN public.electronics_serial_events h ON h.shop_id=e.shop_id AND h.unit_id=e.unit_id AND h.nonstock_origin_event_id=e.id AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=p_source
 JOIN public.electronics_serial_events i ON i.shop_id=e.shop_id AND i.unit_id=e.unit_id AND i.nonstock_origin_event_id=e.id AND i.event_type='NONSTOCK_SALVAGE_INSPECTED' AND i.nonstock_location_id=p_source
 JOIN public.electronics_serial_pack_events pe ON pe.shop_id=u.shop_id AND pe.id=m.last_event_id AND pe.kind='NONSTOCK_OPEN' AND pe.product_id=u.product_id AND u.id=ANY(pe.affected_unit_ids)
 JOIN public.inventory_locations src ON src.shop_id=e.shop_id AND src.id=p_source AND src.active AND src.kind='QUARANTINE'
 JOIN public.inventory_locations dst ON dst.shop_id=e.shop_id AND dst.id=p_dest AND dst.active AND dst.kind='SALEABLE' AND dst.branch_id IS NOT DISTINCT FROM src.branch_id
 WHERE u.shop_id=p_shop AND u.id=p_unit AND u.state='RETURN_NONSTOCK' AND u.handover_line_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=p_dest
 AND public.g16_immediate_damaged_refund_member(p_shop,l.id,u.id,false)
 AND pe.before_state->>'rootId'=g.container_id::text AND pe.before_state->>'quarantineLocationId'=p_source::text
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(pe.before_state->'members') x WHERE x->>'unitId'=u.id::text AND x->>'originalReturnEventId'=e.id::text AND x->>'holdEventId'=h.id::text)
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events d WHERE d.shop_id=e.shop_id AND d.unit_id=e.unit_id AND d.nonstock_origin_event_id=e.id AND d.event_type IN('NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_REJECTED','NONSTOCK_SALVAGED'))
 );
$proof$;
ALTER FUNCTION public.g16_immediate_salvage_pending(uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_immediate_salvage_pending(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE OR REPLACE FUNCTION public.g16_tracked_salvage_pending(p_shop uuid,p_unit uuid,p_origin uuid,p_source uuid,p_dest uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(
  SELECT 1 FROM public.electronics_serial_units u
  JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id AND e.id=p_origin AND e.unit_id=u.id AND e.event_type='RETURNED' AND e.invoice_line_id=u.invoice_line_id AND e.handover_line_id=u.handover_line_id
  JOIN public.invoice_order_partial_return_lines a ON a.shop_id=e.shop_id AND a.partial_return_id=e.order_partial_return_id AND a.invoice_line_id=e.invoice_line_id
  JOIN public.electronics_serial_partial_return_units q ON q.shop_id=a.shop_id AND q.partial_return_id=a.partial_return_id AND q.invoice_line_id=a.invoice_line_id AND q.unit_id=u.id AND q.action='RECEIVED' AND q.handover_line_id=u.handover_line_id AND q.actor_user_id=e.actor_user_id
  JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id AND l.product_id=u.product_id AND l.source_location_id=p_dest
  JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id AND m.box_id IS NULL AND m.location_id=p_dest
  JOIN public.electronics_serial_events h ON h.shop_id=e.shop_id AND h.unit_id=u.id AND h.nonstock_origin_event_id=e.id AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=p_source
  JOIN public.electronics_serial_events i ON i.shop_id=e.shop_id AND i.unit_id=u.id AND i.nonstock_origin_event_id=e.id AND i.event_type='NONSTOCK_SALVAGE_INSPECTED' AND i.nonstock_location_id=p_source
  JOIN public.inventory_locations src ON src.shop_id=e.shop_id AND src.id=p_source AND src.active AND src.kind='QUARANTINE'
  JOIN public.inventory_locations dst ON dst.shop_id=e.shop_id AND dst.id=p_dest AND dst.active AND dst.kind='SALEABLE' AND dst.branch_id IS NOT DISTINCT FROM src.branch_id
  WHERE u.shop_id=p_shop AND u.id=p_unit AND u.state='RETURN_NONSTOCK' AND u.custody_phase IN('ORIGIN','AT_LOCATION')
  AND coalesce(u.custody_location_id,m.location_id)=p_dest AND a.inspected AND ((NOT a.restockable AND a.restocked_pieces=0) OR u.id=ANY(a.damaged_unit_ids))
  AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_events pe JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=pe.shop_id AND g.container_id=q.container_id AND g.invoice_line_id=q.invoice_line_id
    WHERE pe.shop_id=u.shop_id AND pe.id=m.last_event_id AND pe.kind='NONSTOCK_OPEN' AND pe.product_id=u.product_id
    AND u.id=ANY(pe.affected_unit_ids) AND u.id=ANY(g.unit_ids) AND pe.before_state->>'rootId'=q.container_id::text AND pe.before_state->>'quarantineLocationId'=p_source::text
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(pe.before_state->'members') x WHERE x->>'unitId'=u.id::text AND x->>'originalReturnEventId'=e.id::text AND x->>'holdEventId'=h.id::text)))
  AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events d WHERE d.shop_id=e.shop_id AND d.unit_id=u.id AND d.nonstock_origin_event_id=e.id AND d.event_type IN('NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_REJECTED','NONSTOCK_SALVAGED'))
  AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=u.shop_id AND s.invoice_line_id=l.id AND s.handover_line_id=u.handover_line_id AND s.product_id=u.product_id AND s.location_id=p_dest AND s.kind='SALE' AND s.delta_pieces<0)
 ) OR public.g16_immediate_salvage_pending(p_shop,p_unit,p_origin,p_source,p_dest);
$proof$;

CREATE OR REPLACE FUNCTION public.g16_tracked_salvage_transition_proven(p_shop uuid,p_unit uuid,p_line uuid,p_handover uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(SELECT 1 FROM public.electronics_serial_events e
 JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id AND o.event_type='RETURNED'
 JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.nonstock_salvage_event_id=e.id AND m.invoice_line_id=o.invoice_line_id AND m.order_partial_return_id IS NOT DISTINCT FROM o.order_partial_return_id
 JOIN public.location_stock_events le ON le.shop_id=m.shop_id AND le.source_kind='RETURN' AND le.source_id=m.id AND le.location_id=m.location_id AND le.product_id=m.product_id
 JOIN public.cogs_stock_events co ON co.shop_id=m.shop_id AND co.stock_movement_id=m.id AND co.product_id=m.product_id AND co.kind='RETURN'
 WHERE e.shop_id=p_shop AND e.unit_id=p_unit AND e.invoice_line_id=p_line AND e.handover_line_id IS NOT DISTINCT FROM p_handover
 AND e.event_type='NONSTOCK_SALVAGED' AND e.nonstock_destination_id=m.location_id
 AND e.actor_user_id=m.actor_user_id AND e.actor_user_id=le.actor_user_id
 AND e.xmin::text=pg_current_xact_id()::text AND m.xmin::text=pg_current_xact_id()::text AND le.xmin::text=pg_current_xact_id()::text -- Original COGS trigger uses a protected exception subtransaction; FK to the new movement is the same-tx proof.
 
 AND le.delta_physical_base=1 AND le.delta_reserved_base=0 AND m.delta_pieces=1 AND m.kind='RETURN'
 AND co.cost_minor IS NOT NULL AND co.cost_minor>=0 AND co.unknown_reason IS NULL AND co.unknown_before=0 AND co.unknown_after=0 AND co.asset_after-co.asset_before=co.cost_minor
 AND jsonb_array_length(co.source_evidence)>0);
$proof$;

CREATE OR REPLACE FUNCTION public.g16_tracked_salvage_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type='NONSTOCK_SALVAGED' THEN
 IF (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR NOT public.g16_tracked_salvage_pending(NEW.shop_id,NEW.unit_id,NEW.nonstock_origin_event_id,NEW.nonstock_location_id,NEW.nonstock_destination_id)
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events o WHERE o.shop_id=NEW.shop_id AND o.id=NEW.nonstock_origin_event_id AND o.unit_id=NEW.unit_id AND o.invoice_line_id=NEW.invoice_line_id AND o.handover_line_id IS NOT DISTINCT FROM NEW.handover_line_id))
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $g$;

CREATE OR REPLACE FUNCTION public.g16_tracked_salvage_movement_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.nonstock_salvage_event_id IS NOT NULL AND (
  current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id
   JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id AND u.state='RETURN_NONSTOCK'
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_salvage_event_id AND e.event_type='NONSTOCK_SALVAGED'
    AND e.xmin::text=pg_current_xact_id()::text AND e.actor_user_id=NEW.actor_user_id AND e.nonstock_destination_id=NEW.location_id
    AND u.product_id=NEW.product_id AND o.invoice_line_id=NEW.invoice_line_id AND o.order_partial_return_id IS NOT DISTINCT FROM NEW.order_partial_return_id
    AND NEW.delta_pieces=1 AND NEW.after_pieces=NEW.before_pieces+1))
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_MOVEMENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;

CREATE OR REPLACE FUNCTION public.g16_restore_nonstock_tracked_serial(p_shop uuid,p_unit uuid,p_origin uuid,p_source uuid,p_dest uuid,p_actor uuid,p_session text,p_epoch bigint,p_serial text,p_reference text,p_note text,p_confirmed boolean)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $recover$
DECLARE orig record; prod record; shelf record; location_src record; location_dst record; serial_row record; eid uuid:=gen_random_uuid(); mid uuid; cost bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid OR p_confirmed IS DISTINCT FROM true OR p_source=p_dest
 OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 120 OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT o.*,l.invoice_id,l.product_id INTO orig FROM public.electronics_serial_events o JOIN public.invoice_lines l ON l.shop_id=o.shop_id AND l.id=o.invoice_line_id
 WHERE o.shop_id=p_shop AND o.id=p_origin AND o.unit_id=p_unit AND o.event_type='RETURNED' AND ((o.order_partial_return_id IS NOT NULL AND o.handover_line_id IS NOT NULL) OR (o.order_partial_return_id IS NULL AND o.handover_line_id IS NULL AND o.order_return_id IS NULL)) AND l.source_location_id=p_dest;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_ORIGINAL_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.invoices WHERE shop_id=p_shop AND id=orig.invoice_id AND (tracked_order=(orig.order_partial_return_id IS NOT NULL)) AND (tracked_order OR status='REFUNDED') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_ORIGINAL_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO prod FROM public.catalog_products WHERE shop_id=p_shop AND id=orig.product_id AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND OR prod.stock_on_hand>=1000000000 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=orig.product_id)
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest) ORDER BY id FOR SHARE;
 SELECT * INTO location_src FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_source AND active AND kind='QUARANTINE';
 SELECT * INTO location_dst FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_dest AND active AND kind='SALEABLE';
 IF location_src.id IS NULL OR location_dst.id IS NULL OR location_src.branch_id IS DISTINCT FROM location_dst.branch_id OR location_dst.branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_DESTINATION_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,location_dst.branch_id,p_actor,'OWNER');
 SELECT id,serial_key INTO serial_row FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR serial_row.serial_key IS DISTINCT FROM upper(btrim(p_serial)) OR NOT public.g16_tracked_salvage_pending(p_shop,p_unit,p_origin,p_source,p_dest)
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO shelf FROM public.location_stock WHERE shop_id=p_shop AND product_id=prod.id AND location_id=p_dest FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_STOCK_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,prod.id);
 -- Original event stream and original 055 RETURN writer compute actual historical
 -- cumulative line WAC. Refuse to commit if missing/unknown, never guess current cost.
 INSERT INTO public.electronics_serial_events(shop_id,id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,nonstock_origin_event_id,nonstock_location_id,nonstock_reference,nonstock_destination_id)
 VALUES(p_shop,eid,p_unit,'NONSTOCK_SALVAGED',orig.invoice_line_id,orig.handover_line_id,p_actor,btrim(p_note),p_origin,p_source,btrim(p_reference),p_dest);
 UPDATE public.location_stock SET physical_base=physical_base+1,revision=revision+1 WHERE shop_id=p_shop AND product_id=prod.id AND location_id=p_dest;
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand+1,updated_at=now() WHERE shop_id=p_shop AND id=prod.id;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id,nonstock_salvage_event_id)
 VALUES(p_shop,prod.id,p_actor,'RETURN',1,prod.stock_on_hand,prod.stock_on_hand+1,'Inspected nonstock physical recovery; no additional credit',orig.invoice_line_id,orig.order_partial_return_id,p_dest,eid) RETURNING id INTO mid;
 SELECT co.cost_minor INTO cost FROM public.cogs_stock_events co WHERE co.shop_id=p_shop AND co.stock_movement_id=mid AND co.product_id=prod.id AND co.kind='RETURN'
  AND co.cost_minor IS NOT NULL AND co.cost_minor>=0 AND co.unknown_reason IS NULL AND co.unknown_before=0 AND co.unknown_after=0 AND co.asset_after-co.asset_before=co.cost_minor AND jsonb_array_length(co.source_evidence)>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_COST_UNPROVEN' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_dest,prod.id,'RETURN',mid,shelf.physical_base,1,shelf.physical_base+1,shelf.reserved_base,0,shelf.reserved_base,p_actor);
 UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=p_unit;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,prod.id);
 RETURN jsonb_build_object('eventId',eid,'unitId',p_unit,'originalReturnEventId',p_origin,'locationId',p_source,'destinationLocationId',p_dest,'stockMovementId',mid,'action','SALVAGE_RESTORE','globalStockChanged',true,'moneyChanged',false,'restoredBase',1,'recoveredCogsMinor',cost::text);
END $recover$;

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
          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL OR (
            NEW.nonstock_salvage_event_id IS NOT NULL AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
            AND EXISTS(SELECT 1 FROM public.electronics_serial_events e
              JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id AND o.event_type='RETURNED'
              JOIN public.g16_immediate_refund_lines q ON q.shop_id=o.shop_id AND q.invoice_line_id=o.invoice_line_id
              WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_salvage_event_id AND e.event_type='NONSTOCK_SALVAGED'
                AND o.order_partial_return_id IS NULL AND o.handover_line_id IS NULL AND o.order_return_id IS NULL
                AND o.invoice_line_id=NEW.invoice_line_id AND q.location_id=NEW.location_id
                AND e.actor_user_id=NEW.actor_user_id AND e.nonstock_destination_id=NEW.location_id
                AND e.xmin::text=pg_current_xact_id()::text
                AND public.g16_immediate_damaged_refund_member(NEW.shop_id,NEW.invoice_line_id,e.unit_id,false))
          ))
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
            AND m.product_id=NEW.product_id AND (m.kind='RETURN' OR (
              NEW.nonstock_salvage_event_id IS NOT NULL AND NEW.order_partial_return_id IS NULL AND NEW.order_return_id IS NULL
              AND m.kind='REFUND' AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q WHERE q.shop_id=m.shop_id AND q.invoice_line_id=m.invoice_line_id AND q.reversal_movement_id=m.id AND q.sale_movement_id=m.reverses_id)))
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

