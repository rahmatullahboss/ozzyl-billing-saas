-- POS-EMI-01 candidate. A00 MUST allocate a forward-only migration number and
-- add it to migration-manifest.ts after conflict review. Do not apply live.
-- No INSERT/UPDATE/DELETE to canonical invoice/payment/refund writers here.
CREATE TABLE showroom_emi_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  invoice_id uuid NOT NULL,
  original_total_minor bigint NOT NULL CHECK (original_total_minor BETWEEN 1 AND 9007199254740991),
  original_paid_minor bigint NOT NULL CHECK (original_paid_minor BETWEEN 0 AND original_total_minor),
  original_principal_minor bigint NOT NULL CHECK (original_principal_minor BETWEEN 1 AND 9007199254740991),
  original_frequency text NOT NULL CHECK (original_frequency IN ('WEEKLY','MONTHLY')),
  original_first_due_on date NOT NULL,
  original_installment_count integer NOT NULL CHECK (original_installment_count BETWEEN 1 AND 60),
  current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision > 0),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES users(id),
  cancellation_reason text,
  CHECK (original_principal_minor=original_total_minor-original_paid_minor),
  CHECK ((status='ACTIVE' AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancellation_reason IS NULL)
      OR (status='CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
          AND length(btrim(cancellation_reason)) BETWEEN 8 AND 300)),
  FOREIGN KEY (shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,invoice_id)
);
CREATE UNIQUE INDEX showroom_emi_one_active_per_invoice
  ON showroom_emi_plans(shop_id,invoice_id) WHERE status='ACTIVE';
CREATE INDEX showroom_emi_plan_shop_invoice ON showroom_emi_plans(shop_id,invoice_id,created_at DESC);

CREATE TABLE showroom_emi_revisions (
  shop_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  revision_no integer NOT NULL CHECK (revision_no>0),
  frequency text NOT NULL CHECK (frequency IN ('WEEKLY','MONTHLY')),
  first_due_on date NOT NULL,
  installment_count integer NOT NULL CHECK (installment_count BETWEEN 1 AND 60),
  principal_minor bigint NOT NULL CHECK (principal_minor BETWEEN 1 AND 9007199254740991),
  paid_baseline_minor bigint NOT NULL CHECK (paid_baseline_minor BETWEEN 0 AND 9007199254740991),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 8 AND 300),
  PRIMARY KEY(shop_id,plan_id,revision_no),
  FOREIGN KEY(shop_id,plan_id) REFERENCES showroom_emi_plans(shop_id,id)
);
CREATE TABLE showroom_emi_installments (
  shop_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  revision_no integer NOT NULL,
  installment_no integer NOT NULL CHECK (installment_no BETWEEN 1 AND 60),
  due_on date NOT NULL,
  due_minor bigint NOT NULL CHECK (due_minor BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY (shop_id,plan_id,revision_no,installment_no),
  FOREIGN KEY (shop_id,plan_id,revision_no)
    REFERENCES showroom_emi_revisions(shop_id,plan_id,revision_no)
);
CREATE INDEX showroom_emi_due_scan ON showroom_emi_installments(shop_id,due_on,plan_id,revision_no);
CREATE TABLE showroom_emi_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('CREATED','RESCHEDULED','CANCELLED')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 8 AND 300),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,plan_id,invoice_id)
    REFERENCES showroom_emi_plans(shop_id,id,invoice_id)
);
CREATE INDEX showroom_emi_event_history ON showroom_emi_events(shop_id,plan_id,created_at,id);

-- Original plan terms and EVERY revision/installment/event are immutable.
CREATE FUNCTION showroom_emi_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'EMI agreement history is immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER showroom_emi_revision_immutable BEFORE UPDATE OR DELETE ON showroom_emi_revisions
 FOR EACH ROW EXECUTE FUNCTION showroom_emi_immutable();
CREATE TRIGGER showroom_emi_installment_immutable BEFORE UPDATE OR DELETE ON showroom_emi_installments
 FOR EACH ROW EXECUTE FUNCTION showroom_emi_immutable();
CREATE TRIGGER showroom_emi_event_immutable BEFORE UPDATE OR DELETE ON showroom_emi_events
 FOR EACH ROW EXECUTE FUNCTION showroom_emi_immutable();
CREATE FUNCTION showroom_emi_plan_original_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  RAISE EXCEPTION 'EMI agreements cannot be deleted' USING ERRCODE='23514';
 END IF;
 IF (NEW.id,NEW.shop_id,NEW.invoice_id,NEW.original_total_minor,NEW.original_paid_minor,
     NEW.original_principal_minor,NEW.original_frequency,NEW.original_first_due_on,
     NEW.original_installment_count,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM
    (OLD.id,OLD.shop_id,OLD.invoice_id,OLD.original_total_minor,OLD.original_paid_minor,
     OLD.original_principal_minor,OLD.original_frequency,OLD.original_first_due_on,
     OLD.original_installment_count,OLD.created_by,OLD.created_at)
 THEN RAISE EXCEPTION 'Cannot rewrite original EMI agreement' USING ERRCODE='23514'; END IF;
 IF OLD.status='CANCELLED' THEN
  RAISE EXCEPTION 'Cannot reactivate cancelled EMI agreement' USING ERRCODE='23514';
 END IF;
 IF NEW.status='ACTIVE' AND (NEW.current_revision<>OLD.current_revision+1 OR
   NEW.cancelled_at IS NOT NULL) THEN
  RAISE EXCEPTION 'Invalid EMI revision transition' USING ERRCODE='23514';
 END IF;
 IF NEW.status='CANCELLED' AND NEW.current_revision<>OLD.current_revision THEN
  RAISE EXCEPTION 'Cancellation cannot revise terms' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER showroom_emi_plan_terms_immutable BEFORE UPDATE OR DELETE ON showroom_emi_plans
 FOR EACH ROW EXECUTE FUNCTION showroom_emi_plan_original_immutable();

-- Hard tenant isolation. Service additionally scopes EVERY query by shop_id.
ALTER TABLE showroom_emi_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE showroom_emi_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY showroom_emi_plans_shop_scope ON showroom_emi_plans FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE showroom_emi_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE showroom_emi_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY showroom_emi_revisions_shop_scope ON showroom_emi_revisions FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE showroom_emi_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE showroom_emi_installments FORCE ROW LEVEL SECURITY;
CREATE POLICY showroom_emi_installments_shop_scope ON showroom_emi_installments FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE showroom_emi_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE showroom_emi_events FORCE ROW LEVEL SECURITY;
CREATE POLICY showroom_emi_events_shop_scope ON showroom_emi_events FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON showroom_emi_plans,showroom_emi_revisions,
 showroom_emi_installments,showroom_emi_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON showroom_emi_plans,showroom_emi_revisions,
 showroom_emi_installments,showroom_emi_events TO ozzyl_app;
GRANT UPDATE(current_revision,status,cancelled_at,cancelled_by,cancellation_reason)
 ON showroom_emi_plans TO ozzyl_app;
