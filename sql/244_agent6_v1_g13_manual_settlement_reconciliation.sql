-- G13: provider-independent MANUALLY IMPORTED statement evidence.
-- Does NOT authenticate a bank/PSP, post a payment, execute a payout or mutate the source ledgers.
-- G13 PROVISIONAL 074, pending A00 sequential 066-073 registration and release approval.
-- NEVER register/execute this unreviewed 074 file in production.
-- Old conflicting 065 G13 filename is intentionally absent from this branch.
CREATE TABLE g13_statement_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  provider_code TEXT NOT NULL CHECK(provider_code ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  rail TEXT NOT NULL CHECK(rail IN ('BANK','MOBILE')),
  account_label TEXT NOT NULL CHECK(length(btrim(account_label)) BETWEEN 2 AND 80),
  statement_sha256 TEXT NOT NULL CHECK(statement_sha256 ~ '^[0-9a-f]{64}$'),
  currency TEXT NOT NULL DEFAULT 'BDT' CHECK(currency='BDT'),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL CHECK(period_end>=period_start),
  imported_by UUID NOT NULL REFERENCES users(id),
  imported_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  evidence_class TEXT NOT NULL DEFAULT 'OPERATOR_IMPORTED_UNVERIFIED'
    CHECK(evidence_class='OPERATOR_IMPORTED_UNVERIFIED'),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,provider_code,rail,account_label,statement_sha256)
);
CREATE INDEX g13_statement_imports_shop_day
  ON g13_statement_imports(shop_id,imported_at DESC,id);

CREATE TABLE g13_statement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  import_id UUID NOT NULL,
  row_no INTEGER NOT NULL CHECK(row_no BETWEEN 1 AND 1000),
  provider_reference TEXT NOT NULL CHECK(length(btrim(provider_reference)) BETWEEN 3 AND 160),
  direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),
  entry_kind TEXT NOT NULL CHECK(entry_kind IN ('POSTED','PENDING','PARTIAL','FAILED','REVERSAL')),
  failure_code TEXT CHECK(failure_code IS NULL OR length(btrim(failure_code)) BETWEEN 3 AND 80),
  reverses_reference TEXT CHECK(reverses_reference IS NULL OR length(btrim(reverses_reference)) BETWEEN 3 AND 160),
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  fee_minor BIGINT NOT NULL DEFAULT 0 CHECK(fee_minor BETWEEN 0 AND 9007199254740991),
  settled_on DATE NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,import_id) REFERENCES g13_statement_imports(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,import_id,row_no),
  CHECK((entry_kind='REVERSAL')=(reverses_reference IS NOT NULL)),
  CHECK((entry_kind='FAILED')=(failure_code IS NOT NULL)),
  CHECK(entry_kind='POSTED' OR fee_minor=0),
  CHECK(direction='IN' OR amount_minor>fee_minor)
);
CREATE INDEX g13_statement_lines_lookup
  ON g13_statement_lines(shop_id,import_id,row_no);
-- Bounded lookup for duplicate/reversal exceptions across imports.
CREATE INDEX g13_posted_reference_lookup
  ON g13_statement_lines(shop_id,upper(btrim(provider_reference)))
  WHERE entry_kind='POSTED';
CREATE INDEX g13_reversal_reference_lookup
  ON g13_statement_lines(shop_id,upper(btrim(reverses_reference)))
  WHERE entry_kind='REVERSAL';

CREATE TABLE g13_match_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  statement_line_id UUID NOT NULL,
  source_kind TEXT NOT NULL CHECK(source_kind IN
    ('INVOICE_PAYMENT','REFUND_RECORD','EXPENSE_PAYMENT','SUPPLIER_PAYMENT','SUPPLIER_REFUND_RECEIPT')),
  source_id UUID NOT NULL,
  event_kind TEXT NOT NULL CHECK(event_kind IN ('MATCH','MATCH_REVERSED')),
  original_match_id UUID,
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  reviewed_by UUID NOT NULL REFERENCES users(id),
  review_reason TEXT NOT NULL CHECK(length(btrim(review_reason)) BETWEEN 8 AND 300),
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  evidence_class TEXT NOT NULL DEFAULT 'MANUAL_MATCH_NOT_PROVIDER_VERIFIED'
    CHECK(evidence_class='MANUAL_MATCH_NOT_PROVIDER_VERIFIED'),
  FOREIGN KEY(shop_id,statement_line_id) REFERENCES g13_statement_lines(shop_id,id),
  FOREIGN KEY(shop_id,original_match_id) REFERENCES g13_match_events(shop_id,id),
  UNIQUE(shop_id,id),
  CHECK((event_kind='MATCH_REVERSED')=(original_match_id IS NOT NULL))
);
-- No duplicate link even after reversal; replacement requires separate audited policy.
CREATE UNIQUE INDEX g13_one_match_per_statement
  ON g13_match_events(shop_id,statement_line_id) WHERE event_kind='MATCH';
