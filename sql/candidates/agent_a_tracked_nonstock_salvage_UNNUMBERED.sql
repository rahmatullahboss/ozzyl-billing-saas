-- QA-only: recover individually inspected loose serials from original
-- tracked return to original SALEABLE source. No new credit, refund or cost writer.
-- Read recovering stock separately from original immutable return line.
ALTER TABLE public.electronics_serial_events
 ADD COLUMN nonstock_destination_id uuid,
 ADD FOREIGN KEY(shop_id,nonstock_destination_id) REFERENCES public.inventory_locations(shop_id,id),
 ADD CHECK((nonstock_destination_id IS NOT NULL)=(event_type='NONSTOCK_SALVAGED')),
 DROP CONSTRAINT serial_nonstock_fields,
 ADD CONSTRAINT serial_nonstock_fields CHECK(
   (event_type IN('NONSTOCK_HELD','NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED','NONSTOCK_SALVAGED') AND nonstock_origin_event_id IS NOT NULL
     AND nonstock_location_id IS NOT NULL AND length(btrim(coalesce(nonstock_reference,''))) BETWEEN 5 AND 120
     AND length(btrim(note))>=12 AND invoice_line_id IS NOT NULL)
   OR (event_type NOT IN('NONSTOCK_HELD','NONSTOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED','NONSTOCK_SALVAGED') AND nonstock_origin_event_id IS NULL
     AND nonstock_location_id IS NULL AND nonstock_reference IS NULL)),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED','TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST','QUARANTINE_RELEASED','WARRANTY_REPAIR_RECEIVED','WARRANTY_REPAIR_HANDED_BACK','NONSTOCK_HELD','NONSTOCK_DISPOSED','STOCK_DISPOSED','NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED','NONSTOCK_SALVAGED'));
CREATE UNIQUE INDEX serial_nonstock_salvage_once ON public.electronics_serial_events(shop_id,unit_id,nonstock_origin_event_id) WHERE event_type='NONSTOCK_SALVAGED';
ALTER TABLE public.stock_movements ADD COLUMN nonstock_salvage_event_id uuid,
 ADD FOREIGN KEY(shop_id,nonstock_salvage_event_id) REFERENCES public.electronics_serial_events(shop_id,id),
 ADD CHECK(nonstock_salvage_event_id IS NULL OR (kind='RETURN' AND delta_pieces=1 AND order_partial_return_id IS NOT NULL AND order_return_id IS NULL AND invoice_line_id IS NOT NULL AND location_id IS NOT NULL));
CREATE UNIQUE INDEX stock_nonstock_salvage_once ON public.stock_movements(shop_id,nonstock_salvage_event_id) WHERE nonstock_salvage_event_id IS NOT NULL;
DROP INDEX public.stock_partial_return_line_once;
CREATE UNIQUE INDEX stock_partial_return_line_once ON public.stock_movements(shop_id,order_partial_return_id,invoice_line_id)
 WHERE order_partial_return_id IS NOT NULL AND nonstock_salvage_event_id IS NULL;

-- Exact source/physical opening proof independent of mutable catalog price.
CREATE FUNCTION public.g16_tracked_salvage_pending(p_shop uuid,p_unit uuid,p_origin uuid,p_source uuid,p_dest uuid)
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
 );
