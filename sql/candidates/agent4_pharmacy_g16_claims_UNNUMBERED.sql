-- Agent 4 P0: proposed only. Original G16 reservation event is the stock
-- authority; this is immutable batch attribution, never a second stock balance.
-- Requires the full A00 110-candidate schema. A00 owns migration admission.
CREATE TABLE public.pharmacy_g16_reservation_evidence(
  shop_id uuid NOT NULL,
  location_event_id uuid NOT NULL,
  invoice_line_id uuid NOT NULL,
  product_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  delta_reserved_base bigint NOT NULL CHECK(delta_reserved_base<>0 AND abs(delta_reserved_base)<=1000000000),
  PRIMARY KEY(shop_id,location_event_id,batch_id),
  FOREIGN KEY(shop_id,location_event_id)
    REFERENCES public.location_stock_events(shop_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(shop_id,invoice_line_id) REFERENCES public.invoice_lines(shop_id,id),
  FOREIGN KEY(shop_id,product_id,batch_id) REFERENCES public.pharmacy_batches(shop_id,product_id,id),
  FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id)
);
ALTER TABLE public.pharmacy_g16_reservation_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_g16_reservation_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_g16_claim_shop ON public.pharmacy_g16_reservation_evidence
  USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.pharmacy_g16_reservation_evidence FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.pharmacy_g16_reservation_evidence TO ozzyl_app,ozzyl_g16_bill_poster,ozzyl_g16_pharmacy_verifier;
GRANT INSERT ON public.pharmacy_g16_reservation_evidence TO ozzyl_g16_bill_poster;
CREATE TRIGGER pharmacy_g16_claim_immutable BEFORE UPDATE OR DELETE ON public.pharmacy_g16_reservation_evidence
  FOR EACH ROW EXECUTE FUNCTION public.pharmacy092_events_immutable();

CREATE VIEW public.pharmacy_g16_batch_claims WITH (security_invoker=true,security_barrier=true) AS
 SELECT shop_id,invoice_line_id,product_id,batch_id,location_id,
    sum(delta_reserved_base)::bigint AS reserved_base
 FROM public.pharmacy_g16_reservation_evidence
 GROUP BY shop_id,invoice_line_id,product_id,batch_id,location_id
 HAVING sum(delta_reserved_base)<>0;
REVOKE ALL ON public.pharmacy_g16_batch_claims FROM PUBLIC;
GRANT SELECT ON public.pharmacy_g16_batch_claims TO ozzyl_app,ozzyl_g16_bill_poster,ozzyl_g16_pharmacy_verifier;

-- Existing restricted G16 bill poster needs read-only access to independently
-- verified operator status; app users obtain no new direct privileges.
GRANT SELECT ON public.pharmacy_global_authority,public.pharmacy_operator_approvals,
  public.pharmacy_operator_verification_requests,public.memberships TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.pharmacy_g16_attribute_original_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $claim$
DECLARE
  v_line record; v_batch record; v_remaining bigint; v_take bigint; v_line_id uuid; v_factor bigint;
