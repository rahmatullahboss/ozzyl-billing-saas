-- QA-only physical relocation of already held whole original medicine lot.
-- The evidence table attributes two original location events; never a separate stock or money ledger.
ALTER TABLE public.location_stock_events DROP CONSTRAINT location_stock_events_source_kind_check,
 ADD CONSTRAINT location_stock_events_source_kind_check CHECK(source_kind IN
 ('CUTOVER','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','SALE','GRN','RESERVE','RELEASE','HANDOVER','RETURN','ADJUST','QUARANTINE_RELEASE','PHARMACY_QUARANTINE_MOVE'));
CREATE TABLE public.pharmacy_g16_held_relocations(
 shop_id uuid NOT NULL,id uuid NOT NULL,product_id uuid NOT NULL,batch_id uuid NOT NULL,
 source_location_id uuid NOT NULL,destination_location_id uuid NOT NULL,pieces bigint NOT NULL CHECK(pieces BETWEEN 1 AND 1000000000),
 actor_user_id uuid NOT NULL REFERENCES public.users(id),reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 200),recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(shop_id,id),UNIQUE(shop_id,batch_id),
 FOREIGN KEY(shop_id,product_id,batch_id) REFERENCES public.pharmacy_batches(shop_id,product_id,id),
 FOREIGN KEY(shop_id,source_location_id) REFERENCES public.inventory_locations(shop_id,id),
 FOREIGN KEY(shop_id,destination_location_id) REFERENCES public.inventory_locations(shop_id,id),
 CHECK(source_location_id<>destination_location_id));
ALTER TABLE public.pharmacy_g16_held_relocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_g16_held_relocations FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_held_relocation_shop ON public.pharmacy_g16_held_relocations
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.pharmacy_g16_held_relocations FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.pharmacy_g16_held_relocations TO ozzyl_app,ozzyl_g16_bill_poster,ozzyl_g16_pharmacy_verifier;
GRANT INSERT ON public.pharmacy_g16_held_relocations TO ozzyl_g16_bill_poster;
CREATE TRIGGER pharmacy_held_relocation_immutable BEFORE UPDATE OR DELETE ON public.pharmacy_g16_held_relocations FOR EACH ROW EXECUTE FUNCTION public.pharmacy092_events_immutable();