$proof$;
ALTER FUNCTION public.g16_tracked_salvage_pending(uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_tracked_salvage_pending(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_tracked_salvage_transition_proven(p_shop uuid,p_unit uuid,p_line uuid,p_handover uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(SELECT 1 FROM public.electronics_serial_events e
 JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id AND o.event_type='RETURNED'
 JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.nonstock_salvage_event_id=e.id AND m.invoice_line_id=o.invoice_line_id AND m.order_partial_return_id=o.order_partial_return_id
 JOIN public.location_stock_events le ON le.shop_id=m.shop_id AND le.source_kind='RETURN' AND le.source_id=m.id AND le.location_id=m.location_id AND le.product_id=m.product_id
 JOIN public.cogs_stock_events co ON co.shop_id=m.shop_id AND co.stock_movement_id=m.id AND co.product_id=m.product_id AND co.kind='RETURN'
 WHERE e.shop_id=p_shop AND e.unit_id=p_unit AND e.invoice_line_id=p_line AND e.handover_line_id=p_handover
 AND e.event_type='NONSTOCK_SALVAGED' AND e.nonstock_destination_id=m.location_id
 AND e.actor_user_id=m.actor_user_id AND e.actor_user_id=le.actor_user_id
 AND e.xmin::text=pg_current_xact_id()::text AND m.xmin::text=pg_current_xact_id()::text AND le.xmin::text=pg_current_xact_id()::text -- Original COGS trigger uses a protected exception subtransaction; FK to the new movement is the same-tx proof.
 
 AND le.delta_physical_base=1 AND le.delta_reserved_base=0 AND m.delta_pieces=1 AND m.kind='RETURN'
 AND co.cost_minor IS NOT NULL AND co.cost_minor>=0 AND co.unknown_reason IS NULL AND co.unknown_before=0 AND co.unknown_after=0 AND co.asset_after-co.asset_before=co.cost_minor
 AND jsonb_array_length(co.source_evidence)>0);
$proof$;
ALTER FUNCTION public.g16_tracked_salvage_transition_proven(uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_tracked_salvage_transition_proven(uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_tracked_salvage_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type='NONSTOCK_SALVAGED' THEN
 IF (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR NOT public.g16_tracked_salvage_pending(NEW.shop_id,NEW.unit_id,NEW.nonstock_origin_event_id,NEW.nonstock_location_id,NEW.nonstock_destination_id)
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events o WHERE o.shop_id=NEW.shop_id AND o.id=NEW.nonstock_origin_event_id AND o.unit_id=NEW.unit_id AND o.invoice_line_id=NEW.invoice_line_id AND o.handover_line_id=NEW.handover_line_id))
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_tracked_salvage_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_tracked_salvage_event_guard BEFORE INSERT ON public.electronics_serial_events FOR EACH ROW EXECUTE FUNCTION public.g16_tracked_salvage_event_guard();

CREATE FUNCTION public.g16_tracked_salvage_movement_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.nonstock_salvage_event_id IS NOT NULL AND (
  current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_events o ON o.shop_id=e.shop_id AND o.id=e.nonstock_origin_event_id AND o.unit_id=e.unit_id
   JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id AND u.state='RETURN_NONSTOCK'
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_salvage_event_id AND e.event_type='NONSTOCK_SALVAGED'
    AND e.xmin::text=pg_current_xact_id()::text AND e.actor_user_id=NEW.actor_user_id AND e.nonstock_destination_id=NEW.location_id
    AND u.product_id=NEW.product_id AND o.invoice_line_id=NEW.invoice_line_id AND o.order_partial_return_id=NEW.order_partial_return_id
    AND NEW.delta_pieces=1 AND NEW.after_pieces=NEW.before_pieces+1))
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_MOVEMENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_tracked_salvage_movement_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_tracked_salvage_movement_guard BEFORE INSERT ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION public.g16_tracked_salvage_movement_guard();

CREATE FUNCTION public.g16_tracked_salvage_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type='NONSTOCK_SALVAGED' AND (NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR NOT public.g16_tracked_salvage_transition_proven(NEW.shop_id,NEW.unit_id,NEW.invoice_line_id,NEW.handover_line_id)
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=NEW.shop_id AND u.id=NEW.unit_id AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL))
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_INCOMPLETE' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $g$;
ALTER FUNCTION public.g16_tracked_salvage_complete() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_tracked_salvage_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_tracked_salvage_complete AFTER INSERT ON public.electronics_serial_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_tracked_salvage_complete();

CREATE OR REPLACE FUNCTION public.electronics_serial_provenance_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF ROW(NEW.id,NEW.shop_id,NEW.product_id,NEW.receipt_line_id,NEW.serial_number,NEW.acquired_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.shop_id,OLD.product_id,OLD.receipt_line_id,OLD.serial_number,OLD.acquired_at)
 THEN RAISE EXCEPTION 'SERIAL_PROVENANCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF NEW.custody_inspection_id IS DISTINCT FROM OLD.custody_inspection_id
   AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
   AND OLD.state='AVAILABLE' AND NEW.state='AVAILABLE'
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
 AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 AND OLD.state='AVAILABLE' AND NEW.state IN('AVAILABLE','TRANSFER_LOST')
 AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='STOCK_DISPOSED' AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.serial_unit_id AND m.product_id=q.product_id
   WHERE q.shop_id=NEW.shop_id AND q.serial_unit_id=NEW.id AND q.action='DISPOSE' AND q.product_id=NEW.product_id
   AND q.source_location_id=OLD.custody_location_id AND q.origin_transfer_event_id=OLD.custody_event_id AND m.box_id IS NULL
   AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
   AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF OLD.state='RETURN_NONSTOCK' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL
  AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' THEN
   IF public.g16_tracked_salvage_transition_proven(NEW.shop_id,NEW.id,OLD.invoice_line_id,OLD.handover_line_id) THEN NEW.changed_at=clock_timestamp();RETURN NEW; END IF;
 END IF;
 IF NOT (
   (OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED','SUPPLIER_RETURNED'))
   OR (OLD.state='ALLOCATED' AND NEW.state IN ('AVAILABLE','DELIVERED'))
   OR (OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK'))
   OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE')
 ) THEN RAISE EXCEPTION 'SERIAL_INVALID_TRANSITION' USING ERRCODE='23514'; END IF;
 NEW.changed_at=clock_timestamp();
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.g16_serial_unit_custody_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_xid text:=pg_current_xact_id()::text;
BEGIN
  IF TG_OP='UPDATE' AND OLD.state='RETURN_NONSTOCK' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL
    AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
    AND (NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id,NEW.custody_transfer_line_id,NEW.custody_inspection_id) IS NOT DISTINCT FROM (OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id,OLD.custody_transfer_line_id,OLD.custody_inspection_id)
    THEN
      IF public.g16_tracked_salvage_transition_proven(NEW.shop_id,NEW.id,OLD.invoice_line_id,OLD.handover_line_id) THEN RETURN NEW; END IF;
    END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND
     (OLD.state,OLD.invoice_line_id,OLD.handover_line_id) IS NOT DISTINCT FROM
     (NEW.state,NEW.invoice_line_id,NEW.handover_line_id) THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='AVAILABLE' AND NEW.state='TRANSFER_LOST'
    AND NEW.custody_phase='LOST' AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.custody_phase NOT IN ('ORIGIN','AT_LOCATION') THEN
    RAISE EXCEPTION 'SERIAL_TRANSFER_STILL_IN_CUSTODY' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='AVAILABLE' AND NEW.state='STOCK_DISPOSED'
   AND OLD.custody_phase='AT_LOCATION' AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
   AND (NEW.invoice_line_id,NEW.handover_line_id,NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id,OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id)
   AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.serial_unit_id AND m.product_id=q.product_id
   WHERE q.shop_id=NEW.shop_id AND q.serial_unit_id=NEW.id AND q.action='DISPOSE' AND q.product_id=NEW.product_id
   AND q.source_location_id=OLD.custody_location_id AND q.origin_transfer_event_id=OLD.custody_event_id AND m.box_id IS NULL
   AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
   AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
  IF session_user<>'ozzyl_app' THEN
    RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
    OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)
    OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
   JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
   WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
   AND q.actor_user_id=r.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((q.action='RELEASED' AND OLD.state='ALLOCATED' AND OLD.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=l.shop_id AND e.source_kind='RELEASE' AND e.source_id=md5(q.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id
      AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-a.released_pieces AND e.xmin::text=pg_current_xact_id()::text))
    OR (q.action='RECEIVED' AND NOT(q.unit_id=ANY(coalesce(a.damaged_unit_ids,'{}'))) AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
   AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL
   AND (NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id) IS NOT DISTINCT FROM (OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id)
  THEN
   IF public.g16_immediate_damaged_refund_member(NEW.shop_id,OLD.invoice_line_id,NEW.id,true) THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND current_user='ozzyl_g16_bill_poster' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id
   AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id AND l.invoice_id=r.invoice_id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
    JOIN public.invoice_handover_lines h ON h.shop_id=l.shop_id AND h.id=q.handover_line_id AND h.invoice_line_id=l.id AND h.invoice_id=r.invoice_id
    WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id
     AND q.action='RECEIVED' AND l.product_id=NEW.product_id AND ((q.container_id IS NULL AND m.box_id IS NULL AND COALESCE(l.selling_factor,1)=1) OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND g.product_id=NEW.product_id AND g.location_id=l.source_location_id AND g.selling_factor=l.selling_factor AND NEW.id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))
     AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
     AND a.inspected AND ((NOT a.restockable AND a.restocked_pieces=0) OR q.unit_id=ANY(a.damaged_unit_ids)) AND a.received_quantity>0 AND q.actor_user_id=r.actor_user_id
     AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=q.shop_id AND e.unit_id=q.unit_id AND e.invoice_line_id=l.id AND e.handover_line_id=h.id AND e.event_type='DELIVERED'))
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL)
 OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND OLD.handover_line_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
   JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
   JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
   WHERE q.shop_id=NEW.shop_id AND q.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(q.serial_unit_ids)
    AND s.invoice_line_id=q.invoice_line_id AND s.product_id=NEW.product_id AND e.product_id=NEW.product_id
    AND e.location_id=q.location_id AND s.location_id=q.location_id AND s.delta_pieces=e.delta_physical_base AND e.delta_reserved_base=0
    AND q.actor_user_id=r.actor_user_id AND s.actor_user_id=q.actor_user_id AND e.actor_user_id=q.actor_user_id
    AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
  THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'AVAILABLE' OR NEW.invoice_line_id IS NOT NULL
      OR NEW.handover_line_id IS NOT NULL OR NOT EXISTS(
        SELECT 1 FROM public.location_stock_events e
        JOIN public.stock_movements s ON s.shop_id=e.shop_id AND s.product_id=e.product_id
          AND s.purchase_receipt_line_id=e.source_id AND s.location_id=e.location_id
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
          AND e.source_id=NEW.receipt_line_id AND e.source_kind='GRN'
          AND s.kind='PURCHASE' AND s.delta_pieces=e.delta_physical_base
          AND e.xmin::text=v_xid AND s.xmin::text=v_xid) THEN
      RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF OLD.state='AVAILABLE' AND NEW.state='DELIVERED'
     AND NEW.invoice_line_id IS NOT NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id
        AND l.product_id=m.product_id AND l.id=NEW.invoice_line_id
        AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id
        AND e.product_id=l.product_id AND e.location_id=l.source_location_id
        AND e.source_id=l.id AND e.source_kind='SALE'
      JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.product_id=l.product_id
        AND s.location_id=l.source_location_id AND s.invoice_line_id=l.id AND s.kind='SALE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
        AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id
        AND l.unit_code='PCS' AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND i.cashier_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id
        AND s.delta_pieces=e.delta_physical_base
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid AND s.xmin::text=v_xid
    ) THEN
      RAISE EXCEPTION 'G16_SERIAL_LOOSE_SALE_SOURCE_MISMATCH' USING ERRCODE='23514';
    END IF;
  ELSIF OLD.state='AVAILABLE' AND NEW.state='ALLOCATED'
    AND NEW.invoice_line_id IS NOT NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=NEW.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RESERVE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id
        AND i.tracked_order AND l.requires_delivery AND l.unit_code='PCS'
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND i.cashier_user_id=e.actor_user_id
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RESERVE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF OLD.state='ALLOCATED' AND NEW.state='DELIVERED'
    AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=OLD.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoice_handover_lines h ON h.shop_id=l.shop_id AND h.invoice_line_id=l.id
        AND h.id=NEW.handover_line_id
      JOIN public.invoice_handovers hh ON hh.shop_id=h.shop_id AND hh.id=h.handover_id
        AND hh.invoice_id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=h.id AND e.source_kind='HANDOVER'
      JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.product_id=l.product_id
        AND s.location_id=l.source_location_id AND s.invoice_line_id=l.id
        AND s.handover_line_id=h.id AND s.kind='SALE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND hh.actor_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id
        AND s.delta_pieces=e.delta_physical_base
        AND h.xmin::text=v_xid AND e.xmin::text=v_xid AND s.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_HANDOVER_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=OLD.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RELEASE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.box_id IS NOT NULL) THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
    JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
    JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id AND e.source_kind='RETURN' AND e.source_id=r.id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=r.shop_id AND m.product_id=r.product_id AND m.receipt_line_id=r.purchase_receipt_line_id
    WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.receipt_line_id
     AND m.unit_id=NEW.id AND (m.box_id IS NULL OR public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id)) AND m.location_id=s.location_id
     AND COALESCE(NEW.custody_location_id,m.location_id)=s.location_id AND upper(btrim(NEW.serial_number))=ANY(r.serial_keys)
     AND r.recorded_by=e.actor_user_id AND s.actor_user_id=e.actor_user_id AND s.delta_pieces=e.delta_physical_base
     AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
    THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND
    ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id
        AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
      OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL))
  THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m
       JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.product_id=m.product_id AND l.id=OLD.invoice_line_id
       JOIN public.invoice_order_return_lines t ON t.shop_id=l.shop_id AND t.invoice_line_id=l.id AND t.invoice_id=l.invoice_id
       JOIN public.invoice_order_returns r ON r.shop_id=t.shop_id AND r.id=t.return_id AND r.invoice_id=t.invoice_id
       JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.invoice_line_id=l.id AND s.order_return_id=r.id
         AND s.product_id=l.product_id AND s.location_id=l.source_location_id AND s.kind='RETURN'
       JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id
         AND e.source_id=s.id AND e.source_kind='RETURN'
       WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
         AND m.box_id IS NULL AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
         AND r.scope='FULL_RETURN' AND t.physical_restocked_pieces=s.delta_pieces AND s.delta_pieces=e.delta_physical_base
         AND e.actor_user_id=r.actor_user_id AND s.actor_user_id=r.actor_user_id
         AND r.xmin::text=v_xid AND t.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSE
    RAISE EXCEPTION 'G16_SERIAL_CUSTODY_TRANSITION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.electronics_serial_event_required()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE required_event TEXT;
