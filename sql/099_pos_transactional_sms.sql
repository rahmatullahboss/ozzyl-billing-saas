-- POS-SMS-04 CANDIDATE ONLY. A00 allocates an unused migration number/manifest
-- entry AFTER POS-EMI-01 and POS-INVOICE-03 integration. NEVER run on production here.
-- Transactional messages are NOT G11 promotional campaigns or G11 consent.
-- No bearer invoice tokens or rendered text are persisted in the queue.
CREATE TABLE pos_sms_settings (
  shop_id uuid PRIMARY KEY REFERENCES shops(id),
  enabled boolean NOT NULL DEFAULT false,
  sender_identity text,
  approved_provider_account text,
  approved_provider text,
  provider_approved_at timestamptz,
  sender_approved_at timestamptz,
  shop_authorized_at timestamptz,
  language text NOT NULL DEFAULT 'bn' CHECK(language IN ('bn','en')),
  early_3_days boolean NOT NULL DEFAULT false,
  early_1_day boolean NOT NULL DEFAULT false,
  overdue_enabled boolean NOT NULL DEFAULT false,
  max_per_hour integer NOT NULL DEFAULT 20 CHECK(max_per_hour BETWEEN 1 AND 500),
  max_per_day integer NOT NULL DEFAULT 100 CHECK(max_per_day BETWEEN 1 AND 5000),
  monthly_cost_cap_minor bigint NOT NULL DEFAULT 0 CHECK(monthly_cost_cap_minor BETWEEN 0 AND 9007199254740991),
  template_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(jsonb_typeof(template_overrides)='object'),
  CHECK ((NOT enabled) OR
    (sender_identity IS NOT NULL AND approved_provider IS NOT NULL AND
     approved_provider_account IS NOT NULL AND provider_approved_at IS NOT NULL AND
     sender_approved_at IS NOT NULL AND shop_authorized_at IS NOT NULL))
);
CREATE UNIQUE INDEX pos_sms_provider_unique_shop_binding
  ON pos_sms_settings(approved_provider,approved_provider_account)
  WHERE approved_provider IS NOT NULL AND approved_provider_account IS NOT NULL;
CREATE TABLE pos_sms_suppressions (
  shop_id uuid NOT NULL REFERENCES shops(id),
  customer_id uuid NOT NULL,
  suppressed boolean NOT NULL DEFAULT true,
  consent_granted boolean NOT NULL DEFAULT false,
  consent_evidence_ref text,
  consent_recorded_at timestamptz,
  CHECK (NOT consent_granted OR (NOT suppressed AND
    length(btrim(consent_evidence_ref)) BETWEEN 8 AND 160 AND
    consent_recorded_at IS NOT NULL)),
  reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id),
  PRIMARY KEY(shop_id,customer_id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id)
);
CREATE TABLE pos_sms_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  emi_plan_id uuid,
  schedule_revision integer,
  installment_no integer,
  due_on date,
  event_type text NOT NULL CHECK(event_type IN
    ('SALE_CONFIRMED','EMI_DUE','EMI_EARLY_3','EMI_EARLY_1',
     'EMI_OVERDUE','PAYMENT_RECEIVED','EMI_COMPLETED')),
  source_key text NOT NULL CHECK(length(source_key) BETWEEN 1 AND 200),
  dedupe_key char(64) NOT NULL CHECK(dedupe_key ~ '^[0-9a-f]{64}$'),
  phone_sha256 char(64) NOT NULL CHECK(phone_sha256 ~ '^[0-9a-f]{64}$'),
  language text NOT NULL CHECK(language IN ('bn','en')),
  amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991),
  invoice_no text NOT NULL CHECK(length(invoice_no) BETWEEN 1 AND 64),
  state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN
    ('QUEUED','LEASED','AWAITING_RECEIPT','DELIVERED','RETRY',
     'FAILED','SUPPRESSED','UNKNOWN_ACCEPTANCE')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  last_error_code text,
  provider_account_ref text,
  provider_message_ref text,
  accepted_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz,
  actual_cost_minor bigint CHECK(actual_cost_minor BETWEEN 0 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,emi_plan_id) REFERENCES showroom_emi_plans(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,dedupe_key),
  CHECK ((emi_plan_id IS NULL AND schedule_revision IS NULL AND installment_no IS NULL AND due_on IS NULL)
    OR (emi_plan_id IS NOT NULL AND schedule_revision IS NOT NULL AND
        installment_no IS NOT NULL AND due_on IS NOT NULL)),
  CHECK ((state='LEASED' AND lease_token IS NOT NULL AND lease_until IS NOT NULL)
     OR (state<>'LEASED' AND lease_token IS NULL AND lease_until IS NULL))
);
CREATE INDEX pos_sms_due ON pos_sms_outbox(shop_id,next_attempt_at,id)
  WHERE state IN ('QUEUED','RETRY');
