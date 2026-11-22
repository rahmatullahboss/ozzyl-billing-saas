-- QA-only reconciliation of Agent E ORIGINAL custody and operator evidence on A00 canonical whole-lot model.
-- Supersedes conflicting portions of POST094 candidate, not a second pharmacy custody ledger.
CREATE TABLE pharmacy_lot_custody_actions (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('RECALL','EXPIRE_HOLD','QUARANTINE','DISPOSE')),
  pieces BIGINT NOT NULL CHECK(pieces BETWEEN 0 AND 1000000000),
  saleable_delta BIGINT NOT NULL,
  quarantine_delta BIGINT NOT NULL,
  physical_delta BIGINT NOT NULL,
  stock_movement_id UUID,
  reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
  evidence_reference TEXT NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 200),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,stock_movement_id),
  FOREIGN KEY(shop_id,product_id,batch_id)
    REFERENCES pharmacy_batches(shop_id,product_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES stock_movements(shop_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK(
    (kind IN ('RECALL','EXPIRE_HOLD','QUARANTINE') AND
      saleable_delta=-pieces AND quarantine_delta=pieces AND
      physical_delta=0 AND stock_movement_id IS NULL)
    OR
    (kind='DISPOSE' AND pieces>0 AND physical_delta=-pieces AND
      saleable_delta<=0 AND quarantine_delta<=0 AND
      saleable_delta+quarantine_delta=-pieces AND stock_movement_id IS NOT NULL)
  )
);
CREATE INDEX pharmacy_lot_actions_history
 ON pharmacy_lot_custody_actions(shop_id,batch_id,recorded_at,id);
ALTER TABLE pharmacy_lot_custody_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_lot_custody_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_lot_actions_shop ON pharmacy_lot_custody_actions FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_lot_custody_actions FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_lot_custody_actions TO ozzyl_app;
CREATE TRIGGER pharmacy_lot_action_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_lot_custody_actions FOR EACH ROW EXECUTE FUNCTION pharmacy092_events_immutable();

-- One immutable source and one already posted canonical supplier return.
-- Linked AP offset/refund receivable values come from SQL039; no money is received here.
CREATE TABLE pharmacy_supplier_lot_return_evidence (
  shop_id UUID NOT NULL,
  supplier_return_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_id UUID NOT NULL,
  purchase_receipt_line_id UUID NOT NULL,
  stock_movement_id UUID NOT NULL,
  returned_pieces BIGINT NOT NULL CHECK(returned_pieces BETWEEN 1 AND 1000000000),
  from_saleable BIGINT NOT NULL CHECK(from_saleable>=0),
  from_quarantine BIGINT NOT NULL CHECK(from_quarantine>=0),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 0 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,supplier_return_id),
  UNIQUE(shop_id,stock_movement_id),
  FOREIGN KEY(shop_id,supplier_return_id,product_id)
    REFERENCES purchase_supplier_returns(shop_id,id,product_id),
  FOREIGN KEY(shop_id,product_id,batch_id)
    REFERENCES pharmacy_batches(shop_id,product_id,id),
  FOREIGN KEY(shop_id,purchase_receipt_line_id,product_id)
    REFERENCES purchase_receipt_lines(shop_id,id,product_id),
  FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES stock_movements(shop_id,id),
  CHECK(from_saleable+from_quarantine=returned_pieces)
);
ALTER TABLE pharmacy_supplier_lot_return_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_supplier_lot_return_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_supplier_lot_return_shop ON pharmacy_supplier_lot_return_evidence FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_supplier_lot_return_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_supplier_lot_return_evidence TO ozzyl_app;
CREATE TRIGGER pharmacy_supplier_lot_return_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_supplier_lot_return_evidence FOR EACH ROW EXECUTE FUNCTION pharmacy092_events_immutable();

-- Merchant may submit an operator credential request; only a separate
-- independently provisioned regulatory administrator may resolve it.
-- Current pharmacy_operator_approvals remains nonmerchant-writable and OFF.
CREATE TABLE pharmacy_operator_verification_requests (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  operator_user_id UUID NOT NULL REFERENCES users(id),
  requested_by UUID NOT NULL REFERENCES users(id),
  credential_reference TEXT NOT NULL CHECK(length(btrim(credential_reference)) BETWEEN 8 AND 180),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK(status IN ('PENDING','VERIFIED','REJECTED','REVOKED')),
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  authority_reference TEXT,
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  CHECK(
    (status='PENDING' AND verified_by IS NULL AND verified_at IS NULL AND authority_reference IS NULL)
    OR
    (status<>'PENDING' AND verified_by IS NOT NULL AND verified_at IS NOT NULL
      AND length(btrim(authority_reference)) BETWEEN 8 AND 180)
  )
);
CREATE UNIQUE INDEX pharmacy_operator_one_pending
 ON pharmacy_operator_verification_requests(shop_id,operator_user_id)
 WHERE status='PENDING';