BEGIN
 IF NEW.source_kind NOT IN('RESERVE','HANDOVER','RELEASE')
   OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 IF NEW.source_kind='HANDOVER' THEN
   SELECT hl.invoice_line_id INTO v_line_id FROM public.invoice_handover_lines hl
   JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
   WHERE hl.shop_id=NEW.shop_id AND hl.id=NEW.source_id
     AND h.actor_user_id=NEW.actor_user_id AND hl.xmin::text=pg_current_xact_id()::text;
 ELSE
   v_line_id:=NEW.source_id;
 END IF;
 SELECT l.*,i.tracked_order,i.status,i.cashier_user_id,i.issue_branch_id INTO v_line
 FROM public.invoice_lines l JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 WHERE l.shop_id=NEW.shop_id AND l.id=v_line_id AND l.product_id=NEW.product_id
   AND l.source_location_id=NEW.location_id;
 IF NOT FOUND OR v_line.tracked_order IS DISTINCT FROM true OR v_line.status<>'POSTED'
   OR v_line.unit_code<>'PCS' OR v_line.reserved_pieces<0
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_CLAIM_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
 v_remaining:=abs(NEW.delta_reserved_base);
 v_factor:=COALESCE(v_line.selling_factor,1);
 IF v_factor<1 OR v_factor>1000000000 OR v_remaining%v_factor<>0
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_SEALED_UNIT_INVALID' USING ERRCODE='23514'; END IF;
 IF v_remaining<1 OR v_remaining>1000000000
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_QUANTITY_INVALID' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='RESERVE' THEN
   IF NEW.delta_reserved_base<=0 OR NEW.delta_physical_base<>0
     OR v_line.cashier_user_id<>NEW.actor_user_id OR v_line.reserved_pieces<>v_remaining
     OR NOT EXISTS(SELECT 1 FROM public.line_location_reservations l WHERE l.shop_id=NEW.shop_id
       AND l.invoice_line_id=v_line_id AND l.source_location_id=NEW.location_id
       AND l.reserved_base=v_remaining AND l.xmin::text=pg_current_xact_id()::text)
     OR EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DUPLICATE_OR_UNPROVEN_RESERVE' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_global_authority g
     JOIN public.pharmacy_product_controls c ON c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id
     JOIN public.pharmacy_operator_approvals a ON a.shop_id=c.shop_id AND a.user_id=NEW.actor_user_id
     JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
     JOIN public.pharmacy_operator_verification_requests v ON v.shop_id=a.shop_id AND v.operator_user_id=a.user_id
     WHERE g.singleton_id=1 AND g.approved AND c.enabled AND c.legal_class='OTC'
       AND c.regulatory_verified_at IS NOT NULL AND c.approved_at IS NOT NULL
       AND a.active AND m.active AND m.invite_revoked_at IS NULL AND m.role IN('OWNER','CASHIER')
       AND v.status='VERIFIED' AND v.verified_at IS NOT NULL AND v.verified_by<>v.operator_user_id
       AND v.verified_by<>v.requested_by AND NOT EXISTS(
       SELECT 1 FROM public.pharmacy_operator_verification_requests later
       WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
         AND (later.requested_at,later.id)>(v.requested_at,v.id))
   ) THEN RAISE EXCEPTION 'PHARMACY_G16_OPERATOR_NOT_VERIFIED' USING ERRCODE='42501'; END IF;
   FOR v_batch IN SELECT b.id,
       GREATEST(0,b.saleable_pieces-COALESCE((SELECT sum(c.reserved_base)
         FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=b.shop_id AND c.batch_id=b.id),0))::bigint AS free_base
     FROM public.pharmacy_batches b JOIN public.g16_pharmacy_lot_location v
       ON v.shop_id=b.shop_id AND v.product_id=b.product_id AND v.batch_id=b.id
     WHERE b.shop_id=NEW.shop_id AND b.product_id=NEW.product_id
       AND b.saleable_pieces>0 AND b.quarantined_pieces=0 AND NOT b.recalled
       AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
       AND v.location_proven AND v.transit_line_id IS NULL AND v.source_location_id=NEW.location_id
     ORDER BY b.expires_on,b.id FOR UPDATE OF b
   LOOP
     EXIT WHEN v_remaining=0;
     v_take:=LEAST(v_remaining,(v_batch.free_base/v_factor)*v_factor);
     IF v_take<1 THEN CONTINUE; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence
      (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
     VALUES(NEW.shop_id,NEW.id,v_line_id,NEW.product_id,v_batch.id,NEW.location_id,v_take);
     v_remaining:=v_remaining-v_take;
   END LOOP;
 ELSIF NEW.source_kind='HANDOVER' THEN
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>NEW.delta_reserved_base
   THEN RAISE EXCEPTION 'PHARMACY_G16_HANDOVER_EVENT_MISMATCH' USING ERRCODE='23514'; END IF;
   FOR v_batch IN SELECT e.batch_id AS id,sum(e.pieces)::bigint AS used_base
     FROM public.pharmacy_batch_events e JOIN public.stock_movements m
       ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
     WHERE e.shop_id=NEW.shop_id AND e.kind='SALE'
       AND m.handover_line_id=NEW.source_id AND m.invoice_line_id=v_line_id
       AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
       AND m.actor_user_id=NEW.actor_user_id AND m.xmin::text=pg_current_xact_id()::text
     GROUP BY e.batch_id
   LOOP
     IF v_batch.used_base>v_remaining OR v_batch.used_base>COALESCE((
       SELECT c.reserved_base FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id
         AND c.batch_id=v_batch.id AND c.location_id=NEW.location_id),0)
     THEN RAISE EXCEPTION 'PHARMACY_G16_HANDOVER_UNRESERVED_BATCH' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence
      (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
     VALUES(NEW.shop_id,NEW.id,v_line_id,NEW.product_id,v_batch.id,NEW.location_id,-v_batch.used_base);
     v_remaining:=v_remaining-v_batch.used_base;
   END LOOP;
 ELSE
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>0 OR v_line.reserved_pieces<>0
     OR EXISTS(SELECT 1 FROM public.line_location_reservations c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
   FOR v_batch IN SELECT c.batch_id AS id,c.reserved_base AS used_base
      FROM public.pharmacy_g16_batch_claims c
      WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=v_line_id
        AND c.location_id=NEW.location_id ORDER BY c.batch_id
   LOOP
     IF v_batch.used_base<1 OR v_batch.used_base>v_remaining
     THEN RAISE EXCEPTION 'PHARMACY_G16_RELEASE_OVERFLOW' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence
      (shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
     VALUES(NEW.shop_id,NEW.id,v_line_id,NEW.product_id,v_batch.id,NEW.location_id,-v_batch.used_base);
     v_remaining:=v_remaining-v_batch.used_base;
   END LOOP;
 END IF;
 IF v_remaining<>0
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_SHORTFALL' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $claim$;
ALTER FUNCTION public.pharmacy_g16_attribute_original_claim() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_attribute_original_claim() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER zz_pharmacy_g16_claim_delta BEFORE INSERT ON public.location_stock_events
  FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_attribute_original_claim();

CREATE FUNCTION public.pharmacy_g16_claim_conservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $proof$
DECLARE v_line uuid;
BEGIN
 IF NEW.source_kind NOT IN('RESERVE','HANDOVER','RELEASE')
  OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RETURN NULL; END IF;
 IF COALESCE((SELECT sum(delta_reserved_base) FROM public.pharmacy_g16_reservation_evidence
   WHERE shop_id=NEW.shop_id AND location_event_id=NEW.id),0)<>NEW.delta_reserved_base
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_CLAIM_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c
     JOIN public.pharmacy_batches b ON b.shop_id=c.shop_id AND b.id=c.batch_id AND b.product_id=c.product_id
     JOIN public.g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id AND v.product_id=b.product_id
     WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id AND
       (c.reserved_base<0
        OR (CASE WHEN b.recalled OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
          THEN c.reserved_base>b.saleable_pieces+b.quarantined_pieces
          ELSE c.reserved_base>b.saleable_pieces OR b.quarantined_pieces<>0 END)
        OR NOT v.location_proven OR v.source_location_id<>c.location_id OR v.transit_line_id IS NOT NULL))
 OR EXISTS(SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id
    AND r.reserved_base<>COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=r.shop_id AND c.invoice_line_id=r.invoice_line_id
         AND c.product_id=r.product_id AND c.location_id=r.source_location_id),0))
 OR EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=NEW.shop_id AND s.product_id=NEW.product_id
    AND s.reserved_base<>COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=s.shop_id AND c.product_id=s.product_id AND c.location_id=s.location_id),0))
 THEN RAISE EXCEPTION 'PHARMACY_G16_CLAIM_CONSERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $proof$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_claim_conservation() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER pharmacy_g16_claim_conservation AFTER INSERT ON public.location_stock_events
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_claim_conservation();