-- QA-only composition of #101 original moved/damaged supplier return and #102 located hold.
-- Preserve immutable local hold and both original supplier-return quantity lanes.
CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN grn.location_id ELSE pos.location_id END END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN loc.name ELSE current_loc.name END END AS location_name,
  (grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL))) AS location_proven,
  b.saleable_pieces,b.quarantined_pieces,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.line_id END AS transit_line_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.phase END AS transit_phase,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) AND pos.line_id IS NOT NULL THEN pos.total ELSE 0::numeric END AS transit_pieces,
  grn.location_id AS original_grn_location_id
 FROM public.pharmacy_batches b
 LEFT JOIN LATERAL (
  SELECT count(*) n,(array_agg(m.location_id))[1] location_id,(array_agg(m.id))[1] movement_id
  FROM public.stock_movements m
  JOIN public.purchase_receipt_lines r ON r.shop_id=m.shop_id AND r.id=m.purchase_receipt_line_id AND r.product_id=m.product_id
  JOIN public.purchase_receipts pr ON pr.shop_id=r.shop_id AND pr.id=r.receipt_id
  JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
    AND e.source_id=r.id AND e.source_kind='GRN' AND e.actor_user_id=m.actor_user_id
    AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0
  WHERE m.shop_id=b.shop_id AND m.product_id=b.product_id AND m.purchase_receipt_line_id=b.purchase_receipt_line_id
    AND m.kind='PURCHASE' AND m.delta_pieces=r.received_base_units AND pr.received_by=m.actor_user_id
    AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
 ) grn ON true
 LEFT JOIN public.inventory_locations loc ON loc.shop_id=b.shop_id AND loc.id=grn.location_id
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(r.pieces),0) AS pieces FROM public.g16_pharmacy_transfer_lot_receipts r
   WHERE r.shop_id=b.shop_id AND r.product_id=b.product_id AND r.batch_id=b.id AND r.lane='QUARANTINE'
 ) qhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(x.pieces),0) AS pieces FROM public.pharmacy_lot_custody_actions x
   WHERE x.shop_id=b.shop_id AND x.product_id=b.product_id AND x.batch_id=b.id AND x.kind IN('RECALL','EXPIRE_HOLD','QUARANTINE') AND x.location_id IS NOT NULL
 ) localhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)-COALESCE((SELECT sum(sr.from_saleable) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces+localhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.pharmacy_lot_custody_actions x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.kind='DISPOSE'),0)-COALESCE((SELECT sum(sr.from_quarantine) FROM public.pharmacy_supplier_lot_return_evidence sr WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id),0)=b.quarantined_pieces
   AND count(*) FILTER(WHERE a.kind='RECEIVE')=1
   AND COALESCE(bool_and(
    CASE WHEN a.kind='RECEIVE' THEN a.stock_movement_id=grn.movement_id AND a.pieces=m.delta_pieces
      WHEN a.kind='SALE' THEN m.kind='SALE' AND m.location_id IS NOT NULL AND m.product_id=b.product_id
       AND m.handover_line_id IS NULL AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
       AND EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
         AND e.source_kind='SALE' AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
         AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
      ELSE false END),false) AS valid
  FROM public.pharmacy_batch_events a JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
  WHERE a.shop_id=b.shop_id AND a.product_id=b.product_id AND a.batch_id=b.id
 ) h
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(q.qty),0) total,count(*) FILTER(WHERE q.qty<0) bad,count(*) FILTER(WHERE q.qty>0) positive,
   (array_agg(q.location_id) FILTER(WHERE q.qty>0))[1] location_id,
   (array_agg(q.line_id) FILTER(WHERE q.qty>0))[1] line_id,
   (array_agg(q.phase) FILTER(WHERE q.qty>0))[1] phase
  FROM (
   SELECT d.location_id,d.line_id,d.phase,sum(d.qty) qty FROM (
    SELECT grn.location_id,NULL::uuid line_id,NULL::text phase,e.pieces qty
     FROM public.pharmacy_batch_events e WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='RECEIVE'
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-e.pieces
     FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
     WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='SALE'
    UNION ALL
    SELECT r.location_id,NULL::uuid,NULL::text,CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane NOT IN('RETURN_START','LOSS')
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-sr.returned_pieces FROM public.pharmacy_supplier_lot_return_evidence sr
      JOIN public.stock_movements m ON m.shop_id=sr.shop_id AND m.id=sr.stock_movement_id
      WHERE sr.shop_id=b.shop_id AND sr.batch_id=b.id
     UNION ALL
     SELECT a.location_id,NULL::uuid,NULL::text,a.physical_delta
      FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=b.shop_id AND a.batch_id=b.id AND a.kind='DISPOSE'
     UNION ALL
     SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE','LOSS')
    UNION ALL
    SELECT r.source_location_id,NULL::uuid,NULL::text,-r.pieces FROM public.pharmacy_g16_held_relocations r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id
     UNION ALL
     SELECT r.destination_location_id,NULL::uuid,NULL::text,r.pieces FROM public.pharmacy_g16_held_relocations r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id
     UNION ALL
     SELECT NULL::uuid,r.transfer_line_id,'REVERSE',CASE WHEN r.lane='RETURN_START' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('RETURN_START','RETURN_RECEIVE')
   ) d GROUP BY d.location_id,d.line_id,d.phase
  ) q
 ) pos
 LEFT JOIN public.inventory_locations current_loc ON current_loc.shop_id=b.shop_id AND current_loc.id=pos.location_id
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;


CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF session_user='ozzyl_app' AND NEW.source_kind='ADJUST' AND NEW.delta_physical_base<0 AND NEW.delta_reserved_base=0
   AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id
    AND a.kind='DISPOSE' AND a.product_id=NEW.product_id AND a.location_id=NEW.location_id
    AND a.physical_delta=NEW.delta_physical_base AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text)
   THEN RETURN NEW; END IF;
  IF session_user='ozzyl_app' AND NEW.source_kind='RETURN' AND NEW.delta_reserved_base=0 AND NEW.delta_physical_base<0 AND EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a
 JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
 WHERE a.shop_id=NEW.shop_id AND a.supplier_return_id=NEW.source_id AND a.product_id=NEW.product_id
 AND a.returned_pieces=-NEW.delta_physical_base AND a.from_saleable+a.from_quarantine=a.returned_pieces
 AND m.kind='SUPPLIER_RETURN' AND m.location_id=NEW.location_id AND m.actor_user_id=NEW.actor_user_id
 AND m.delta_pieces=NEW.delta_physical_base AND m.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
 IF session_user='ozzyl_app' AND NEW.source_kind='PHARMACY_QUARANTINE_MOVE' AND NEW.delta_reserved_base=0
 AND EXISTS(SELECT 1 FROM public.pharmacy_g16_held_relocations r WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id
 AND r.product_id=NEW.product_id AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text
 AND ((r.source_location_id=NEW.location_id AND NEW.delta_physical_base=-r.pieces)
 OR (r.destination_location_id=NEW.location_id AND NEW.delta_physical_base=r.pieces))) THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;
 IF session_user='ozzyl_app' AND ((NEW.source_kind='GRN' AND NEW.delta_physical_base>0) OR (NEW.source_kind='SALE' AND NEW.delta_physical_base<0)) THEN RETURN NEW; END IF;
 IF pg_has_role(session_user,'ozzyl_g16_executor','USAGE') AND NEW.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text)
 AND NEW.delta_physical_base=(SELECT coalesce(sum(CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END),0)
  FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.source_id AND r.product_id=NEW.product_id
    AND r.location_id=NEW.location_id AND r.lane=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH' WHEN 'TRANSFER_ACCEPT' THEN 'ACCEPT' WHEN 'TRANSFER_QUARANTINE' THEN 'QUARANTINE' ELSE 'RETURN_RECEIVE' END
    AND r.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'G16_PHARMACY_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
END $guard$;
CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id)
 THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NEW.source_kind IN('GRN','SALE') AND NOT EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
   AND m.location_id=NEW.location_id AND m.delta_pieces=NEW.delta_physical_base AND m.actor_user_id=NEW.actor_user_id
   AND m.xmin::text=pg_current_xact_id()::text
   AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
     OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id AND m.handover_line_id IS NULL))
   AND abs(m.delta_pieces)=(SELECT coalesce(sum(b.pieces),0) FROM public.pharmacy_batch_events b
      JOIN public.g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.batch_id AND v.product_id=b.product_id
      WHERE b.shop_id=m.shop_id AND b.product_id=m.product_id AND b.stock_movement_id=m.id
       AND b.kind=CASE WHEN m.kind='PURCHASE' THEN 'RECEIVE' ELSE 'SALE' END
       AND v.location_proven AND (v.source_location_id=m.location_id OR (m.kind='SALE' AND v.saleable_pieces=0)) AND b.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_PHARMACY_ORIGINAL_BATCH_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='ADJUST' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
   JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
   WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id AND a.kind='DISPOSE' AND a.product_id=NEW.product_id
   AND a.location_id=NEW.location_id AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_physical_base
   AND a.xmin::text=pg_current_xact_id()::text AND m.xmin::text=pg_current_xact_id()::text
   AND m.kind='DAMAGE' AND m.product_id=a.product_id AND m.location_id=a.location_id AND m.actor_user_id=a.actor_user_id
   AND m.delta_pieces=a.physical_delta)
   THEN RAISE EXCEPTION 'G16_PHARMACY_DISPOSAL_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
  IF NEW.source_kind='RETURN' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence a
 JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
 WHERE a.shop_id=NEW.shop_id AND a.supplier_return_id=NEW.source_id AND a.product_id=NEW.product_id
 AND a.returned_pieces=-NEW.delta_physical_base AND a.from_saleable+a.from_quarantine=a.returned_pieces
 AND m.kind='SUPPLIER_RETURN' AND m.location_id=NEW.location_id AND m.actor_user_id=NEW.actor_user_id
 AND m.delta_pieces=NEW.delta_physical_base AND m.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='PHARMACY_QUARANTINE_MOVE' AND NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_held_relocations r
 JOIN public.location_stock_events f ON f.shop_id=r.shop_id AND f.source_id=r.id AND f.source_kind='PHARMACY_QUARANTINE_MOVE' AND f.location_id=r.source_location_id AND f.product_id=r.product_id AND f.delta_physical_base=-r.pieces AND f.delta_reserved_base=0 AND f.actor_user_id=r.actor_user_id
 JOIN public.location_stock_events t ON t.shop_id=r.shop_id AND t.source_id=r.id AND t.source_kind='PHARMACY_QUARANTINE_MOVE' AND t.location_id=r.destination_location_id AND t.product_id=r.product_id AND t.delta_physical_base=r.pieces AND t.delta_reserved_base=0 AND t.actor_user_id=r.actor_user_id
 JOIN public.g16_pharmacy_lot_location v ON v.shop_id=r.shop_id AND v.batch_id=r.batch_id AND v.product_id=r.product_id
 WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id AND v.location_proven AND v.source_location_id=r.destination_location_id AND v.saleable_pieces=0 AND v.quarantined_pieces=r.pieces AND v.transit_line_id IS NULL
 AND r.xmin::text=pg_current_xact_id()::text AND f.xmin::text=pg_current_xact_id()::text AND t.xmin::text=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'PHARMACY_QUARANTINE_MOVE_EXACT_PAIR_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
END $complete$;

