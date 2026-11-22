-- Forward candidate after supplier return and original tracked-order owner.
-- Immutable attribution of the original G16 reserved quantity, not a stock ledger.
CREATE TABLE public.pharmacy_g16_reservation_evidence(
 shop_id uuid NOT NULL, location_event_id uuid NOT NULL, invoice_line_id uuid NOT NULL,
 product_id uuid NOT NULL,batch_id uuid NOT NULL, location_id uuid NOT NULL,
 delta_reserved_base bigint NOT NULL CHECK(delta_reserved_base BETWEEN -1000000000 AND 1000000000 AND delta_reserved_base<>0),
 PRIMARY KEY(shop_id,location_event_id,batch_id),
 FOREIGN KEY(shop_id,location_event_id) REFERENCES public.location_stock_events(shop_id,id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(shop_id,product_id,batch_id) REFERENCES public.pharmacy_batches(shop_id,product_id,id),
 FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
 FOREIGN KEY(shop_id,invoice_line_id) REFERENCES public.invoice_lines(shop_id,id)
);
ALTER TABLE public.pharmacy_g16_reservation_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_g16_reservation_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_g16_reservation_shop ON public.pharmacy_g16_reservation_evidence
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.pharmacy_g16_reservation_evidence FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.pharmacy_g16_reservation_evidence TO ozzyl_app;
CREATE TRIGGER pharmacy_g16_reservation_immutable BEFORE UPDATE OR DELETE ON public.pharmacy_g16_reservation_evidence
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy092_events_immutable();
CREATE VIEW public.pharmacy_g16_batch_claims WITH (security_invoker=true) AS
 SELECT shop_id,invoice_line_id,product_id,batch_id,location_id,sum(delta_reserved_base)::bigint AS reserved_base
 FROM public.pharmacy_g16_reservation_evidence GROUP BY shop_id,invoice_line_id,product_id,batch_id,location_id
 HAVING sum(delta_reserved_base)<>0;
GRANT SELECT ON public.pharmacy_g16_batch_claims TO ozzyl_app;

CREATE FUNCTION public.pharmacy_g16_attribute_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE ln record; b record; wanted bigint; take_qty bigint; line_id uuid;
BEGIN
 IF NEW.source_kind NOT IN('RESERVE','HANDOVER','RELEASE') OR NOT EXISTS(
 SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
 IF NEW.source_kind='HANDOVER' THEN
   SELECT h.invoice_line_id INTO line_id FROM public.invoice_handover_lines h JOIN public.invoice_handovers hd ON hd.shop_id=h.shop_id AND hd.id=h.handover_id
    WHERE h.shop_id=NEW.shop_id AND h.id=NEW.source_id AND hd.actor_user_id=NEW.actor_user_id AND h.xmin::text=pg_current_xact_id()::text;
 ELSE line_id:=NEW.source_id; END IF;
 SELECT l.*,i.status,i.tracked_order,i.cashier_user_id INTO ln FROM public.invoice_lines l
 JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 WHERE l.shop_id=NEW.shop_id AND l.id=line_id AND l.product_id=NEW.product_id AND l.source_location_id=NEW.location_id;
 IF NOT FOUND OR NOT ln.tracked_order OR ln.status<>'POSTED'
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 wanted:=abs(NEW.delta_reserved_base);
 IF wanted<1 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='RESERVE' THEN
   IF NEW.delta_reserved_base<=0 OR NEW.delta_physical_base<>0 OR ln.cashier_user_id<>NEW.actor_user_id OR ln.reserved_pieces<>wanted
    OR NOT EXISTS(SELECT 1 FROM public.line_location_reservations c WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id
      AND c.source_location_id=NEW.location_id AND c.reserved_base=wanted AND c.xmin::text=pg_current_xact_id()::text)
    OR EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence r WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=line_id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
     JOIN public.pharmacy_product_controls c ON c.shop_id=a.shop_id AND c.product_id=NEW.product_id
     JOIN public.pharmacy_global_authority g ON g.singleton_id=1
     WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN('OWNER','CASHIER') AND c.enabled AND c.legal_class='OTC' AND c.regulatory_verified_at IS NOT NULL AND c.approved_at IS NOT NULL AND g.approved
       AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests r WHERE r.shop_id=m.shop_id AND r.operator_user_id=m.user_id
         AND r.status='VERIFIED' AND r.verified_by IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
         AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id AND (later.requested_at,later.id)>(r.requested_at,r.id))))
    THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_CURRENT_VERIFICATION_REQUIRED' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT p.id,LEAST(p.saleable_pieces,v.physical_base)-COALESCE((
       SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=p.shop_id AND c.batch_id=p.id AND c.location_id=NEW.location_id),0) AS available
     FROM public.pharmacy_batches p JOIN public.pharmacy_g16_lot_locations v ON v.shop_id=p.shop_id AND v.batch_id=p.id AND v.location_id=NEW.location_id
     WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id AND p.saleable_pieces>0 AND p.quarantined_pieces=0 AND NOT p.recalled
       AND p.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     ORDER BY p.expires_on,p.id FOR UPDATE OF p LOOP
     EXIT WHEN wanted=0;take_qty:=LEAST(wanted,GREATEST(b.available,0));IF take_qty=0 THEN CONTINUE; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,take_qty);
     wanted:=wanted-take_qty;
   END LOOP;
 ELSIF NEW.source_kind='HANDOVER' THEN
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>NEW.delta_reserved_base
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT e.batch_id AS id,e.pieces AS consumed FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
    WHERE e.shop_id=NEW.shop_id AND e.kind='SALE' AND m.handover_line_id=NEW.source_id AND m.invoice_line_id=line_id AND m.location_id=NEW.location_id
      AND m.actor_user_id=NEW.actor_user_id AND m.xmin::text=pg_current_xact_id()::text LOOP
     IF b.consumed>wanted OR b.consumed>COALESCE((SELECT c.reserved_base FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id AND c.batch_id=b.id AND c.location_id=NEW.location_id),0)
     THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,-b.consumed);
     wanted:=wanted-b.consumed;
   END LOOP;
 ELSE
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>0 OR ln.reserved_pieces<>0
    OR EXISTS(SELECT 1 FROM public.line_location_reservations c WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id)
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_RELEASE_INVALID' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT c.batch_id AS id,c.reserved_base FROM public.pharmacy_g16_batch_claims c
    WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id AND c.location_id=NEW.location_id ORDER BY c.batch_id LOOP
     IF b.reserved_base<=0 OR b.reserved_base>wanted THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_RELEASE_INVALID' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,-b.reserved_base);
     wanted:=wanted-b.reserved_base;
   END LOOP;
 END IF;
 IF wanted<>0 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_SHORTFALL' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_attribute_reservation() FROM PUBLIC;