BEGIN
 IF TG_OP='UPDATE' AND OLD.state='RETURN_NONSTOCK' AND NEW.state='AVAILABLE' THEN
   IF NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid OR NOT public.g16_tracked_salvage_transition_proven(NEW.shop_id,NEW.id,OLD.invoice_line_id,OLD.handover_line_id)
    THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'SERIAL_EVENT_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND NEW.custody_inspection_id IS DISTINCT FROM OLD.custody_inspection_id THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=NEW.shop_id
      AND e.id=NEW.custody_inspection_id AND e.unit_id=NEW.id AND e.event_type='QUARANTINE_RELEASED'
      AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF TG_OP='UPDATE' AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e
     WHERE e.shop_id=NEW.shop_id AND e.unit_id=NEW.id AND e.transfer_event_id=NEW.custody_event_id
       AND e.recorded_at>=NEW.changed_at AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN required_event:='RECEIVED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='ALLOCATED' THEN required_event:='ALLOCATED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' THEN required_event:='RELEASED';
 ELSIF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK') THEN required_event:='RETURNED';
 ELSIF OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' THEN required_event:='RESTOCKED';
 ELSIF NEW.state='STOCK_DISPOSED' THEN required_event:='STOCK_DISPOSED';
 ELSIF NEW.state='SUPPLIER_RETURNED' THEN required_event:='SUPPLIER_RETURNED';
 ELSE RAISE EXCEPTION 'SERIAL_EVENT_INVALID_TRANSITION' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.electronics_serial_events e
   WHERE e.shop_id=NEW.shop_id AND e.unit_id=NEW.id
     AND e.event_type=required_event AND e.recorded_at>=NEW.changed_at) THEN
   RAISE EXCEPTION 'SERIAL_EVENT_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.g16_serial_location_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF NEW.source_kind='RETURN' AND EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.nonstock_salvage_event_id IS NOT NULL) THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NEW.delta_reserved_base<>0 OR NEW.delta_physical_base<>1 OR NOT EXISTS(
    SELECT 1 FROM public.stock_movements m JOIN public.electronics_serial_events e ON e.shop_id=m.shop_id AND e.id=m.nonstock_salvage_event_id
    WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id AND e.nonstock_destination_id=NEW.location_id
     AND m.actor_user_id=NEW.actor_user_id AND e.actor_user_id=NEW.actor_user_id AND m.delta_pieces=1 AND m.kind='RETURN'
     AND m.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_LOCATION_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.source_kind='QUARANTINE_RELEASE' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
    OR NEW.delta_reserved_base<>0 OR abs(NEW.delta_physical_base)<>1
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
      AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text AND u.product_id=NEW.product_id
      AND ((NEW.delta_physical_base=-1 AND NEW.location_id=e.inspection_source_id)
       OR (NEW.delta_physical_base=1 AND NEW.location_id=e.inspection_destination_id)))
   THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN
    RETURN NEW;
  END IF;
  IF NEW.source_kind='ADJUST' AND NEW.delta_physical_base=-1 AND NEW.delta_reserved_base=0
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
    AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.stock_disposal_id=q.id AND e.unit_id=q.serial_unit_id
      JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
      WHERE q.shop_id=NEW.shop_id AND q.id=NEW.source_id AND q.product_id=NEW.product_id AND q.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id
      AND u.state='STOCK_DISPOSED' AND q.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
    THEN RETURN NEW; END IF;
  IF NEW.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN') THEN
    IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR current_user<>session_user
      OR NEW.delta_reserved_base<>0
      OR (NEW.source_kind='TRANSFER_DISPATCH' AND NEW.delta_physical_base>=0)
      OR (NEW.source_kind<>'TRANSFER_DISPATCH' AND NEW.delta_physical_base<=0)
      OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events ev
       JOIN public.branch_transfer_lines b ON b.shop_id=ev.shop_id AND b.transfer_id=ev.transfer_id
       WHERE ev.shop_id=NEW.shop_id AND ev.id=NEW.source_id AND b.product_id=NEW.product_id
         AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
         AND ev.action=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH'
           WHEN 'TRANSFER_RETURN' THEN 'RETURN_RECEIVE' ELSE 'RECEIVE' END)
    THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='REFUND') THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
     JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
     WHERE q.shop_id=NEW.shop_id AND q.reversal_movement_id=NEW.source_id AND s.product_id=NEW.product_id AND q.location_id=NEW.location_id
       AND s.delta_pieces=NEW.delta_physical_base AND cardinality(q.serial_unit_ids)=s.delta_pieces AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
       AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LOCATION_EVENT_INVALID' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0
    OR NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s
     ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id
      AND r.recorded_by=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id AND s.location_id=NEW.location_id
      AND s.delta_pieces=NEW.delta_physical_base AND r.returned_base_units=-NEW.delta_physical_base
      AND cardinality(r.serial_keys)=r.returned_base_units
      AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.order_partial_return_id IS NOT NULL) THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
    SELECT 1 FROM public.stock_movements sm JOIN public.invoice_order_partial_return_lines l ON l.shop_id=sm.shop_id AND l.partial_return_id=sm.order_partial_return_id AND l.invoice_line_id=sm.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
    WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN' AND sm.product_id=NEW.product_id AND sm.location_id=NEW.location_id
     AND sm.delta_pieces=NEW.delta_physical_base AND sm.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND l.restocked_pieces=sm.delta_pieces AND l.inspected AND l.restockable
     AND sm.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
      OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
      OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
        JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
        WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
          AND s.kind='RETURN' AND s.delta_pieces=NEW.delta_physical_base AND s.actor_user_id=NEW.actor_user_id
          AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
       OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
       OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
           JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
           JOIN public.invoice_order_return_lines l ON l.shop_id=r.shop_id AND l.return_id=r.id AND l.invoice_line_id=s.invoice_line_id
           WHERE s.shop_id=NEW.shop_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
            AND s.id=NEW.source_id AND s.kind='RETURN' AND r.scope='FULL_RETURN'
            AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
            AND s.delta_pieces=NEW.delta_physical_base AND l.physical_restocked_pieces=s.delta_pieces
            AND r.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text
            AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_SERIAL_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind NOT IN ('GRN','SALE','RESERVE','HANDOVER','RELEASE')
    OR session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
    OR (NEW.source_kind='GRN' AND (NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0))
    OR (NEW.source_kind='SALE' AND (NEW.delta_physical_base>=0 OR NEW.delta_reserved_base<>0))
    OR (NEW.source_kind='RESERVE' AND (NEW.delta_physical_base<>0 OR NEW.delta_reserved_base<=0))
    OR (NEW.source_kind='HANDOVER' AND (NEW.delta_physical_base>=0 OR NEW.delta_physical_base<>NEW.delta_reserved_base))
    OR (NEW.source_kind='RELEASE' AND (NEW.delta_physical_base<>0 OR NEW.delta_reserved_base>=0)) THEN
    RAISE EXCEPTION 'G16_SERIAL_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.g16_serial_verify_location_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_count bigint; v_expected bigint; v_global bigint; v_reserved bigint;
  v_exact_reserved bigint; v_xid text:=pg_current_xact_id()::text;