CREATE FUNCTION public.g16_pharmacy_held_relocation_complete() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
 BEGIN
 IF NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR (SELECT count(*) FROM public.location_stock_events e WHERE e.shop_id=NEW.shop_id AND e.source_id=NEW.id AND e.product_id=NEW.product_id
 AND e.source_kind='PHARMACY_QUARANTINE_MOVE' AND e.delta_reserved_base=0 AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text
 AND ((e.location_id=NEW.source_location_id AND e.delta_physical_base=-NEW.pieces) OR (e.location_id=NEW.destination_location_id AND e.delta_physical_base=NEW.pieces)))<>2
 THEN RAISE EXCEPTION 'PHARMACY_HELD_RELOCATION_PAIR_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
 END $complete$;
ALTER FUNCTION public.g16_pharmacy_held_relocation_complete() OWNER TO ozzyl_g16_pharmacy_verifier;
REVOKE ALL ON FUNCTION public.g16_pharmacy_held_relocation_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_pharmacy_held_relocation_complete AFTER INSERT ON public.pharmacy_g16_held_relocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_held_relocation_complete();

CREATE FUNCTION public.pharmacy_g16_relocate_held_lot(p_shop uuid,p_batch uuid,p_source uuid,p_dest uuid,p_revision bigint,p_pieces bigint,p_reason text,p_evidence text,p_actor uuid,p_session text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $move$
 DECLARE prod uuid; b record; p record; src record; dst record; loc record; eid uuid:=gen_random_uuid();
 BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_source IS NULL OR p_dest IS NULL OR p_source=p_dest OR p_revision IS NULL OR p_revision<0 OR p_pieces IS NULL OR p_pieces NOT BETWEEN 1 AND 1000000000
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 8 AND 200
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest) ORDER BY id FOR SHARE LOOP
 IF NOT loc.active OR (loc.id=p_source AND loc.kind<>'SALEABLE') OR (loc.id=p_dest AND loc.kind<>'QUARANTINE')
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest))<>2
 OR (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_source) IS DISTINCT FROM (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_dest)
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_SAME_BRANCH_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT product_id INTO prod FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch;
 SELECT id,track_stock,unit_code,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=prod FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<>0
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=prod)
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch AND product_id=prod FOR UPDATE;
 IF NOT FOUND OR b.saleable_pieces<>0 OR b.quarantined_pieces<>p_pieces
 OR NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=prod AND v.batch_id=p_batch AND v.location_proven AND v.source_location_id=p_source AND v.transit_line_id IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=p_shop AND a.batch_id=p_batch AND a.product_id=prod AND a.location_id=p_source AND a.kind IN('RECALL','EXPIRE_HOLD','QUARANTINE') AND a.pieces=p_pieces)
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_ORIGINAL_HELD_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock(shop_id,location_id,product_id) VALUES(p_shop,p_dest,prod) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.location_stock WHERE shop_id=p_shop AND product_id=prod AND location_id IN(p_source,p_dest) ORDER BY location_id FOR UPDATE;
 SELECT physical_base,reserved_base,revision INTO src FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_source AND product_id=prod;
 SELECT physical_base,reserved_base,revision INTO dst FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_dest AND product_id=prod;
 IF src.physical_base IS NULL OR src.revision<>p_revision OR src.reserved_base<>0 OR src.physical_base<p_pieces OR dst.physical_base IS NULL OR dst.reserved_base<>0 OR dst.physical_base+p_pieces>1000000000
 THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_STALE_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 INSERT INTO public.pharmacy_g16_held_relocations(shop_id,id,product_id,batch_id,source_location_id,destination_location_id,pieces,actor_user_id,reason,evidence_reference)
 VALUES(p_shop,eid,prod,p_batch,p_source,p_dest,p_pieces,p_actor,btrim(p_reason),btrim(p_evidence));
 UPDATE public.location_stock SET physical_base=physical_base-p_pieces,revision=revision+1 WHERE shop_id=p_shop AND product_id=prod AND location_id=p_source AND revision=src.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base+p_pieces,revision=revision+1 WHERE shop_id=p_shop AND product_id=prod AND location_id=p_dest AND revision=dst.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_RELOCATION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_source,prod,'PHARMACY_QUARANTINE_MOVE',eid,src.physical_base,-p_pieces,src.physical_base-p_pieces,0,0,0,p_actor),
 (p_shop,p_dest,prod,'PHARMACY_QUARANTINE_MOVE',eid,dst.physical_base,p_pieces,dst.physical_base+p_pieces,0,0,0,p_actor);
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail) VALUES(p_shop,p_actor,'PHARMACY_HELD_LOT_RELOCATED',p_batch,jsonb_build_object('relocationId',eid,'sourceLocationId',p_source,'destinationLocationId',p_dest,'pieces',p_pieces,'evidenceReference',p_evidence));
 RETURN eid;
 END $move$;
ALTER FUNCTION public.pharmacy_g16_relocate_held_lot(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_relocate_held_lot(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) FROM PUBLIC,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_relocate_held_lot(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) TO ozzyl_app;