-- Preserve the exact existing G16 location guard, adding only original claim events.
DO $patch$
DECLARE f text; needle text:= $old$ IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;$old$;
 replacement text:= $new$
 IF session_user='ozzyl_app' AND NEW.shop_id IS NOT DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
  AND NEW.source_kind IN('RESERVE','HANDOVER','RELEASE') AND NEW.delta_reserved_base<>0
  AND ((NEW.source_kind IN('RESERVE','RELEASE') AND NEW.delta_physical_base=0)
    OR (NEW.source_kind='HANDOVER' AND NEW.delta_physical_base=NEW.delta_reserved_base))
 THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;$new$;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_location_guard()'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'AGENT4_G16_LOCATION_GUARD_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;

-- Read only the additional policy fields needed by the existing NOLOGIN verifier.
GRANT SELECT(recalled,expires_on) ON public.pharmacy_batches TO ozzyl_g16_pharmacy_verifier;
-- Reserve never mutates physical quantities. Reconcile the original verifier
-- against immutable batch claims rather than treating reserved stock as absent.
DO $patch$
DECLARE f text; a text; b text;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_verify_product(uuid,uuid)'::regprocedure) INTO f;
 a:='s.reserved_base<>0';
 b:=$r$s.reserved_base<>COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
    WHERE c.shop_id=s.shop_id AND c.product_id=s.product_id AND c.location_id=s.location_id),0)$r$;
 IF (length(f)-length(replace(f,a,'')))/length(a)<>1
 THEN RAISE EXCEPTION 'AGENT4_G16_LOCATION_RESERVE_PARITY_REQUIRED'; END IF;
 f:=replace(f,a,b);
 a:='p.reserved_pieces=0';
 b:=$r$p.reserved_pieces=COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
      WHERE c.shop_id=p.shop_id AND c.product_id=p.id),0)$r$;
 IF (length(f)-length(replace(f,a,'')))/length(a)<>1
 THEN RAISE EXCEPTION 'AGENT4_G16_GLOBAL_RESERVE_PARITY_REQUIRED'; END IF;
 f:=replace(f,a,b);
 -- Every original physical writer invokes this existing verifier. Validate
 -- aggregate exact-batch claims as well as the location/global totals so
 -- an unrelated free lot cannot conceal a moved or consumed claimed lot.
 a:='IF EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v';
 b:=$r$IF EXISTS(
   SELECT 1 FROM (
     SELECT c.shop_id,c.product_id,c.batch_id,c.location_id,sum(c.reserved_base) AS reserved_base
     FROM public.pharmacy_g16_batch_claims c
     WHERE c.shop_id=p_shop AND c.product_id=p_product
     GROUP BY c.shop_id,c.product_id,c.batch_id,c.location_id
   ) c
   LEFT JOIN public.pharmacy_batches pb ON pb.shop_id=c.shop_id AND pb.product_id=c.product_id AND pb.id=c.batch_id
   LEFT JOIN public.g16_pharmacy_lot_location v ON v.shop_id=c.shop_id AND v.product_id=c.product_id AND v.batch_id=c.batch_id
   WHERE c.reserved_base<=0 OR pb.id IS NULL OR v.batch_id IS NULL
     OR v.location_proven IS DISTINCT FROM true OR v.source_location_id IS DISTINCT FROM c.location_id
     OR v.transit_line_id IS NOT NULL
     OR CASE WHEN pb.recalled OR pb.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
       THEN c.reserved_base>pb.saleable_pieces+pb.quarantined_pieces
       ELSE c.reserved_base>pb.saleable_pieces OR pb.quarantined_pieces<>0 END
 ) OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v$r$;
 IF (length(f)-length(replace(f,a,'')))/length(a)<>1
 THEN RAISE EXCEPTION 'AGENT4_G16_BATCH_CLAIM_VERIFIER_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,a,b);
END $patch$;

-- Original whole-lot transfer is serialized on the same product row as claim
-- attribution. Return the existing domain conflict before writing evidence.
DO $patch$
DECLARE f text; a text:='total:=total+v.saleable_pieces;'; b text:=$r$
   IF EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c
      WHERE c.shop_id=p_shop AND c.product_id=p.product_id AND c.batch_id=bid)
   THEN RAISE EXCEPTION 'G16_PHARMACY_BATCH_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
   total:=total+v.saleable_pieces;$r$;
BEGIN
 SELECT pg_get_functiondef('public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,a,'')))/length(a)<>1
 THEN RAISE EXCEPTION 'AGENT4_G16_TRANSFER_CLAIM_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,a,b);
END $patch$;