CREATE TRIGGER pharmacy_g16_attribute_reservation BEFORE INSERT ON public.location_stock_events
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_attribute_reservation();

CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind IN('RESERVE','RELEASE','HANDOVER') THEN
   IF NEW.delta_reserved_base=0 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
   IF NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.purchase_supplier_returns r JOIN public.pharmacy_original_grn_locations g
      ON g.shop_id=r.shop_id AND g.product_id=r.product_id AND g.purchase_receipt_line_id=r.purchase_receipt_line_id
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id
      AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_physical_base
      AND g.location_id=NEW.location_id AND r.xmin::text=pg_current_xact_id()::text
      AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=r.shop_id AND a.mode='ACTIVE'))
    THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_LOCATION_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
 END IF;
 IF NEW.source_kind='ADJUST' THEN
   IF NEW.delta_physical_base>=0 OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.pharmacy_lot_custody_actions a
     WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_physical_base
       AND a.location_id=NEW.location_id AND a.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCATION_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.source_kind NOT IN('GRN','SALE','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
   OR NEW.delta_reserved_base<>0
   OR (NEW.source_kind IN('GRN','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE') AND NEW.delta_physical_base<=0)
   OR (NEW.source_kind IN('SALE','TRANSFER_DISPATCH') AND NEW.delta_physical_base>=0)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind LIKE 'TRANSFER_%' AND NOT EXISTS(
   SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
   JOIN public.branch_transfers t ON t.shop_id=v.shop_id AND t.id=v.transfer_id
   JOIN public.branch_transfer_events ev ON ev.shop_id=v.shop_id AND ev.id=v.event_id
   WHERE v.shop_id=NEW.shop_id AND v.event_id=NEW.source_id AND v.product_id=NEW.product_id
    AND v.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text AND
     ((NEW.source_kind='TRANSFER_DISPATCH' AND v.action='DISPATCH' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=-(v.item->>'dispatchBase')::bigint)
     OR (NEW.source_kind='TRANSFER_ACCEPT' AND v.action='RECEIVE' AND NEW.location_id=t.destination_location_id
       AND NEW.delta_physical_base=(v.item->>'acceptedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_QUARANTINE' AND v.action='RECEIVE'
       AND EXISTS(SELECT 1 FROM public.inventory_locations q JOIN public.inventory_locations d
         ON d.shop_id=q.shop_id AND d.id=t.destination_location_id
         WHERE q.shop_id=NEW.shop_id AND q.id=NEW.location_id AND q.kind='QUARANTINE'
          AND q.active AND q.branch_id IS NOT DISTINCT FROM d.branch_id
          AND q.id::text=ev.event_detail->>'quarantineLocationId')
       AND NEW.delta_physical_base=(v.item->>'quarantinedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_RETURN' AND v.action='RETURN_RECEIVE' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=(v.item->>'receivedBackBase')::bigint)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_movement_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_active boolean; v_source uuid; v_kind text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 SELECT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
   INTO v_active;
 IF v_active AND NEW.kind='OUT' AND NEW.pharmacy_transfer_loss_event_id IS NOT NULL AND NEW.location_id IS NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v JOIN public.branch_transfer_events ev
       ON ev.shop_id=v.shop_id AND ev.id=v.event_id
      WHERE v.shop_id=NEW.shop_id AND v.event_id=NEW.pharmacy_transfer_loss_event_id AND v.product_id=NEW.product_id
        AND v.action='RECEIVE' AND v.actor_user_id=NEW.actor_user_id AND (v.item->>'lostBase')::bigint=-NEW.delta_pieces
        AND NEW.delta_pieces<0 AND ev.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NOT v_active AND NEW.location_id IS NULL AND NEW.pharmacy_transfer_loss_event_id IS NULL THEN RETURN NEW; END IF;
 IF v_active AND NEW.kind='SUPPLIER_RETURN' AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.pharmacy_original_grn_locations g
       ON g.shop_id=r.shop_id AND g.product_id=r.product_id AND g.purchase_receipt_line_id=r.purchase_receipt_line_id
       WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
        AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_pieces
        AND g.location_id=NEW.location_id AND r.xmin::text=pg_current_xact_id()::text
        AND NEW.delta_pieces<0 AND NEW.invoice_line_id IS NULL)
   THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF v_active AND NEW.kind='DAMAGE' AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
        AND a.kind='DISPOSE' AND a.location_id=NEW.location_id AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_pieces
        AND a.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text
        AND e.source_kind='ADJUST' AND e.location_id=NEW.location_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF v_active AND NEW.kind='SALE' AND NEW.handover_line_id IS NOT NULL AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines h JOIN public.invoice_handovers hd ON hd.shop_id=h.shop_id AND hd.id=h.handover_id
      WHERE h.shop_id=NEW.shop_id AND h.id=NEW.handover_line_id AND h.invoice_line_id=NEW.invoice_line_id
        AND hd.actor_user_id=NEW.actor_user_id AND h.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NOT v_active OR NEW.location_id IS NULL OR NEW.kind NOT IN('PURCHASE','SALE') OR NEW.handover_line_id IS NOT NULL
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 v_source:=CASE WHEN NEW.kind='PURCHASE' THEN NEW.purchase_receipt_line_id ELSE NEW.invoice_line_id END;
 v_kind:=CASE WHEN NEW.kind='PURCHASE' THEN 'GRN' ELSE 'SALE' END;
 IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e
    WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
      AND e.source_kind=v_kind AND e.source_id=v_source AND e.actor_user_id=NEW.actor_user_id
      AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0
      AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_LOCATION_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  SELECT approved INTO global_ok FROM pharmacy_global_authority WHERE singleton_id=1 FOR SHARE;
  IF NEW.kind IN('SALE','IN') AND (
    NOT ctrl.enabled OR NOT COALESCE(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL)
    THEN RAISE EXCEPTION 'PHARMACY_REGULATORY_APPROVAL_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO prod FROM catalog_products
   WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF (NEW.kind IN('SALE','IN') AND NOT prod.active)
    OR NOT prod.track_stock OR prod.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_PRODUCT_NOT_STOCK_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind='SALE' AND NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_approvals a
      JOIN memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
       AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN ('OWNER','CASHIER') FOR SHARE OF a,m)
    THEN RAISE EXCEPTION 'PHARMACY_DISPENSER_NOT_AUTHORIZED' USING ERRCODE='23514';
  END IF;
  -- In G16 mode, the original GRN event is the only certified location.
  -- Transfers/reservations are fenced by the location event guard below.
  IF NEW.kind='SALE' AND NEW.location_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
  THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    IF NEW.handover_line_id IS NOT NULL THEN
       FOR b IN SELECT pb.id,c.reserved_base FROM public.pharmacy_g16_batch_claims c JOIN public.pharmacy_batches pb
         ON pb.shop_id=c.shop_id AND pb.id=c.batch_id
         WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=NEW.invoice_line_id AND c.location_id=NEW.location_id
           AND c.product_id=NEW.product_id AND c.reserved_base>0 AND NOT pb.recalled AND pb.quarantined_pieces=0
           AND pb.expires_on>current_day AND pb.saleable_pieces>=c.reserved_base
         ORDER BY pb.expires_on,pb.id FOR UPDATE OF pb LOOP
         EXIT WHEN stock_needed=0;cut:=LEAST(stock_needed,b.reserved_base);
         UPDATE pharmacy_batches SET saleable_pieces=saleable_pieces-cut WHERE shop_id=NEW.shop_id AND id=b.id;
         INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,kind,pieces,saleable_delta,quarantine_delta)
          VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'SALE',cut,-cut,0);
         stock_needed:=stock_needed-cut;
       END LOOP;
       IF stock_needed<>0 THEN RAISE EXCEPTION 'PHARMACY_G16_RESERVED_BATCH_HELD_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
       RETURN NEW;
     END IF;
    FOR b IN SELECT pb.id,pb.saleable_pieces,pb.expires_on,
       CASE WHEN NEW.location_id IS NULL THEN pb.saleable_pieces
            ELSE COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
             WHERE v.shop_id=pb.shop_id AND v.batch_id=pb.id AND v.location_id=NEW.location_id),0)
             -COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=pb.shop_id AND c.batch_id=pb.id AND c.location_id=NEW.location_id),0) END AS local_pieces
       FROM pharmacy_batches pb
       WHERE pb.shop_id=NEW.shop_id AND pb.product_id=NEW.product_id
        AND NOT pb.recalled AND pb.expires_on>current_day AND pb.saleable_pieces>0
        AND (NEW.location_id IS NULL OR (pb.quarantined_pieces=0 AND EXISTS(
          SELECT 1 FROM public.pharmacy_g16_lot_locations v
          WHERE v.shop_id=pb.shop_id AND v.batch_id=pb.id
            AND v.location_id=NEW.location_id AND v.physical_base>0)))
       ORDER BY pb.expires_on,pb.id FOR UPDATE OF pb
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,b.saleable_pieces,GREATEST(b.local_pieces,0));
      IF cut=0 THEN CONTINUE; END IF;
      UPDATE pharmacy_batches SET saleable_pieces=saleable_pieces-cut
       WHERE shop_id=NEW.shop_id AND id=b.id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'SALE',cut,-cut,0);
      stock_needed=stock_needed-cut;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_FEFO_BATCH_SHORTFALL' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='IN' THEN
    receipt_batch=NULLIF(current_setting('app.pharmacy_receiving_batch',true),'')::uuid;
    IF receipt_batch IS NULL OR NEW.delta_pieces<=0
      THEN RAISE EXCEPTION 'PHARMACY_DOCUMENTED_BATCH_RECEIPT_REQUIRED'
        USING ERRCODE='23514';
    END IF;
    SELECT * INTO b FROM pharmacy_batches
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=receipt_batch
     FOR UPDATE;
    IF b.id IS NULL OR b.recalled OR b.expires_on<=current_day
       OR b.saleable_pieces<>0 OR b.quarantined_pieces<>0
      THEN RAISE EXCEPTION 'PHARMACY_RECEIPT_BATCH_NOT_SALEABLE'
       USING ERRCODE='23514';
    END IF;
    UPDATE pharmacy_batches SET saleable_pieces=stock_needed
     WHERE shop_id=NEW.shop_id AND id=b.id;
    INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
       kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'RECEIVE',stock_needed,stock_needed,0);
  ELSIF NEW.kind IN('VOID','REFUND','RETURN') THEN
    IF NEW.delta_pieces<=0 OR NEW.invoice_line_id IS NULL
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    source_movement=NEW.reverses_id;
    IF source_movement IS NULL AND NEW.kind='RETURN' THEN
      SELECT count(DISTINCT m.id),min(m.id) INTO origin_count,source_movement
       FROM stock_movements m
       WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
         AND m.invoice_line_id=NEW.invoice_line_id AND m.kind='SALE';
      IF origin_count<>1 THEN
        RAISE EXCEPTION 'PHARMACY_EXACT_ORIGINAL_SALE_REQUIRED' USING ERRCODE='23514';
      END IF;
    END IF;
    IF NOT EXISTS(
      SELECT 1 FROM stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=source_movement
       AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
       AND m.kind='SALE')
      THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_IDENTITY_MISSING' USING ERRCODE='23514';
    END IF;
    FOR s IN SELECT e.id,e.batch_id,e.pieces,pb.expires_on
      FROM pharmacy_batch_events e
       JOIN pharmacy_batches pb ON pb.shop_id=e.shop_id AND pb.id=e.batch_id
      WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=source_movement
       AND e.kind='SALE'
      ORDER BY pb.expires_on,e.id FOR UPDATE OF e,pb
    LOOP
      EXIT WHEN stock_needed=0;
      SELECT COALESCE(SUM(e.pieces),0) INTO returned
       FROM pharmacy_batch_events e
       WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=s.id;
      IF returned>s.pieces THEN
        RAISE EXCEPTION 'PHARMACY_BATCH_RETURN_OVERFLOW' USING ERRCODE='23514';
      END IF;
      used=LEAST(stock_needed,s.pieces-returned);
      IF used<=0 THEN CONTINUE; END IF;
      -- Never automatically return medicines to saleable inventory; a separate
      -- verified, lot-bound inspection authorization is required for release.
      UPDATE pharmacy_batches
        SET quarantined_pieces=quarantined_pieces+used
        WHERE shop_id=NEW.shop_id AND id=s.batch_id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        original_sale_event_id,kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,s.batch_id,NEW.id,s.id,
        'QUARANTINE_RETURN',used,0,used);
      stock_needed=stock_needed-used;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_BATCH_SALE'
       USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'PHARMACY_BATCH_SOURCE_OPERATION_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_assert_partition(p_shop uuid,p_product uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p_product)
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE')
 THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM public.pharmacy_batches b
    WHERE b.shop_id=p_shop AND b.product_id=p_product AND
    (b.saleable_pieces+b.quarantined_pieces>0 AND (SELECT count(*) FROM public.pharmacy_original_grn_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id)<>1
      OR b.saleable_pieces+b.quarantined_pieces<>COALESCE((SELECT sum(v.physical_base) FROM public.pharmacy_g16_lot_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)+COALESCE((
        SELECT sum(CASE v.action WHEN 'DISPATCH' THEN (v.item->>'dispatchBase')::bigint
         WHEN 'RECEIVE' THEN -(v.item->>'acceptedBase')::bigint-(v.item->>'quarantinedBase')::bigint-(v.item->>'lostBase')::bigint ELSE -(v.item->>'receivedBackBase')::bigint END)
        FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=p_shop AND v.product_id=p_product AND
       (v.physical_base<0 OR (v.physical_base>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock l
         WHERE l.shop_id=v.shop_id AND l.product_id=v.product_id AND l.location_id=v.location_id))))
 OR EXISTS(SELECT 1 FROM public.location_stock l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.reserved_base<>COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=l.shop_id AND c.product_id=l.product_id AND c.location_id=l.location_id),0) OR l.physical_base<>COALESCE((SELECT sum(v.physical_base)
      FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.location_id=l.location_id),0)))
 OR EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product AND
    (p.reserved_pieces<>COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=p.shop_id AND c.product_id=p.id),0) OR p.stock_on_hand<>COALESCE((SELECT sum(l.physical_base) FROM public.location_stock l
      WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)+COALESCE((SELECT sum(l.dispatched_base-l.accepted_base-l.quarantined_base-l.lost_base-l.return_received_base)
      FROM public.branch_transfer_lines l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=p_shop AND c.product_id=p_product AND (c.reserved_base<0 OR NOT EXISTS(
    SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=c.shop_id AND r.invoice_line_id=c.invoice_line_id AND r.source_location_id=c.location_id AND r.product_id=c.product_id)))
 OR EXISTS(SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=p_shop AND r.product_id=p_product AND r.reserved_base<>COALESCE((
    SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=r.shop_id AND c.invoice_line_id=r.invoice_line_id AND c.location_id=r.source_location_id),0))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=p_shop AND c.product_id=p_product
    GROUP BY c.shop_id,c.batch_id,c.location_id HAVING sum(c.reserved_base)>COALESCE((
      SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=c.shop_id AND v.batch_id=c.batch_id AND v.location_id=c.location_id),0))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND ((SELECT count(DISTINCT v.batch_id) FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=l.shop_id AND v.line_id=l.id)>1
      OR EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
         WHERE v.shop_id=l.shop_id AND v.line_id=l.id
         HAVING ROW(l.dispatched_base,l.accepted_base,l.quarantined_base,l.lost_base,l.returned_base,l.return_received_base) IS DISTINCT FROM ROW(
           COALESCE(sum((v.item->>'dispatchBase')::bigint) FILTER(WHERE v.action='DISPATCH'),0)::bigint,
           COALESCE(sum((v.item->>'acceptedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'quarantinedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'lostBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'returnedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'receivedBackBase')::bigint) FILTER(WHERE v.action='RETURN_RECEIVE'),0)::bigint))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_LOCATION_DRIFT' USING ERRCODE='23514'; END IF;
END $fn$;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_verify_partition_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF NEW.source_kind IN('RESERVE','HANDOVER','RELEASE') THEN
   IF COALESCE((SELECT sum(r.delta_reserved_base) FROM public.pharmacy_g16_reservation_evidence r WHERE r.shop_id=NEW.shop_id AND r.location_event_id=NEW.id),0)<>NEW.delta_reserved_base
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_EVIDENCE_MISSING' USING ERRCODE='23514'; END IF;
   PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
   RETURN NEW;
 END IF;
 IF NEW.source_kind NOT LIKE 'TRANSFER_%' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)
       OR (NEW.source_kind='RETURN' AND m.kind='SUPPLIER_RETURN' AND m.purchase_supplier_return_id=NEW.source_id AND EXISTS(
          SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence r JOIN public.cogs_stock_events c
          ON c.shop_id=r.shop_id AND c.stock_movement_id=r.stock_movement_id AND c.product_id=r.product_id
          WHERE r.shop_id=m.shop_id AND r.stock_movement_id=m.id AND r.supplier_return_id=NEW.source_id
           AND r.returned_pieces=-NEW.delta_physical_base AND c.physical_base=m.delta_pieces AND c.on_hand_after=m.after_pieces))
       OR (NEW.source_kind='ADJUST' AND m.kind='DAMAGE' AND EXISTS(
         SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=m.shop_id AND a.stock_movement_id=m.id
          AND a.id=NEW.source_id AND a.location_id=NEW.location_id AND a.kind='DISPOSE'))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_transfer_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE j jsonb; ln record; b record; h record; selected uuid; prior uuid; qty bigint; q bigint; qloc record; evidence text;