ALTER TABLE pharmacy_operator_verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_operator_verification_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_operator_request_shop ON pharmacy_operator_verification_requests FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_operator_verification_requests FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON pharmacy_operator_verification_requests TO ozzyl_app;

CREATE OR REPLACE FUNCTION pharmacy_post094_guard_operator_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF session_user='ozzyl_app' THEN
      RAISE EXCEPTION 'PHARMACY_INDEPENDENT_OPERATOR_AUTHORITY_REQUIRED' USING ERRCODE='42501';
    END IF;
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'PHARMACY_OPERATOR_REQUEST_DELETE_FORBIDDEN' USING ERRCODE='23514';
    END IF;
    IF ROW(NEW.shop_id,NEW.id,NEW.operator_user_id,NEW.requested_by,
           NEW.credential_reference,NEW.requested_at)
       IS DISTINCT FROM
       ROW(OLD.shop_id,OLD.id,OLD.operator_user_id,OLD.requested_by,
           OLD.credential_reference,OLD.requested_at)
       THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_REQUEST_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF NEW.status=OLD.status OR OLD.status<>'PENDING' AND NEW.status<>'REVOKED'
      THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_INVALID_TRANSITION' USING ERRCODE='23514';
    END IF;
    IF NEW.verified_by=NEW.requested_by OR NEW.verified_by=NEW.operator_user_id THEN
      RAISE EXCEPTION 'PHARMACY_OPERATOR_SELF_APPROVAL_FORBIDDEN' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status<>'PENDING' OR NEW.verified_by IS NOT NULL OR NEW.verified_at IS NOT NULL
     OR NEW.authority_reference IS NOT NULL THEN
    RAISE EXCEPTION 'PHARMACY_MERCHANT_APPROVAL_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM memberships m
    WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.requested_by
      AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL
  ) OR NOT EXISTS(
    SELECT 1 FROM memberships m
    WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.operator_user_id
      AND m.active AND m.role IN ('OWNER','CASHIER')
      AND m.invite_revoked_at IS NULL
  ) THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_MEMBERSHIP_INVALID' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_operator_request() FROM PUBLIC;
CREATE TRIGGER pharmacy_operator_request_guard BEFORE INSERT OR UPDATE OR DELETE
 ON pharmacy_operator_verification_requests FOR EACH ROW
 EXECUTE FUNCTION pharmacy_post094_guard_operator_request();

-- Append-only operator verification transitions (request, independent grant,
-- rejection and revocation). Merchant cannot write this evidence table.
CREATE TABLE pharmacy_operator_verification_events (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  request_id UUID NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK(new_status IN ('PENDING','VERIFIED','REJECTED','REVOKED')),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  authority_reference TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,request_id)
    REFERENCES pharmacy_operator_verification_requests(shop_id,id)
);
CREATE INDEX pharmacy_operator_event_history
 ON pharmacy_operator_verification_events(shop_id,request_id,recorded_at,id);
ALTER TABLE pharmacy_operator_verification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_operator_verification_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_operator_events_shop ON pharmacy_operator_verification_events FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON pharmacy_operator_verification_events FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_operator_verification_events TO ozzyl_app;
CREATE TRIGGER pharmacy_operator_event_immutable BEFORE UPDATE OR DELETE
 ON pharmacy_operator_verification_events FOR EACH ROW
 EXECUTE FUNCTION pharmacy092_events_immutable();

CREATE OR REPLACE FUNCTION pharmacy_post094_record_operator_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  INSERT INTO pharmacy_operator_verification_events(
     shop_id,request_id,previous_status,new_status,actor_user_id,authority_reference)
    VALUES(NEW.shop_id,NEW.id,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.status END,
      NEW.status,CASE WHEN TG_OP='INSERT' THEN NEW.requested_by ELSE NEW.verified_by END,
      NEW.authority_reference);
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_record_operator_transition() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_operator_transitions
 AFTER INSERT OR UPDATE ON pharmacy_operator_verification_requests
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_record_operator_transition();

-- An active operator approval is not valid without the latest independently
-- VERIFIED request. Revocation or rejection fences future SALES immediately.
CREATE OR REPLACE FUNCTION pharmacy_post094_guard_operator_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF NEW.active AND NOT EXISTS(
    SELECT 1 FROM pharmacy_operator_verification_requests v
      WHERE v.shop_id=NEW.shop_id AND v.operator_user_id=NEW.user_id
       AND v.status='VERIFIED' AND v.verified_by IS NOT NULL
       AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
       AND v.verified_at IS NOT NULL
       AND NOT EXISTS(
         SELECT 1 FROM pharmacy_operator_verification_requests later
           WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
            AND (later.requested_at,later.id)>(v.requested_at,v.id)
       )
  ) THEN
    RAISE EXCEPTION 'PHARMACY_INDEPENDENT_OPERATOR_VERIFICATION_REQUIRED'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_operator_approval() FROM PUBLIC;
