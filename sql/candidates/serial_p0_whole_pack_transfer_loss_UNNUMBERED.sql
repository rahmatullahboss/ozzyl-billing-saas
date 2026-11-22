-- QA-only: additive whole sealed pack loss. Requires Agent A damaged-pack
-- return candidate and Agent B historical release reconciliation; no new stock writer.
ALTER TABLE public.electronics_serial_pack_events
 DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN','QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED','TRANSFER_LOSS')),
 DROP CONSTRAINT serial_pack_transfer_event_kind,
 ADD CONSTRAINT serial_pack_transfer_event_kind CHECK((transfer_event_id IS NOT NULL)=(kind IN('TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','TRANSFER_LOSS')));

-- Return the original top-level root only when the same original receipt event
-- lists every original member in its LOSS lane. No raw pack/loss permission.
CREATE FUNCTION public.g16_whole_pack_loss_source(p_shop uuid,p_product uuid,p_unit uuid,p_event uuid,p_line uuid)
 RETURNS uuid LANGUAGE plpgsql SET search_path=pg_catalog,public AS $source$
DECLARE root uuid; members uuid[];
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN RETURN NULL; END IF;
 SELECT coalesce(b.parent_carton_id,b.id) INTO root
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_pack_containers b ON b.shop_id=m.shop_id AND b.id=m.box_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.unit_id=p_unit;
 IF root IS NULL THEN RETURN NULL; END IF;
 members:=public.g16_sealed_transfer_group_units(p_shop,p_product,root);
 IF NOT EXISTS(SELECT 1 FROM public.branch_transfer_events e JOIN public.branch_transfers t ON t.shop_id=e.shop_id AND t.id=e.transfer_id
   JOIN public.electronics_serial_pack_containers c ON c.shop_id=e.shop_id AND c.id=root AND c.location_id=t.source_location_id
   WHERE e.shop_id=p_shop AND e.id=p_event AND e.action='RECEIVE' AND e.xmin::text=pg_current_xact_id()::text
     AND length(btrim(coalesce(e.event_detail->>'inspectionEvidence','')))>=12
     AND EXISTS(SELECT 1 FROM public.g16_serial_transfer_lanes(p_shop,p_event) l
       WHERE l.lane='LOSS' AND l.product_id=p_product AND l.line_id=p_line AND members <@ l.ids))
 THEN RETURN NULL; END IF;
 RETURN root;