CREATE INDEX pos_sms_invoice_history ON pos_sms_outbox(shop_id,invoice_id,created_at DESC);
CREATE INDEX pos_sms_emi_history ON pos_sms_outbox(shop_id,emi_plan_id,created_at DESC)
  WHERE emi_plan_id IS NOT NULL;
CREATE UNIQUE INDEX pos_sms_provider_ack ON pos_sms_outbox(shop_id,provider_account_ref,provider_message_ref)
  WHERE provider_message_ref IS NOT NULL;
CREATE TABLE pos_sms_delivery_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  job_id uuid NOT NULL,
  provider_account_ref text NOT NULL,
  provider_event_id text NOT NULL CHECK(length(provider_event_id) BETWEEN 4 AND 200),
  payload_digest char(64) NOT NULL CHECK(payload_digest ~ '^[0-9a-f]{64}$'),
  provider_status text NOT NULL CHECK(provider_status IN ('SENT','DELIVERED','FAILED')),
  signature_verified boolean NOT NULL CHECK(signature_verified=true),
  cost_minor bigint CHECK(cost_minor BETWEEN 0 AND 9007199254740991),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(shop_id,provider_account_ref,provider_event_id),
  FOREIGN KEY(shop_id,job_id) REFERENCES pos_sms_outbox(shop_id,id)
);
CREATE TABLE pos_sms_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL,
  job_id uuid NOT NULL,
  attempt integer NOT NULL CHECK(attempt BETWEEN 1 AND 5),
  result text NOT NULL CHECK(result IN
    ('ACCEPTED','RETRYABLE_REJECTED','DEFINITIVE_REJECTED','UNKNOWN_ACCEPTANCE','LEASE_EXPIRED')),
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(shop_id,job_id,attempt),
  FOREIGN KEY(shop_id,job_id) REFERENCES pos_sms_outbox(shop_id,id)
);
CREATE INDEX pos_sms_receipt_cost ON pos_sms_delivery_receipts(shop_id,received_at);

-- Service queries MUST also scope by shop_id; FORCE RLS is mandatory.
ALTER TABLE pos_sms_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sms_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY pos_sms_settings_scope ON pos_sms_settings FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pos_sms_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sms_suppressions FORCE ROW LEVEL SECURITY;
CREATE POLICY pos_sms_suppressions_scope ON pos_sms_suppressions FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pos_sms_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sms_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY pos_sms_outbox_scope ON pos_sms_outbox FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pos_sms_delivery_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sms_delivery_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY pos_sms_delivery_receipts_scope ON pos_sms_delivery_receipts FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pos_sms_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_sms_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY pos_sms_attempts_scope ON pos_sms_attempts FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Normal shop service may read and append post-commit events in its canonical
-- invoice transaction. It MUST NOT be able to falsify provider delivery evidence.
REVOKE ALL ON pos_sms_settings,pos_sms_suppressions,pos_sms_outbox,
  pos_sms_delivery_receipts,pos_sms_attempts FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pos_sms_settings,pos_sms_suppressions TO ozzyl_app;
GRANT SELECT ON pos_sms_outbox TO ozzyl_app;
GRANT INSERT(shop_id,invoice_id,customer_id,emi_plan_id,
  schedule_revision,installment_no,due_on,event_type,source_key,dedupe_key,
  phone_sha256,language,amount_minor,invoice_no) ON pos_sms_outbox TO ozzyl_app;
-- A00 MUST provision a separate restricted dispatcher login + grants for
-- settings/update, claims, attempt recording and signed provider receipts.
-- Do not grant broad UPDATE/receipt writes to ozzyl_app.
