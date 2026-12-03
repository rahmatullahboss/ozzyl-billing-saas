-- AGENT 4 / 2026-11-23 / QA-ONLY FORWARD CANDIDATE.
-- DO NOT register, number, or apply to production without A00 migration admission.
-- Records an owner-declared manual follow-up against an ACTUALLY SOLD recalled lot.
-- Does not contact customers, verify delivery, change stock, grant dispensing
-- permission, recognize a refund, or create another finance/medicine ledger.
CREATE TABLE public.pharmacy_recall_manual_contacts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  contact_method text NOT NULL CHECK (contact_method IN ('PHONE','IN_PERSON','OTHER')),
  contact_outcome text NOT NULL CHECK (contact_outcome IN
    ('REACHED_REPORTED','NO_ANSWER','INVALID_CONTACT','FOLLOW_UP_NEEDED')),
  evidence_reference text NOT NULL CHECK (
    evidence_reference=btrim(evidence_reference)
    AND length(evidence_reference) BETWEEN 8 AND 240),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id,id),
  FOREIGN KEY (shop_id,batch_id) REFERENCES public.pharmacy_batches(shop_id,id)
    ON DELETE RESTRICT,
  FOREIGN KEY (shop_id,invoice_id) REFERENCES public.invoices(shop_id,id)
    ON DELETE RESTRICT
);
CREATE INDEX pharmacy_recall_contact_by_batch
 ON public.pharmacy_recall_manual_contacts(shop_id,batch_id,recorded_at DESC,id DESC);
CREATE INDEX pharmacy_recall_contact_by_invoice
 ON public.pharmacy_recall_manual_contacts(shop_id,invoice_id,recorded_at DESC,id DESC);

ALTER TABLE public.pharmacy_recall_manual_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_recall_manual_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_recall_contact_select ON public.pharmacy_recall_manual_contacts
 FOR SELECT TO ozzyl_app
 USING (shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY pharmacy_recall_contact_insert ON public.pharmacy_recall_manual_contacts
 FOR INSERT TO ozzyl_app
 WITH CHECK (shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);

CREATE FUNCTION public.pharmacy_validate_manual_recall_contact() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $check$
BEGIN
  IF TG_OP<>'INSERT' OR session_user<>'ozzyl_app'
     OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  THEN RAISE EXCEPTION 'PHARMACY_CONTACT_TENANT_DENIED' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.memberships m
    JOIN public.shops s ON s.id=m.shop_id
    WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
      AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL
      AND s.subscription_disabled_at IS NULL
      AND (s.subscription_mode='ONGOING' OR s.active_until>clock_timestamp())
    FOR SHARE OF m,s
  ) THEN RAISE EXCEPTION 'PHARMACY_CONTACT_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.pharmacy_batches b
    WHERE b.shop_id=NEW.shop_id AND b.id=NEW.batch_id AND b.recalled
    FOR SHARE
  ) THEN RAISE EXCEPTION 'PHARMACY_CONTACT_RECALL_REQUIRED' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.pharmacy_batch_events e
    JOIN public.stock_movements sm
      ON sm.shop_id=e.shop_id AND sm.id=e.stock_movement_id
      AND sm.product_id=e.product_id AND sm.kind='SALE'
    JOIN public.invoice_lines l
      ON l.shop_id=sm.shop_id AND l.id=sm.invoice_line_id
      AND l.product_id=e.product_id
    JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    WHERE e.shop_id=NEW.shop_id AND e.batch_id=NEW.batch_id
      AND e.kind='SALE' AND i.id=NEW.invoice_id
  ) THEN RAISE EXCEPTION 'PHARMACY_CONTACT_ORIGINAL_SALE_REQUIRED' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $check$;
REVOKE ALL ON FUNCTION public.pharmacy_validate_manual_recall_contact() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER pharmacy_validate_manual_recall_contact
 BEFORE INSERT ON public.pharmacy_recall_manual_contacts FOR EACH ROW
 EXECUTE FUNCTION public.pharmacy_validate_manual_recall_contact();

CREATE FUNCTION public.pharmacy_recall_manual_contact_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $immutable$
BEGIN
 RAISE EXCEPTION 'PHARMACY_CONTACT_IMMUTABLE' USING ERRCODE='42501';
END $immutable$;
REVOKE ALL ON FUNCTION public.pharmacy_recall_manual_contact_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER pharmacy_recall_manual_contact_immutable
 BEFORE UPDATE OR DELETE ON public.pharmacy_recall_manual_contacts FOR EACH ROW
 EXECUTE FUNCTION public.pharmacy_recall_manual_contact_immutable();
REVOKE ALL ON public.pharmacy_recall_manual_contacts FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.pharmacy_recall_manual_contacts TO ozzyl_app;