END $source$;
ALTER FUNCTION public.g16_whole_pack_loss_source(uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_whole_pack_loss_source(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_whole_pack_loss_receipt_proven(p_shop uuid,p_event uuid,p_product uuid,p_root uuid,p_actor uuid,p_line uuid,p_receipt uuid,p_containers uuid[],p_units uuid[])
 RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public AS $proof$
DECLARE expected_units uuid[]; expected_containers uuid[];
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN RETURN false; END IF;
 expected_units:=public.g16_sealed_transfer_group_units(p_shop,p_product,p_root);
 SELECT array_agg(c.id ORDER BY c.id) INTO expected_containers FROM public.electronics_serial_pack_containers c
 WHERE c.shop_id=p_shop AND c.product_id=p_product AND c.receipt_line_id=p_receipt AND (c.id=p_root OR c.parent_carton_id=p_root);
 RETURN expected_units=p_units AND expected_containers=p_containers AND p_root=public.g16_whole_pack_loss_source(p_shop,p_product,p_units[1],p_event,p_line)
 AND EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=p_shop AND e.id=p_event AND e.actor_user_id=p_actor AND e.xmin::text=pg_current_xact_id()::text)
 AND cardinality(p_units)=(SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_events e
  ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.transfer_event_id=p_event AND e.event_type='TRANSFER_LOST'
  WHERE u.shop_id=p_shop AND u.product_id=p_product AND u.receipt_line_id=p_receipt AND u.id=ANY(p_units)
    AND u.state='TRANSFER_LOST' AND u.custody_phase='LOST' AND u.custody_event_id=p_event AND u.custody_transfer_line_id=p_line
    AND u.custody_location_id IS NULL AND e.actor_user_id=p_actor AND e.xmin::text=pg_current_xact_id()::text);
END $proof$;
ALTER FUNCTION public.g16_whole_pack_loss_receipt_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid[],uuid[]) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_whole_pack_loss_receipt_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid[],uuid[]) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_record_whole_pack_loss(p_shop uuid,p_event uuid,p_product uuid,p_root uuid,p_actor uuid,p_line uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $record$
DECLARE c record; units uuid[]; containers uuid[]; k text;
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT id,receipt_line_id,location_id INTO c FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root AND product_id=p_product FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_ROOT_REQUIRED' USING ERRCODE='23514'; END IF;
 units:=public.g16_sealed_transfer_group_units(p_shop,p_product,p_root);
 SELECT array_agg(x.id ORDER BY x.id) INTO containers FROM public.electronics_serial_pack_containers x WHERE x.shop_id=p_shop AND (x.id=p_root OR x.parent_carton_id=p_root);
 IF NOT coalesce(public.g16_whole_pack_loss_receipt_proven(p_shop,p_event,p_product,p_root,p_actor,p_line,c.receipt_line_id,containers,units),false)
 THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 k:='G16LOSS:'||p_event::text||':'||p_root::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,
 before_state,after_state,affected_container_ids,affected_unit_ids,transfer_event_id)
 VALUES(p_shop,p_product,p_actor,'TRANSFER_LOSS',k,encode(sha256(convert_to(k,'UTF8')),'hex'),c.receipt_line_id,
 jsonb_build_object('rootId',p_root,'transferLineId',p_line,'lastKnownLocationId',c.location_id,'custodyPhase','FORWARD_TRANSIT'),
 jsonb_build_object('rootId',p_root,'custodyPhase','LOST','physicalLocationId',NULL),containers,units,p_event);
 -- Historical sealed grouping and original GRN remain intact. Unit state is
 -- terminal, so the pack is not selectable or physically repackable.