CREATE TRIGGER pharmacy_post094_operator_approval_guard
 BEFORE INSERT OR UPDATE ON pharmacy_operator_approvals
 FOR EACH ROW EXECUTE FUNCTION pharmacy_post094_guard_operator_approval();
ALTER TABLE public.pharmacy_lot_custody_actions ADD COLUMN location_id uuid;
ALTER TABLE public.pharmacy_lot_custody_actions ADD CONSTRAINT pharmacy_g16_disposal_location_fk FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id);
ALTER TABLE public.pharmacy_lot_custody_actions ADD CONSTRAINT pharmacy_g16_disposal_location_kind CHECK(location_id IS NULL OR kind='DISPOSE');
GRANT SELECT,INSERT ON public.pharmacy_lot_custody_actions TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.pharmacy_lot_custody_actions TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT ON public.pharmacy_original_grn_cost_evidence TO ozzyl_g16_bill_poster;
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
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.pharmacy_lot_custody_actions x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.kind='DISPOSE'),0)=b.quarantined_pieces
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
    SELECT a.location_id,NULL::uuid,NULL::text,a.physical_delta
      FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=b.shop_id AND a.batch_id=b.id AND a.kind='DISPOSE'
     UNION ALL
     SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE','LOSS')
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
  PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
END $complete$;
CREATE OR REPLACE FUNCTION public.pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean; v_factor bigint:=1; v_quantity numeric; v_base bigint; v_selling_unit uuid;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
   IF session_user='ozzyl_app' AND NEW.kind='DAMAGE' AND NEW.delta_pieces<0 AND NEW.location_id IS NOT NULL
   AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
   AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text) THEN
    IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      JOIN public.pharmacy_operator_verification_requests v ON v.shop_id=a.shop_id AND v.operator_user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL
      AND v.status='VERIFIED' AND v.verified_at IS NOT NULL AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
       AND (later.requested_at,later.id)>(v.requested_at,v.id)) FOR SHARE OF a,m,v)
      THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
    RETURN NEW; END IF;

   IF NEW.kind='OUT' AND NEW.location_id IS NULL AND NEW.delta_pieces<0
      AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
      AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev
        WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE' AND ev.actor_user_id=NEW.actor_user_id
        AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
        AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
          WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id AND r.lane='LOSS'
            AND r.xmin::text=pg_current_xact_id()::text))
      THEN
       IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m
        ON m.shop_id=a.shop_id AND m.user_id=a.user_id WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
        AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL FOR SHARE OF a,m)
        THEN RAISE EXCEPTION 'G16_PHARMACY_LOSS_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
       RETURN NEW;
   END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
    IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
      OR session_user<>'ozzyl_app' OR NEW.kind<>'SALE' OR NEW.location_id IS NULL OR NEW.handover_line_id IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
        AND e.source_kind='SALE' AND e.source_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)
      OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
        AND NOT v.location_proven)
    THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SALE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  END IF;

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
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    -- The original invoice snapshot, not current catalog price or browser input,
    -- defines the indivisible selling increment. Separate complete packs may
    -- use different lots; a single pack must never blend batch identities.
    IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
      SELECT COALESCE(l.selling_factor,1),l.quantity,l.base_stock_units,l.selling_unit_id
        INTO v_factor,v_quantity,v_base,v_selling_unit FROM public.invoice_lines l
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        WHERE l.shop_id=NEW.shop_id AND l.id=NEW.invoice_line_id AND l.product_id=NEW.product_id
        AND l.unit_code='PCS' AND NOT i.tracked_order AND i.status='POSTED'
        AND l.xmin::text=pg_current_xact_id()::text AND i.xmin::text=pg_current_xact_id()::text
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL;
      IF NOT FOUND OR v_factor IS NULL OR v_factor<1 OR v_factor>1000000000
       OR v_quantity IS NULL OR v_quantity<1 OR v_quantity<>trunc(v_quantity)
       OR v_quantity*v_factor<>stock_needed
       OR (v_selling_unit IS NOT NULL AND v_base IS DISTINCT FROM stock_needed)
       OR (v_selling_unit IS NULL AND v_factor<>1)
      THEN RAISE EXCEPTION 'PHARMACY_LOCATION_WHOLE_UNIT_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') OR quarantined_pieces=0)
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
          OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=pharmacy_batches.shop_id
            AND v.product_id=pharmacy_batches.product_id AND v.batch_id=pharmacy_batches.id
            AND v.location_proven AND v.source_location_id=NEW.location_id))
       ORDER BY expires_on,id FOR UPDATE
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,(b.saleable_pieces/v_factor)*v_factor);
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
       AND (NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
          OR EXISTS(SELECT 1 FROM public.branch_transfer_events ev WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE'
            AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
            AND NEW.reason='G16 approved transfer loss '||ev.id::text
            AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
               WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id
                 AND r.lane='LOSS' AND r.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) OR (
       current_user='ozzyl_g16_bill_poster'
       AND (
         (NEW.kind='DAMAGE' AND (pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR (session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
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
       AND (NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
         OR (NEW.kind='DAMAGE' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND (NOT EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND base_units_per_unit<>1)
          OR EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND serial_tracking_enabled)
          OR (NEW.kind='DAMAGE' AND session_user='ozzyl_app' AND EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.physical_delta=NEW.delta_pieces AND a.location_id=NEW.location_id
       AND a.actor_user_id=NEW.actor_user_id AND a.xmin::text=pg_current_xact_id()::text
       AND e.source_kind='ADJUST' AND e.location_id=a.location_id AND e.actor_user_id=a.actor_user_id
       AND e.delta_physical_base=a.physical_delta AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)))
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
CREATE FUNCTION public.pharmacy_g16_dispose_lot(p_shop uuid,p_batch uuid,p_location uuid,p_revision bigint,p_pieces bigint,p_reason text,p_evidence text,p_actor uuid,p_session text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $dispose$
DECLARE p record; b record; s record; v_branch uuid; v_move uuid:=gen_random_uuid(); v_action uuid:=gen_random_uuid(); prod uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_pieces IS NULL OR p_pieces NOT BETWEEN 1 AND 1000000000 OR p_revision IS NULL OR p_revision<0
  OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300
  OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 8 AND 200
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND active AND kind='QUARANTINE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT product_id INTO prod FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=prod FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<>0 OR p.stock_on_hand<p_pieces
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=prod)
 OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=prod)
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=p_shop AND id=p_batch AND product_id=prod FOR UPDATE;
 IF NOT FOUND OR b.saleable_pieces<>0 OR b.quarantined_pieces<p_pieces
 OR NOT EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.batch_id=p_batch AND v.product_id=prod AND v.location_proven AND v.source_location_id=p_location AND v.transit_line_id IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_cost_evidence c WHERE c.shop_id=p_shop AND c.batch_id=p_batch AND c.product_id=prod)
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCAL_HELD_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location AND product_id=prod FOR UPDATE;
 IF NOT FOUND OR s.revision<>p_revision OR s.reserved_base<>0 OR s.physical_base<p_pieces
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_STALE_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 INSERT INTO public.pharmacy_lot_custody_actions(id,shop_id,product_id,batch_id,kind,pieces,saleable_delta,quarantine_delta,physical_delta,stock_movement_id,reason,evidence_reference,actor_user_id,location_id)
 VALUES(v_action,p_shop,prod,p_batch,'DISPOSE',p_pieces,0,-p_pieces,-p_pieces,v_move,btrim(p_reason),btrim(p_evidence),p_actor,p_location);
 UPDATE public.pharmacy_batches SET quarantined_pieces=quarantined_pieces-p_pieces WHERE shop_id=p_shop AND id=p_batch;
 UPDATE public.location_stock SET physical_base=physical_base-p_pieces,revision=revision+1 WHERE shop_id=p_shop AND location_id=p_location AND product_id=prod;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_location,prod,'ADJUST',v_action,s.physical_base,-p_pieces,s.physical_base-p_pieces,0,0,0,p_actor);
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_pieces,updated_at=now() WHERE shop_id=p_shop AND id=prod;
 INSERT INTO public.stock_movements(id,shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
 VALUES(v_move,p_shop,prod,p_actor,'DAMAGE',-p_pieces,p.stock_on_hand,p.stock_on_hand-p_pieces,btrim(p_reason),p_location);
 IF NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move AND product_id=prod AND physical_base=-p_pieces AND on_hand_after=p.stock_on_hand-p_pieces)
 OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=prod AND on_hand_base=p.stock_on_hand-p_pieces)
 THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail) VALUES(p_shop,p_actor,'PHARMACY_CONTROLLED_DISPOSAL',p_batch,jsonb_build_object('actionId',v_action,'movementId',v_move,'locationId',p_location,'pieces',p_pieces,'evidenceReference',p_evidence));
 RETURN v_action;
END $dispose$;
ALTER FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text) TO ozzyl_app;
