-- Proposed unnumbered Agent B candidate. Existing warranty rows remain immutable.
-- Carryover uses original effective coverage dates, not the replacement handover date;
-- actual new handover is still recorded by the original invoice/serial event authority.
ALTER TABLE public.electronics_serial_warranties
 ADD COLUMN carryover_from_warranty_id uuid,
 ADD COLUMN carryover_claim_id uuid,
 ADD CONSTRAINT serial_warranty_carryover_pair CHECK ((carryover_from_warranty_id IS NULL)=(carryover_claim_id IS NULL)),
 ADD CONSTRAINT serial_warranty_carryover_source_fk FOREIGN KEY(shop_id,carryover_from_warranty_id) REFERENCES public.electronics_serial_warranties(shop_id,id),
 ADD CONSTRAINT serial_warranty_carryover_claim_fk FOREIGN KEY(shop_id,carryover_claim_id) REFERENCES public.warranty_claims(shop_id,id);
CREATE UNIQUE INDEX serial_warranty_carryover_one_claim ON public.electronics_serial_warranties(shop_id,carryover_claim_id) WHERE carryover_claim_id IS NOT NULL;
CREATE FUNCTION public.serial_warranty_carryover_write_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF ROW(OLD.carryover_from_warranty_id,OLD.carryover_claim_id) IS DISTINCT FROM ROW(NEW.carryover_from_warranty_id,NEW.carryover_claim_id)
   THEN RAISE EXCEPTION 'SERIAL_WARRANTY_CARRYOVER_IMMUTABLE' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.carryover_claim_id IS NOT NULL THEN
   IF to_regrole('ozzyl_exchange_writer') IS NULL OR NOT pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
   THEN RAISE EXCEPTION 'SERIAL_WARRANTY_CARRYOVER_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
   IF to_regclass('public.g16_shop_authority') IS NOT NULL THEN
     IF EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE') THEN RAISE EXCEPTION 'SERIAL_WARRANTY_CARRYOVER_ACTIVE_UNCERTIFIED' USING ERRCODE='42501'; END IF;
   END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.serial_warranty_carryover_write_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER serial_warranty_carryover_write BEFORE INSERT OR UPDATE ON public.electronics_serial_warranties
 FOR EACH ROW EXECUTE FUNCTION public.serial_warranty_carryover_write_guard();
CREATE FUNCTION public.serial_warranty_carryover_commit_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE n record;
BEGIN
 IF NEW.carryover_claim_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO n FROM public.electronics_serial_warranties WHERE shop_id=NEW.shop_id AND id=NEW.id;
 IF to_regclass('public.g10_exchange_allocations') IS NULL THEN
  RAISE EXCEPTION 'SERIAL_WARRANTY_CARRYOVER_ALLOCATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
   SELECT 1 FROM public.electronics_serial_warranties w
   JOIN public.warranty_claims c ON c.shop_id=w.shop_id AND c.id=n.carryover_claim_id AND c.serial_unit_id=w.unit_id AND c.serial_invoice_line_id=w.invoice_line_id
   JOIN public.electronics_serial_units old_u ON old_u.shop_id=w.shop_id AND old_u.id=w.unit_id
   JOIN public.electronics_serial_units new_u ON new_u.shop_id=w.shop_id AND new_u.id=n.unit_id
   JOIN public.invoice_lines old_l ON old_l.shop_id=w.shop_id AND old_l.id=w.invoice_line_id
   JOIN public.invoice_lines new_l ON new_l.shop_id=w.shop_id AND new_l.id=n.invoice_line_id
   JOIN public.g10_exchange_allocations a ON a.shop_id=w.shop_id AND a.original_invoice_id=old_l.invoice_id AND a.replacement_invoice_id=new_l.invoice_id
   WHERE w.shop_id=n.shop_id AND w.id=n.carryover_from_warranty_id AND w.id<>n.id
   AND old_u.id<>new_u.id AND old_u.product_id=new_u.product_id AND old_u.state='RETURN_NONSTOCK' AND old_u.invoice_line_id=w.invoice_line_id
   AND new_u.state='DELIVERED' AND new_u.invoice_line_id=n.invoice_line_id
   AND c.status='RESOLVED' AND w.started_at<=c.created_at AND (w.brand_expires_at>c.created_at OR w.shop_expires_at>c.created_at)
   AND (w.brand_expires_at>transaction_timestamp() OR w.shop_expires_at>transaction_timestamp())
   AND ROW(n.brand,n.model,n.brand_warranty_months,n.shop_warranty_months,n.brand_terms,n.shop_terms,n.started_at,n.brand_expires_at,n.shop_expires_at)
      IS NOT DISTINCT FROM ROW(w.brand,w.model,w.brand_warranty_months,w.shop_warranty_months,w.brand_terms,w.shop_terms,w.started_at,w.brand_expires_at,w.shop_expires_at)
   AND a.xmin::text=pg_current_xact_id()::text
   AND EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=a.shop_id AND r.id=a.original_refund_id AND r.invoice_id=a.original_invoice_id AND r.partial_return_id=a.original_return_id AND r.method='EXCHANGE_CREDIT' AND r.amount_minor=a.allocated_minor)
   AND EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=a.shop_id AND p.id=a.replacement_payment_id AND p.invoice_id=a.replacement_invoice_id AND p.method='EXCHANGE_CREDIT' AND p.amount_minor=a.allocated_minor)
   AND EXISTS(SELECT 1 FROM public.warranty_claim_events e WHERE e.shop_id=c.shop_id AND e.claim_id=c.id AND e.status='REPLACEMENT_APPROVED')
   AND EXISTS(SELECT 1 FROM public.warranty_claim_events e WHERE e.shop_id=c.shop_id AND e.claim_id=c.id AND e.status='RESOLVED' AND e.actor_user_id=a.actor_user_id AND e.xmin::text=pg_current_xact_id()::text)
   AND EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=w.shop_id AND e.unit_id=old_u.id AND e.invoice_line_id=w.invoice_line_id AND e.event_type='RETURNED' AND e.xmin::text=pg_current_xact_id()::text)
   AND EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=w.shop_id AND e.unit_id=new_u.id AND e.invoice_line_id=n.invoice_line_id AND e.event_type='DELIVERED' AND e.xmin::text=pg_current_xact_id()::text)
   AND NOT EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=w.shop_id AND p.invoice_id=new_l.invoice_id AND p.method<>'EXCHANGE_CREDIT')
 ) THEN RAISE EXCEPTION 'SERIAL_WARRANTY_CARRYOVER_ORIGINAL_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $guard$;
REVOKE ALL ON FUNCTION public.serial_warranty_carryover_commit_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER serial_warranty_carryover_commit AFTER INSERT ON public.electronics_serial_warranties
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.carryover_claim_id IS NOT NULL)
 EXECUTE FUNCTION public.serial_warranty_carryover_commit_guard();