END $record$;
ALTER FUNCTION public.g16_record_whole_pack_loss(uuid,uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_record_whole_pack_loss(uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE OR REPLACE FUNCTION public.g16_exact_sealed_transfer_roots(p_shop uuid,p_product uuid,p_ids uuid[],p_lane text)
 RETURNS uuid[] LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $roots$
DECLARE roots uuid[]; r uuid; members uuid[];
BEGIN
 SELECT coalesce(array_agg(DISTINCT coalesce(b.parent_carton_id,b.id)),'{}') INTO roots
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_pack_containers b
 ON b.shop_id=m.shop_id AND b.id=m.box_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.unit_id=ANY(p_ids);
 IF cardinality(roots)>0 AND p_lane NOT IN ('DISPATCH','ACCEPT','QUARANTINE','LOSS','RETURN_START','RETURN_RECEIVE')
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_DAMAGED_PACK_REQUIRES_REVIEW' USING ERRCODE='23514'; END IF;
 FOREACH r IN ARRAY roots LOOP
  members:=public.g16_sealed_transfer_group_units(p_shop,p_product,r);
  IF NOT members <@ p_ids THEN RAISE EXCEPTION 'SERIAL_TRANSFER_WHOLE_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN roots;
END $roots$;

CREATE OR REPLACE FUNCTION public.g16_pack_transfer_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.transfer_event_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.kind='TRANSFER_LOSS' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
    OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR NOT coalesce(public.g16_whole_pack_loss_receipt_proven(NEW.shop_id,NEW.transfer_event_id,NEW.product_id,
      (NEW.before_state->>'rootId')::uuid,NEW.actor_user_id,(NEW.before_state->>'transferLineId')::uuid,
      NEW.receipt_line_id,NEW.affected_container_ids,NEW.affected_unit_ids),false)
    OR NEW.after_state->>'custodyPhase' IS DISTINCT FROM 'LOST'
    OR (NEW.before_state->>'rootId') IS DISTINCT FROM (NEW.after_state->>'rootId')
   THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR NOT EXISTS(
   SELECT 1 FROM public.branch_transfer_events e JOIN public.branch_transfers t ON t.shop_id=e.shop_id AND t.id=e.transfer_id
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.transfer_event_id AND e.actor_user_id=NEW.actor_user_id
    AND e.xmin::text=pg_current_xact_id()::text
    AND (NEW.before_state->>'locationId')::uuid=t.source_location_id
    AND ((NEW.kind='TRANSFER_ACCEPT' AND e.action='RECEIVE' AND (NEW.after_state->>'locationId')::uuid=t.destination_location_id)
      OR (NEW.kind='TRANSFER_QUARANTINE' AND e.action='RECEIVE' AND (NEW.after_state->>'locationId')::uuid=(e.event_detail->>'quarantineLocationId')::uuid)
      OR (NEW.kind='TRANSFER_RETURN' AND e.action='RETURN_RECEIVE' AND (NEW.after_state->>'locationId')::uuid=t.source_location_id)))
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_EVENT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;

CREATE OR REPLACE FUNCTION public.electronics_pack_sale_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $sale$
BEGIN
 IF OLD.state IS DISTINCT FROM NEW.state AND EXISTS(
    SELECT 1 FROM public.electronics_serial_pack_memberships m
      WHERE m.shop_id=OLD.shop_id AND m.unit_id=OLD.id AND m.box_id IS NOT NULL)
 THEN
   IF OLD.state='AVAILABLE' AND OLD.custody_phase='FORWARD_TRANSIT' AND NEW.state='TRANSFER_LOST'
    AND NEW.custody_phase='LOST' AND NEW.custody_location_id IS NULL
    AND NEW.custody_transfer_line_id=OLD.custody_transfer_line_id
    AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
   THEN
     IF public.g16_whole_pack_loss_source(NEW.shop_id,NEW.product_id,NEW.id,NEW.custody_event_id,NEW.custody_transfer_line_id) IS NOT NULL THEN RETURN NEW; END IF;
   END IF;
   IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_order_partial_return_lines l ON l.shop_id=q.shop_id AND l.partial_return_id=q.partial_return_id AND l.invoice_line_id=q.invoice_line_id
 JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
 JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id
 WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND NEW.id=ANY(g.unit_ids) AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0 AND q.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
 IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED'
 AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.kind='SUPPLIER_RETURN'
 JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=r.id
 WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.receipt_line_id AND upper(btrim(NEW.serial_number))=ANY(r.serial_keys)
 AND public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id) AND s.location_id=e.location_id AND s.delta_pieces=e.delta_physical_base AND r.recorded_by=s.actor_user_id AND r.recorded_by=e.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL)
 OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND OLD.handover_line_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
   JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
   JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
   WHERE q.shop_id=NEW.shop_id AND q.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(q.serial_unit_ids)
    AND s.invoice_line_id=q.invoice_line_id AND s.product_id=NEW.product_id AND e.product_id=NEW.product_id
    AND e.location_id=q.location_id AND s.location_id=q.location_id AND s.delta_pieces=e.delta_physical_base AND e.delta_reserved_base=0
    AND q.actor_user_id=r.actor_user_id AND s.actor_user_id=q.actor_user_id AND e.actor_user_id=q.actor_user_id
    AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
   IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
    OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)
    OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
   JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
   WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
   AND q.actor_user_id=r.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((q.action='RELEASED' AND OLD.state='ALLOCATED' AND OLD.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=l.shop_id AND e.source_kind='RELEASE' AND e.source_id=md5(q.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id
      AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-a.released_pieces AND e.xmin::text=pg_current_xact_id()::text))
    OR (q.action='RECEIVED' AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
   THEN RETURN NEW; END IF;
   IF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      OR NOT ((OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED') AND NEW.invoice_line_id IS NOT NULL)
           OR (OLD.state='ALLOCATED' AND NEW.state='DELIVERED' AND NEW.invoice_line_id=OLD.invoice_line_id)
           OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL))
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
         JOIN public.electronics_serial_pack_memberships m ON m.shop_id=g.shop_id
           AND m.product_id=g.product_id AND m.location_id=g.location_id
           AND m.unit_id=NEW.id AND m.box_id=ANY(g.box_ids)
         WHERE g.shop_id=NEW.shop_id AND g.invoice_line_id=COALESCE(NEW.invoice_line_id,OLD.invoice_line_id)
           AND g.product_id=NEW.product_id AND NEW.id=ANY(g.unit_ids)
           AND (OLD.state<>'AVAILABLE' OR g.xmin::text=pg_current_xact_id()::text))
   THEN RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $sale$;

CREATE OR REPLACE FUNCTION public.electronics_pack_verify_whole_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $whole$
DECLARE g public.electronics_serial_pack_invoice_groups%ROWTYPE;
 n bigint; event_count bigint; v_xid text:=pg_current_xact_id()::text;
 v_event text; v_line uuid;
BEGIN
 IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=NEW.shop_id
   AND m.unit_id=NEW.id AND m.box_id IS NOT NULL) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 THEN RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='TRANSFER_LOST' THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
     WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.kind='TRANSFER_LOSS'
     AND e.transfer_event_id=NEW.custody_event_id AND NEW.id=ANY(e.affected_unit_ids)
     AND e.xmin::text=v_xid AND (e.before_state->>'rootId')::uuid=public.g16_whole_pack_loss_source(NEW.shop_id,NEW.product_id,NEW.id,NEW.custody_event_id,NEW.custody_transfer_line_id))
   THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED' THEN
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events ev JOIN public.purchase_supplier_returns r ON r.shop_id=ev.shop_id AND r.id=ev.supplier_return_id
 WHERE ev.shop_id=NEW.shop_id AND ev.unit_id=NEW.id AND ev.event_type='SUPPLIER_RETURNED' AND ev.xmin::text=v_xid AND r.xmin::text=v_xid AND ev.actor_user_id=r.recorded_by AND public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id)
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id AND u.receipt_line_id=r.purchase_receipt_line_id AND public.g16_supplier_pack_member(r.shop_id,r.id,u.id)
 AND (u.state<>'SUPPLIER_RETURNED' OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=r.shop_id AND e.unit_id=u.id AND e.supplier_return_id=r.id AND e.event_type='SUPPLIER_RETURNED' AND e.xmin::text=v_xid)))
 ) THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_WHOLE_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
 END IF;
 IF OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK' THEN
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_order_partial_return_lines l ON l.shop_id=q.shop_id AND l.partial_return_id=q.partial_return_id AND l.invoice_line_id=q.invoice_line_id
 JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
 JOIN public.electronics_serial_pack_invoice_groups pgp ON pgp.shop_id=q.shop_id AND pgp.invoice_line_id=q.invoice_line_id AND pgp.container_id=q.container_id
 WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND NEW.id=ANY(pgp.unit_ids) AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0 AND q.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
 AND pgp.selling_factor=(SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_partial_return_units x ON x.shop_id=u.shop_id AND x.unit_id=u.id AND x.invoice_line_id=pgp.invoice_line_id AND x.container_id=pgp.container_id AND x.partial_return_id=q.partial_return_id AND x.action='RECEIVED'
 JOIN public.electronics_serial_events ev ON ev.shop_id=x.shop_id AND ev.unit_id=x.unit_id AND ev.invoice_line_id=x.invoice_line_id AND ev.order_partial_return_id=x.partial_return_id AND ev.event_type='RETURNED' AND ev.actor_user_id=x.actor_user_id AND ev.handover_line_id=x.handover_line_id
 WHERE u.shop_id=pgp.shop_id AND u.id=ANY(pgp.unit_ids) AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=pgp.invoice_line_id AND x.actor_user_id=r.actor_user_id AND x.xmin::text=v_xid AND ev.xmin::text=v_xid))
 THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_WHOLE_RETURN_REQUIRED' USING ERRCODE='23514'; END IF; RETURN NULL;
 END IF;
 v_line:=COALESCE(NEW.invoice_line_id,OLD.invoice_line_id);
 v_event:=CASE WHEN OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' THEN 'RESTOCKED'
               WHEN NEW.state='RETURN_QUARANTINE' AND OLD.state='DELIVERED' THEN 'RETURNED'
               WHEN NEW.state='AVAILABLE' THEN 'RELEASED'
               WHEN NEW.state='ALLOCATED' THEN 'ALLOCATED'
               WHEN NEW.state='DELIVERED' THEN 'DELIVERED' ELSE NULL END;
 SELECT * INTO g FROM public.electronics_serial_pack_invoice_groups
   WHERE shop_id=NEW.shop_id AND invoice_line_id=v_line AND NEW.id=ANY(unit_ids);
 IF NOT FOUND OR v_event IS NULL THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(DISTINCT ev.unit_id) INTO event_count FROM public.electronics_serial_events ev
   WHERE ev.shop_id=g.shop_id AND ev.invoice_line_id=g.invoice_line_id AND ev.unit_id=ANY(g.unit_ids)
     AND ev.xmin::text=v_xid AND ev.event_type=v_event
     AND ev.handover_line_id IS NOT DISTINCT FROM NEW.handover_line_id;
 IF event_count<>g.selling_factor THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_REQUIRED' USING ERRCODE='23514'; END IF;
 -- For TAKE_NOW the final state is DELIVERED; verify allocation events above,
 -- and the subsequent delivery trigger independently verifies the whole group.
 IF NEW.state='ALLOCATED' THEN
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state IN ('ALLOCATED','DELIVERED');
 ELSIF NEW.state='DELIVERED' THEN
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='DELIVERED'
     AND u.handover_line_id IS NOT DISTINCT FROM NEW.handover_line_id;
 ELSE
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL;
 END IF;
 IF n<>g.selling_factor THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $whole$;