BEGIN
 IF NEW.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN NEW; END IF;
 SELECT * INTO h FROM public.branch_transfers WHERE shop_id=NEW.shop_id AND id=NEW.transfer_id;
 IF NOT EXISTS(SELECT 1 FROM public.branch_transfer_lines l JOIN public.pharmacy_product_controls c
   ON c.shop_id=l.shop_id AND c.product_id=l.product_id WHERE l.shop_id=NEW.shop_id AND l.transfer_id=NEW.transfer_id)
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.event_detail->'lines','[]'::jsonb)) x
     WHERE x ? 'pharmacyBatchId') THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.event_detail->'lines') IS DISTINCT FROM 'array'
 OR (SELECT count(*) FROM jsonb_array_elements(NEW.event_detail->'lines'))<>
    (SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(NEW.event_detail->'lines') x)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EVENT_LINES_INVALID' USING ERRCODE='23514'; END IF;
 FOR j IN SELECT * FROM jsonb_array_elements(NEW.event_detail->'lines') LOOP
   SELECT * INTO ln FROM public.branch_transfer_lines WHERE shop_id=NEW.shop_id
     AND transfer_id=NEW.transfer_id AND id::text=j->>'lineId';
   IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_EVENT_LINE_UNKNOWN' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=ln.shop_id AND product_id=ln.product_id) THEN
     IF j ? 'pharmacyBatchId' THEN RAISE EXCEPTION 'PHARMACY_G16_NONMEDICINE_BATCH' USING ERRCODE='23514'; END IF;
     CONTINUE;
   END IF;
   PERFORM 1 FROM public.catalog_products WHERE shop_id=ln.shop_id AND id=ln.product_id FOR UPDATE;
   IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=ln.shop_id AND mode='ACTIVE')
     OR NOT (j ? 'pharmacyBatchId')
     OR NOT EXISTS(SELECT 1 FROM public.pharmacy_batches x WHERE x.shop_id=ln.shop_id
         AND x.product_id=ln.product_id AND x.id::text=j->>'pharmacyBatchId')
     OR EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=ln.shop_id AND u.product_id=ln.product_id)
     OR EXISTS(SELECT 1 FROM public.product_pack_allocations a WHERE a.shop_id=ln.shop_id AND a.product_id=ln.product_id AND a.enabled)
   THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_TRANSFER_BATCH_REQUIRED' USING ERRCODE='23514'; END IF;
   selected:=(j->>'pharmacyBatchId')::uuid;
   SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=ln.shop_id AND product_id=ln.product_id AND id=selected FOR UPDATE;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_locations v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_GRN_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT v.batch_id INTO prior FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=ln.shop_id
      AND v.line_id=ln.id AND v.action='DISPATCH' LIMIT 1;
   IF (prior IS NOT NULL AND prior<>selected) OR (NEW.action<>'DISPATCH' AND prior IS NULL)
   THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_BATCH_CHANGED' USING ERRCODE='23514'; END IF;
   IF NEW.action='DISPATCH' THEN
     qty:=(j->>'dispatchBase')::bigint;
     IF qty IS NULL OR qty<1 OR qty>COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
       WHERE v.shop_id=b.shop_id AND v.batch_id=b.id AND v.location_id=h.source_location_id),0)
       -COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=b.shop_id AND c.batch_id=b.id AND c.location_id=h.source_location_id),0)
       OR qty>b.saleable_pieces OR b.quarantined_pieces<>0 OR b.recalled
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_LOCAL_BATCH_INSUFFICIENT_OR_HELD' USING ERRCODE='23514'; END IF;
   ELSIF NEW.action='RECEIVE' THEN
     IF (j->>'acceptedBase') IS NULL OR (j->>'returnedBase') IS NULL
       OR (j->>'quarantinedBase') IS NULL OR (j->>'lostBase') IS NULL OR (j->>'lostBase')::bigint<0
       OR (j->>'quarantinedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint<0 OR (j->>'returnedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint+(j->>'returnedBase')::bigint+(j->>'quarantinedBase')::bigint+(j->>'lostBase')::bigint NOT BETWEEN 1 AND
          ln.dispatched_base-ln.accepted_base-ln.quarantined_base-ln.lost_base-ln.returned_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_RECEIPT_DISPOSITION_UNSUPPORTED' USING ERRCODE='23514'; END IF;
     IF (j->>'acceptedBase')::bigint>0 AND (b.recalled OR b.quarantined_pieces<>0
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ACCEPT_HELD' USING ERRCODE='23514'; END IF;
     IF (j->>'lostBase')::bigint>0 THEN
       IF length(btrim(COALESCE(NEW.event_detail->>'inspectionEvidence','')))<12
       THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_INSPECTION_REQUIRED' USING ERRCODE='23514'; END IF;
       IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
         AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL)
       THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
     END IF;
     q:=(j->>'quarantinedBase')::bigint;
     IF q>0 THEN
       evidence:=btrim(COALESCE(NEW.event_detail->>'inspectionEvidence',''));
       SELECT l.* INTO qloc FROM public.inventory_locations l
          JOIN public.inventory_locations d ON d.shop_id=l.shop_id AND d.id=h.destination_location_id
          WHERE l.shop_id=NEW.shop_id AND l.id::text=NEW.event_detail->>'quarantineLocationId'
            AND l.active AND l.kind='QUARANTINE' AND l.branch_id IS NOT DISTINCT FROM d.branch_id
            AND l.id<>h.source_location_id AND l.id<>h.destination_location_id;
       IF NOT FOUND OR length(evidence)<12 THEN
         RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_INSPECTION_REQUIRED' USING ERRCODE='23514';
       END IF;
       -- Existing original owner-only lot hold, not a second physical writer.
       -- A damaged portion is a safety signal for the entire original lot.
       -- Conservative whole-lot hold includes siblings at other locations/transit.
       IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.shop_id=NEW.shop_id
           AND m.user_id=NEW.actor_user_id AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL)
       THEN RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
       IF b.saleable_pieces>0 THEN
         PERFORM public.pharmacy_post094_hold_lot(NEW.shop_id,b.id,'QUARANTINE',
           'Inspected damaged transfer; conservative whole-lot hold',
           'G16 transfer event '||NEW.id::text ,NEW.actor_user_id);
       END IF;
     END IF;
   ELSE
     qty:=(j->>'receivedBackBase')::bigint;
     IF qty IS NULL OR qty NOT BETWEEN 1 AND ln.returned_base-ln.return_received_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_REVERSE_OVERFLOW' USING ERRCODE='23514'; END IF;
   END IF;
 END LOOP;
 RETURN NEW;
END $fn$;

-- Reconcile the existing owner, retaining all other serial/finance authorization.
DO $patch$
DECLARE f text; needle text:='IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=p_shop AND c.product_id=v_product.id)
  THEN RAISE EXCEPTION ''G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED''
    USING ERRCODE=''23514''; END IF;';
BEGIN
 SELECT pg_get_functiondef('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_ORDER_OWNER_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,needle,'IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=p_shop AND c.product_id=v_product.id) AND (EXISTS(SELECT 1 FROM public.product_pack_allocations a WHERE a.shop_id=p_shop AND a.product_id=v_product.id AND a.enabled) OR EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.product_id=v_product.id)) THEN RAISE EXCEPTION ''G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED'' USING ERRCODE=''23514''; END IF;');
END $patch$;
GRANT SELECT ON public.product_pack_allocations TO ozzyl_g16_bill_poster;