CREATE UNIQUE INDEX g13_one_match_per_source
  ON g13_match_events(shop_id,source_kind,source_id) WHERE event_kind='MATCH';
CREATE UNIQUE INDEX g13_one_reversal_per_match
  ON g13_match_events(shop_id,original_match_id) WHERE event_kind='MATCH_REVERSED';
CREATE INDEX g13_match_events_history
  ON g13_match_events(shop_id,reviewed_at DESC,id);

CREATE TABLE g13_provider_event_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  provider_code TEXT NOT NULL CHECK(provider_code ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  merchant_account_key TEXT NOT NULL CHECK(length(merchant_account_key) BETWEEN 2 AND 160),
  provider_event_id TEXT NOT NULL CHECK(length(provider_event_id) BETWEEN 1 AND 160),
  provider_reference TEXT NOT NULL CHECK(length(provider_reference) BETWEEN 3 AND 160),
  transaction_kind TEXT NOT NULL CHECK(transaction_kind IN ('PAYMENT','REFUND')),
  provider_status TEXT NOT NULL CHECK(provider_status IN ('PENDING','SUCCEEDED','FAILED','REVERSED')),
  gross_minor BIGINT NOT NULL CHECK(gross_minor BETWEEN 1 AND 9007199254740991),
  fee_minor BIGINT NOT NULL CHECK(fee_minor BETWEEN 0 AND 9007199254740991),
  settlement_reference TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  event_sha256 TEXT NOT NULL CHECK(event_sha256 ~ '^[0-9a-f]{64}$'),
  approved_contract_id TEXT NOT NULL CHECK(length(approved_contract_id) BETWEEN 2 AND 160),
  evidence_class TEXT NOT NULL DEFAULT 'AUTHENTICATED_PROVIDER_EVENT'
    CHECK(evidence_class='AUTHENTICATED_PROVIDER_EVENT'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,provider_code,merchant_account_key,provider_event_id)
);
CREATE INDEX g13_provider_event_ref ON g13_provider_event_evidence
  (shop_id,provider_code,merchant_account_key,provider_reference,recorded_at DESC);
-- Not a financial writer; issuer role remains unprovisioned until A00 approves.

-- Hard DB boundary: these are evidence-only append tables; not a second ledger.
CREATE OR REPLACE FUNCTION g13_reject_evidence_rewrite() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'G13 evidence is append-only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER g13_import_immutable BEFORE UPDATE OR DELETE ON g13_statement_imports
  FOR EACH ROW EXECUTE FUNCTION g13_reject_evidence_rewrite();
CREATE TRIGGER g13_line_immutable BEFORE UPDATE OR DELETE ON g13_statement_lines
  FOR EACH ROW EXECUTE FUNCTION g13_reject_evidence_rewrite();
CREATE TRIGGER g13_match_immutable BEFORE UPDATE OR DELETE ON g13_match_events
  FOR EACH ROW EXECUTE FUNCTION g13_reject_evidence_rewrite();
CREATE TRIGGER g13_provider_event_immutable BEFORE UPDATE OR DELETE ON g13_provider_event_evidence
  FOR EACH ROW EXECUTE FUNCTION g13_reject_evidence_rewrite();