CREATE OR REPLACE FUNCTION public.g16_serial_apply_exact_transfer(p_shop uuid,p_event uuid,p_actor uuid,p_session text,p_role text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $apply$
DECLARE e record; p record; loc record; v_id uuid; v_count integer:=0; v_updated integer; roots uuid[]; root uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR session_user='ozzyl_app'
 OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t
 ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.actor_user_id=p_actor
 AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR e.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE')
 THEN RAISE EXCEPTION 'SERIAL_ORIGINAL_TRANSFER_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ACTIVE_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Recheck authorized source/destination and optional quarantine under the same
 -- locks, rather than trusting an application-supplied physical location.
 FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND
  id IN(e.source_location_id,e.destination_location_id,(e.event_detail->>'quarantineLocationId')::uuid)
  ORDER BY id FOR SHARE LOOP
   IF NOT loc.active OR (loc.branch_id IS NULL AND p_role<>'OWNER')
     OR (loc.id IN(e.source_location_id,e.destination_location_id) AND loc.kind='QUARANTINE')
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOCATION_DENIED' USING ERRCODE='42501'; END IF;
   IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,p_role); END IF;
 END LOOP;
 FOR p IN SELECT * FROM public.g16_serial_transfer_lanes(p_shop,p_event) ORDER BY product_id,lane LOOP
   PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p.product_id
      AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
   IF p.lane='QUARANTINE' AND NOT EXISTS(SELECT 1 FROM public.inventory_locations i
      WHERE i.shop_id=p_shop AND i.id=p.location_id AND i.active AND i.kind='QUARANTINE')
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_QUARANTINE_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
   IF p.lane='LOSS' AND (p_role<>'OWNER' OR length(trim(COALESCE(e.event_detail->>'inspectionEvidence','')))<12)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOSS_OWNER_EVIDENCE_REQUIRED' USING ERRCODE='42501'; END IF;
    roots:=public.g16_exact_sealed_transfer_roots(p_shop,p.product_id,p.ids,p.lane);
        IF p.lane='DISPATCH' AND EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_pack_events h ON h.shop_id=m.shop_id AND h.id=m.last_event_id
      WHERE m.shop_id=p_shop AND m.product_id=p.product_id AND m.unit_id=ANY(p.ids) AND m.box_id IS NULL
        AND (m.origin_location_id IS NOT NULL OR h.kind='OPEN_BOX')
        AND m.location_id IS DISTINCT FROM e.source_location_id
    ) THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_SOURCE_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
    FOREACH v_id IN ARRAY p.ids LOOP
     UPDATE public.electronics_serial_units u SET
       custody_phase=p.next_phase,
       custody_location_id=CASE WHEN p.next_phase='AT_LOCATION' THEN p.location_id END,
       custody_transfer_line_id=CASE WHEN p.next_phase<>'AT_LOCATION' THEN p.line_id END,
       custody_event_id=p_event,
       state=CASE WHEN p.next_phase='LOST' THEN 'TRANSFER_LOST' ELSE 'AVAILABLE' END
     FROM public.electronics_serial_pack_memberships m
     WHERE u.shop_id=p_shop AND u.id=v_id AND u.product_id=p.product_id AND u.state='AVAILABLE'
       AND m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
       AND ((p.lane='DISPATCH' AND u.custody_phase IN ('ORIGIN','AT_LOCATION')
           AND COALESCE(u.custody_location_id,m.location_id)=e.source_location_id)
        OR (p.lane IN ('ACCEPT','QUARANTINE','LOSS','RETURN_START')
           AND u.custody_phase='FORWARD_TRANSIT' AND u.custody_transfer_line_id=p.line_id)
        OR (p.lane='RETURN_RECEIVE' AND u.custody_phase='REVERSE_TRANSIT' AND u.custody_transfer_line_id=p.line_id));
     GET DIAGNOSTICS v_updated=ROW_COUNT;
     IF v_updated<>1 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNIT_NOT_IN_REQUIRED_CUSTODY' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,transfer_event_id)
       VALUES(p_shop,v_id,p.history_kind,p_actor,'Original G16 transfer custody',p_event);
     IF p.lane IN ('ACCEPT','QUARANTINE') THEN
       PERFORM public.g16_move_received_open_loose(p_shop,p_event,p.product_id,v_id,p.location_id);
     END IF;
     v_count:=v_count+1;
    END LOOP;
    IF p.lane='LOSS' THEN
      FOREACH root IN ARRAY roots LOOP
        PERFORM public.g16_record_whole_pack_loss(p_shop,p_event,p.product_id,root,p_actor,p.line_id);
      END LOOP;
    END IF;
    IF p.lane IN ('ACCEPT','QUARANTINE','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
       PERFORM public.g16_move_received_sealed_pack(p_shop,p_event,p.product_id,root,p.location_id);
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_count;
END $apply$;

CREATE OR REPLACE FUNCTION public.g16_serial_verify_original_transfer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE p record; v_count bigint; total bigint:=0; roots uuid[]; root uuid;
BEGIN
 IF NEW.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_TENANT_CONTEXT_REQUIRED' USING ERRCODE='42501'; END IF;
 FOR p IN SELECT * FROM public.g16_serial_transfer_lanes(NEW.shop_id,NEW.id) LOOP
   IF p.movement_kind IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.location_stock_events s WHERE s.shop_id=NEW.shop_id AND s.product_id=p.product_id
     AND s.source_id=NEW.id AND s.source_kind=p.movement_kind AND s.actor_user_id=NEW.actor_user_id
     AND s.location_id=p.location_id AND s.delta_physical_base=p.delta AND s.delta_reserved_base=0
     AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ORIGINAL_LOCATION_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   IF p.lane='LOSS' AND NOT EXISTS(
    SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.product_id=p.product_id
    AND s.kind='OUT' AND s.actor_user_id=NEW.actor_user_id AND s.delta_pieces=-p.quantity
    AND s.reason='G16 approved transfer loss '||NEW.id::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOSS_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT count(*) INTO v_count FROM public.electronics_serial_events ev
   JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
   WHERE ev.shop_id=NEW.shop_id AND ev.transfer_event_id=NEW.id AND ev.event_type=p.history_kind
     AND ev.actor_user_id=NEW.actor_user_id AND ev.unit_id=ANY(p.ids)
     AND ev.xmin::text=pg_current_xact_id()::text
     AND u.product_id=p.product_id AND u.custody_event_id=NEW.id AND u.custody_phase=p.next_phase
     AND u.custody_location_id IS NOT DISTINCT FROM CASE WHEN p.next_phase='AT_LOCATION' THEN p.location_id END
     AND u.custody_transfer_line_id IS NOT DISTINCT FROM CASE WHEN p.next_phase<>'AT_LOCATION' THEN p.line_id END;
   IF v_count<>p.quantity THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXACT_EVENT_COUNT_REQUIRED' USING ERRCODE='23514'; END IF;
    roots:=public.g16_exact_sealed_transfer_roots(NEW.shop_id,p.product_id,p.ids,p.lane);
    IF p.lane='LOSS' THEN
      FOREACH root IN ARRAY roots LOOP
       IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e WHERE e.shop_id=NEW.shop_id AND e.product_id=p.product_id
        AND e.kind='TRANSFER_LOSS' AND e.transfer_event_id=NEW.id AND e.actor_user_id=NEW.actor_user_id
        AND (e.before_state->>'rootId')::uuid=root AND e.affected_container_ids @> ARRAY[root]
        AND e.affected_unit_ids=public.g16_sealed_transfer_group_units(NEW.shop_id,p.product_id,root)
        AND e.xmin::text=pg_current_xact_id()::text)
       THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    IF p.lane IN ('ACCEPT','QUARANTINE','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
        IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c
          WHERE c.shop_id=NEW.shop_id AND c.id=root AND c.location_id=p.location_id)
        OR (p.lane IN ('ACCEPT','QUARANTINE') AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
          WHERE e.shop_id=NEW.shop_id AND e.transfer_event_id=NEW.id AND e.kind=CASE p.lane WHEN 'ACCEPT' THEN 'TRANSFER_ACCEPT' ELSE 'TRANSFER_QUARANTINE' END
          AND e.affected_container_ids @> ARRAY[root]
          AND e.affected_unit_ids=public.g16_sealed_transfer_group_units(NEW.shop_id,p.product_id,root)
          AND e.xmin::text=pg_current_xact_id()::text))
        THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    IF p.lane IN ('ACCEPT','QUARANTINE') AND EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_pack_events prior ON prior.shop_id=m.shop_id AND prior.id=m.last_event_id
      WHERE m.shop_id=NEW.shop_id AND m.product_id=p.product_id AND m.unit_id=ANY(p.ids) AND m.box_id IS NULL
      AND (m.origin_location_id IS NOT NULL OR prior.kind='OPEN_BOX')
      AND (m.location_id IS DISTINCT FROM p.location_id OR prior.transfer_event_id IS DISTINCT FROM NEW.id
        OR prior.kind IS DISTINCT FROM CASE p.lane WHEN 'ACCEPT' THEN 'TRANSFER_ACCEPT' ELSE 'TRANSFER_QUARANTINE' END OR prior.affected_unit_ids IS DISTINCT FROM ARRAY[m.unit_id]
        OR cardinality(prior.affected_container_ids)<>0 OR prior.xmin::text<>pg_current_xact_id()::text)
    ) THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
    total:=total+p.quantity;
   PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