BEGIN
 IF NEW.source_kind='RETURN' AND EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.nonstock_salvage_event_id IS NOT NULL) THEN
  IF NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.electronics_serial_events e ON e.shop_id=m.shop_id AND e.id=m.nonstock_salvage_event_id
   JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
   WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND e.actor_user_id=NEW.actor_user_id AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND public.g16_tracked_salvage_transition_proven(e.shop_id,e.unit_id,e.invoice_line_id,e.handover_line_id))
  THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_LOCATION_INCOMPLETE' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);RETURN NULL;
 END IF;
  IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN
    RAISE EXCEPTION 'G16_SERIAL_TENANT_CONTEXT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF NEW.source_kind='QUARANTINE_RELEASE' THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN public.location_stock_events f ON f.shop_id=e.shop_id AND f.source_id=e.id
        AND f.source_kind='QUARANTINE_RELEASE' AND f.location_id=e.inspection_source_id AND f.delta_physical_base=-1
      JOIN public.location_stock_events t ON t.shop_id=e.shop_id AND t.source_id=e.id
        AND t.source_kind='QUARANTINE_RELEASE' AND t.location_id=e.inspection_destination_id AND t.delta_physical_base=1
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
       AND e.xmin::text=v_xid AND f.xmin::text=v_xid AND t.xmin::text=v_xid
       AND e.actor_user_id=f.actor_user_id AND e.actor_user_id=t.actor_user_id
       AND f.product_id=u.product_id AND t.product_id=u.product_id
       AND u.custody_inspection_id=e.id AND u.custody_location_id=e.inspection_destination_id
       AND u.state='AVAILABLE')
    THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
     IF EXISTS(SELECT 1 FROM public.electronics_serial_events e
       JOIN public.electronics_serial_pack_memberships m ON m.shop_id=e.shop_id AND m.unit_id=e.unit_id
       JOIN public.electronics_serial_pack_events h ON h.shop_id=m.shop_id AND h.id=m.last_event_id
       WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND m.box_id IS NULL
       AND (m.origin_location_id IS NOT NULL OR h.kind IN ('OPEN_BOX','QUARANTINE_OPEN'))
       AND (m.location_id IS DISTINCT FROM e.inspection_destination_id OR h.inspection_event_id IS DISTINCT FROM e.id
        OR h.kind<>'QUARANTINE_RELEASE' OR h.affected_unit_ids IS DISTINCT FROM ARRAY[m.unit_id]
        OR h.xmin::text<>v_xid))
     THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN RETURN NULL; END IF;
  IF NEW.source_kind='ADJUST' AND NEW.delta_physical_base=-1 AND NEW.delta_reserved_base=0 AND EXISTS(
    SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.stock_disposal_id=q.id AND e.unit_id=q.serial_unit_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
    WHERE q.shop_id=NEW.shop_id AND q.id=NEW.source_id AND q.product_id=NEW.product_id AND q.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id
    AND u.state='STOCK_DISPOSED' AND q.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);RETURN NULL; END IF;
  IF NEW.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN') THEN
    IF NOT EXISTS(SELECT 1 FROM public.g16_serial_transfer_lanes(NEW.shop_id,NEW.source_id) p
      WHERE p.product_id=NEW.product_id AND p.movement_kind=NEW.source_kind
        AND p.location_id=NEW.location_id AND p.delta=NEW.delta_physical_base AND NEW.delta_reserved_base=0)
    THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXACT_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
  END IF;
  IF NEW.source_kind='GRN' THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(*) INTO v_count FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
      AND u.receipt_line_id=NEW.source_id AND m.location_id=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='REFUND') THEN
   v_expected:=NEW.delta_physical_base;
   SELECT count(DISTINCT u.id) INTO v_count FROM public.g16_immediate_refund_lines q
    JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
    JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.reverses_id=q.sale_movement_id AND s.kind='REFUND'
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=ANY(q.serial_unit_ids) AND u.product_id=s.product_id
    WHERE q.shop_id=NEW.shop_id AND q.reversal_movement_id=NEW.source_id AND q.location_id=NEW.location_id AND s.product_id=NEW.product_id
     AND cardinality(q.serial_unit_ids)=v_expected AND s.delta_pieces=v_expected
     AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
     AND q.xmin::text=v_xid AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=q.shop_id AND ev.unit_id=u.id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id AND ev.event_type='RETURNED' AND ev.xmin::text=v_xid)
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=q.shop_id AND ev.unit_id=u.id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id AND ev.event_type='RESTOCKED' AND ev.xmin::text=v_xid);
  ELSIF (NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id IS NOT NULL))
    OR (NEW.source_kind='RELEASE' AND EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=NEW.shop_id AND md5(a.partial_return_id::text||':'||a.invoice_line_id::text)::uuid=NEW.source_id)) THEN
    v_expected:=CASE WHEN NEW.source_kind='RETURN' THEN NEW.delta_physical_base ELSE -NEW.delta_reserved_base END;
    SELECT count(DISTINCT q.unit_id) INTO v_count FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id AND u.product_id=l.product_id
    JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id AND ev.order_partial_return_id=q.partial_return_id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id
    WHERE q.shop_id=NEW.shop_id AND l.product_id=NEW.product_id AND l.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id
    AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid AND ev.xmin::text=v_xid AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND ((NEW.source_kind='RELEASE' AND q.action='RELEASED' AND ev.event_type='RELEASED' AND a.released_pieces=v_expected AND md5(q.partial_return_id::text||':'||q.invoice_line_id::text)::uuid=NEW.source_id)
     OR (NEW.source_kind='RETURN' AND q.action='RECEIVED' AND ev.event_type='RESTOCKED' AND a.restocked_pieces=v_expected
      AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=q.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=q.invoice_line_id AND s.delta_pieces=v_expected AND s.kind='RETURN' AND s.xmin::text=v_xid)
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=q.shop_id AND prior.unit_id=q.unit_id AND prior.order_partial_return_id=q.partial_return_id AND prior.invoice_line_id=q.invoice_line_id AND prior.event_type='RETURNED' AND prior.actor_user_id=q.actor_user_id AND prior.xmin::text=v_xid)));
  ELSIF NEW.source_kind='SALE' THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(*) INTO v_count FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
      AND u.invoice_line_id=NEW.source_id AND u.state='DELIVERED'
      AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=NEW.source_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)));
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count FROM public.purchase_supplier_returns r
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
      JOIN public.electronics_serial_events ev ON ev.shop_id=r.shop_id AND ev.supplier_return_id=r.id AND ev.event_type='SUPPLIER_RETURNED'
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=r.product_id AND u.receipt_line_id=r.purchase_receipt_line_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id AND s.location_id=NEW.location_id
       AND r.returned_base_units=v_expected AND cardinality(r.serial_keys)=v_expected AND s.delta_pieces=-v_expected
       AND r.recorded_by=NEW.actor_user_id AND ev.actor_user_id=NEW.actor_user_id
       AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND ev.xmin::text=v_xid
       AND u.state='SUPPLIER_RETURNED' AND u.serial_key=ANY(r.serial_keys)
       AND (m.box_id IS NULL OR public.g16_supplier_pack_member(r.shop_id,r.id,u.id)) AND m.location_id=NEW.location_id
       AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT u.id) INTO v_count FROM public.stock_movements s
      JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
      WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.kind='RETURN' AND g.product_id=NEW.product_id AND g.location_id=NEW.location_id
        AND s.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=v_xid AND s.xmin::text=v_xid
        AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RETURNED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RESTOCKED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid);
  ELSIF NEW.source_kind='RETURN' THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count
     FROM public.stock_movements s
     JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
     JOIN public.electronics_serial_events ev ON ev.shop_id=s.shop_id AND ev.order_return_id=r.id
       AND ev.invoice_line_id=s.invoice_line_id AND ev.event_type='RESTOCKED'
     JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=s.product_id
     JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
     WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
      AND s.kind='RETURN' AND s.delta_pieces=v_expected AND r.scope='FULL_RETURN'
      AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=v_xid AND s.xmin::text=v_xid AND r.xmin::text=v_xid
      AND m.box_id IS NULL AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL
      AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=ev.shop_id AND prior.unit_id=ev.unit_id
         AND prior.order_return_id=ev.order_return_id AND prior.invoice_line_id=ev.invoice_line_id
         AND prior.event_type='RETURNED' AND prior.actor_user_id=ev.actor_user_id AND prior.xmin::text=v_xid);
  ELSIF NEW.source_kind IN ('RESERVE','RELEASE','HANDOVER') THEN
    v_expected:=abs(NEW.delta_reserved_base);
    -- Count immutable original serial transition evidence from this exact
    -- transaction. TAKE_NOW may reserve and deliver within the same Tx.
    SELECT count(DISTINCT ev.unit_id) INTO v_count
      FROM public.electronics_serial_events ev
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
        AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE ev.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
        AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=ev.invoice_line_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))
        AND ev.xmin::text=v_xid AND ev.actor_user_id=NEW.actor_user_id
        AND ((NEW.source_kind='RESERVE' AND ev.event_type='ALLOCATED' AND ev.invoice_line_id=NEW.source_id)
          OR (NEW.source_kind='RELEASE' AND ev.event_type='RELEASED' AND ev.invoice_line_id=NEW.source_id
            AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL)
          OR (NEW.source_kind='HANDOVER' AND ev.event_type='DELIVERED' AND ev.handover_line_id=NEW.source_id
            AND u.state='DELIVERED' AND u.handover_line_id=NEW.source_id));
  ELSE
    RAISE EXCEPTION 'G16_SERIAL_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  IF v_count<>v_expected OR v_expected<=0 THEN
    RAISE EXCEPTION 'G16_SERIAL_EXACT_LOCATION_COUNT_REQUIRED' USING ERRCODE='23514';
  END IF;
  PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
  RETURN NULL;
END $function$;

CREATE FUNCTION public.g16_restore_nonstock_tracked_serial(p_shop uuid,p_unit uuid,p_origin uuid,p_source uuid,p_dest uuid,p_actor uuid,p_session text,p_epoch bigint,p_serial text,p_reference text,p_note text,p_confirmed boolean)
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
 WHERE o.shop_id=p_shop AND o.id=p_origin AND o.unit_id=p_unit AND o.event_type='RETURNED' AND o.order_partial_return_id IS NOT NULL AND o.handover_line_id IS NOT NULL AND l.source_location_id=p_dest;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_TRACKED_ORIGINAL_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.invoices WHERE shop_id=p_shop AND id=orig.invoice_id AND tracked_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_TRACKED_ORIGINAL_REQUIRED' USING ERRCODE='23514'; END IF;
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
ALTER FUNCTION public.g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
GRANT EXECUTE ON FUNCTION public.g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean) TO ozzyl_app;