-- Serialize edits to one operator-labelled provider account, including direct SQL.
-- A hash collision only over-serializes accounts; it cannot allow a false match.
-- This is a transaction-scoped data-race guard, NOT provider authentication.
CREATE OR REPLACE FUNCTION g13_lock_statement_account(
  p_shop UUID,p_provider TEXT,p_rail TEXT,p_account TEXT
) RETURNS VOID LANGUAGE plpgsql AS $g13_lock$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(
    'G13_ACCOUNT|'||p_shop::text||'|'||p_provider||'|'||p_rail||'|'||p_account,0));
END $g13_lock$;

-- The application also rechecks Owner. DB guards against accidental direct writes
-- attributed to a cashier or a revoked/nonmember identity; this is not
-- independent proof of the SQL caller's identity.
CREATE OR REPLACE FUNCTION g13_validate_statement_import() RETURNS TRIGGER
LANGUAGE plpgsql AS $g13_import$
BEGIN
  PERFORM g13_lock_statement_account(NEW.shop_id,NEW.provider_code,
    NEW.rail,NEW.account_label);
  IF NOT EXISTS (
    SELECT 1 FROM memberships m WHERE m.shop_id=NEW.shop_id
      AND m.user_id=NEW.imported_by AND m.active=true
      AND m.role='OWNER' AND m.invite_revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'G13 statement importer must be active shop owner' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $g13_import$;
CREATE TRIGGER g13_import_owner_check BEFORE INSERT ON g13_statement_imports
  FOR EACH ROW EXECUTE FUNCTION g13_validate_statement_import();

CREATE OR REPLACE FUNCTION g13_validate_statement_line() RETURNS TRIGGER
LANGUAGE plpgsql AS $g13_line$
DECLARE p RECORD;
BEGIN
  SELECT period_start,period_end,provider_code,rail,account_label INTO p
    FROM g13_statement_imports WHERE shop_id=NEW.shop_id AND id=NEW.import_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'G13 import not found in current tenant' USING ERRCODE='23503';
  END IF;
  PERFORM g13_lock_statement_account(NEW.shop_id,p.provider_code,
    p.rail,p.account_label);
  IF NEW.settled_on<p.period_start OR NEW.settled_on>p.period_end THEN
    RAISE EXCEPTION 'G13 statement date outside declared period' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $g13_line$;
CREATE TRIGGER g13_line_period_check BEFORE INSERT ON g13_statement_lines
  FOR EACH ROW EXECUTE FUNCTION g13_validate_statement_line();

-- Check manual source and rail inside the posting transaction as defense in depth.
-- Provider statement provenance is STILL operator-imported, not independently authenticated.
CREATE OR REPLACE FUNCTION g13_validate_match_event() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  s RECORD;
  v RECORD;
  original RECORD;
  source_method TEXT;
  source_reference TEXT;
  source_amount BIGINT;
  source_direction TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships m WHERE m.shop_id=NEW.shop_id
      AND m.user_id=NEW.reviewed_by AND m.active=true
      AND m.role='OWNER' AND m.invite_revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'G13 match reviewer must be active shop owner' USING ERRCODE='23514';
  END IF;
  SELECT l.*,i.rail,i.provider_code,i.account_label
    INTO s FROM g13_statement_lines l JOIN g13_statement_imports i
      ON i.shop_id=l.shop_id AND i.id=l.import_id
    WHERE l.shop_id=NEW.shop_id AND l.id=NEW.statement_line_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'G13 statement does not exist' USING ERRCODE='23503'; END IF;
  -- After acquiring this lock under READ COMMITTED, fresh COUNT/EXISTS sees
  -- any completed competing import; no concurrent uncommitted duplicate/reversal
  -- can slip through a new manual match.
  PERFORM g13_lock_statement_account(NEW.shop_id,s.provider_code,
    s.rail,s.account_label);
  IF NEW.event_kind='MATCH_REVERSED' THEN
    SELECT * INTO original FROM g13_match_events
      WHERE shop_id=NEW.shop_id AND id=NEW.original_match_id AND event_kind='MATCH';
    IF NOT FOUND OR original.statement_line_id<>NEW.statement_line_id OR
      original.source_kind<>NEW.source_kind OR original.source_id<>NEW.source_id OR
      original.amount_minor<>NEW.amount_minor
    THEN RAISE EXCEPTION 'G13 reversal must refer to exact original match' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF s.entry_kind<>'POSTED' OR s.amount_minor<>NEW.amount_minor THEN
    RAISE EXCEPTION 'G13 reversed/amount-mismatched line cannot match' USING ERRCODE='23514';
  END IF;
  -- Even a direct SQL writer cannot match ambiguous duplicates spanning imports.
  IF (SELECT COUNT(*) FROM g13_statement_lines l2
      JOIN g13_statement_imports i2 ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
      WHERE l2.shop_id=NEW.shop_id AND i2.provider_code=s.provider_code
        AND i2.rail=s.rail AND i2.account_label=s.account_label
        AND l2.entry_kind='POSTED'
        AND upper(btrim(l2.provider_reference))=upper(btrim(s.provider_reference)))<>1 THEN
    RAISE EXCEPTION 'G13 duplicate statement reference requires exception review' USING ERRCODE='23514';
  END IF;
  IF EXISTS(
    SELECT 1 FROM g13_statement_lines l2 JOIN g13_statement_imports i2
      ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
    WHERE l2.shop_id=NEW.shop_id AND i2.provider_code=s.provider_code
      AND i2.rail=s.rail AND i2.account_label=s.account_label
      AND l2.entry_kind='REVERSAL'
      AND upper(btrim(l2.reverses_reference))=upper(btrim(s.provider_reference))
  ) THEN
    RAISE EXCEPTION 'G13 statement reference is reversed' USING ERRCODE='23514';
  END IF;
  IF NEW.source_kind='INVOICE_PAYMENT' THEN
    SELECT method,reference,amount_minor INTO v FROM invoice_payments
      WHERE shop_id=NEW.shop_id AND id=NEW.source_id;
    source_direction:='IN';
  ELSIF NEW.source_kind='REFUND_RECORD' THEN
    SELECT method,reference,amount_minor INTO v FROM refund_records
      WHERE shop_id=NEW.shop_id AND id=NEW.source_id;
    source_direction:='OUT';
  ELSIF NEW.source_kind='EXPENSE_PAYMENT' THEN
    SELECT method,reference,amount_minor INTO v FROM expense_payments
      WHERE shop_id=NEW.shop_id AND id=NEW.source_id;
    source_direction:='OUT';
  ELSIF NEW.source_kind='SUPPLIER_PAYMENT' THEN
    SELECT method,reference,amount_minor INTO v FROM purchase_supplier_payments
      WHERE shop_id=NEW.shop_id AND id=NEW.source_id;
    source_direction:='OUT';
  ELSIF NEW.source_kind='SUPPLIER_REFUND_RECEIPT' THEN
    SELECT method,reference,amount_minor INTO v FROM purchase_supplier_refund_receipts
      WHERE shop_id=NEW.shop_id AND id=NEW.source_id;
    source_direction:='IN';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'G13 tenant-scoped source missing' USING ERRCODE='23503'; END IF;
  source_method:=v.method;
  source_reference:=v.reference;
  source_amount:=v.amount_minor;
  IF source_amount<>(CASE WHEN s.direction='IN' THEN s.amount_minor+s.fee_minor
                          ELSE s.amount_minor-s.fee_minor END) OR
     source_direction<>s.direction OR
    source_reference IS NULL OR
    upper(btrim(source_reference))<>upper(btrim(s.provider_reference)) OR
    (s.rail='BANK' AND source_method<>'MANUAL_BANK') OR
    (s.rail='MOBILE' AND source_method<>'MANUAL_MOBILE')
  THEN RAISE EXCEPTION 'G13 source/rail/reference/amount mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g13_check_match BEFORE INSERT ON g13_match_events
  FOR EACH ROW EXECUTE FUNCTION g13_validate_match_event();

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['g13_statement_imports','g13_statement_lines','g13_match_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',t||'_shop',t);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app',t);
    EXECUTE format('GRANT SELECT,INSERT ON %I TO ozzyl_app',t);
  END LOOP;
END $$;

-- No generic app INSERT: prevent an untrusted caller from manufacturing
-- authenticated provider evidence. A00 must provision a restricted issuer later.
ALTER TABLE g13_provider_event_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE g13_provider_event_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY g13_provider_event_read_scope ON g13_provider_event_evidence
  FOR SELECT USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON g13_provider_event_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON g13_provider_event_evidence TO ozzyl_app;
