-- GL257: immutable journal storage boundary; NO runtime writer, API, period
-- admission or source eligibility. Only a future source-specific trusted
-- transaction can write. Never grant generic application table DML.
-- One atomic row contains a bounded canonical array of exact journal lines
-- and historical chart snapshots; no separate insert can append to a journal.
CREATE TABLE gl_journal_entries (
 shop_id uuid NOT NULL REFERENCES shops(id),
 id uuid NOT NULL,
 effective_day date NOT NULL CHECK(effective_day BETWEEN DATE '2000-01-01' AND DATE '9998-12-31'),
 source_kind text NOT NULL CHECK(source_kind ~ '^[A-Z][A-Z0-9_]{1,79}$'),
 source_id text NOT NULL CHECK(source_id ~ '^[A-Za-z0-9_.:-]{1,160}$'),
 source_digest text NOT NULL CHECK(source_digest ~ '^[0-9a-f]{64}$'),
 fiscal_revision bigint NOT NULL CHECK(fiscal_revision BETWEEN 1 AND 9007199254740991),
 mapping_revision bigint,
 reverses_id uuid,
 lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines) BETWEEN 2 AND 1000),
 debit_minor bigint NOT NULL CHECK(debit_minor>0),
 credit_minor bigint NOT NULL CHECK(credit_minor=debit_minor),
 receipt_digest text NOT NULL CHECK(receipt_digest ~ '^[0-9a-f]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,id),
 UNIQUE(shop_id,source_kind,source_id),
 UNIQUE(shop_id,reverses_id),
 FOREIGN KEY(shop_id,reverses_id) REFERENCES gl_journal_entries(shop_id,id),
 FOREIGN KEY(shop_id,mapping_revision) REFERENCES gl_payment_mapping_revisions(shop_id,revision),
 CHECK((source_kind='JOURNAL_REVERSAL')=(reverses_id IS NOT NULL)),
 CHECK(reverses_id IS NULL OR reverses_id<>id),
 CHECK(source_kind<>'INVOICE_PAYMENT_RECORDED' OR mapping_revision IS NOT NULL)
);
CREATE INDEX gl_journal_day_idx ON gl_journal_entries(shop_id,effective_day,id);
ALTER TABLE gl_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_journal_entries FORCE ROW LEVEL SECURITY;
-- No app policy or grant; even an authenticated Owner's ordinary app
-- connection cannot post/read arbitrary journal rows. Future commands will
-- need a narrowly privileged, source-proven writer and read API.
CREATE POLICY gl_journal_owner_scope ON gl_journal_entries
 FOR ALL TO ozzyl_owner USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_journal_entries FROM PUBLIC,ozzyl_app;

CREATE FUNCTION g17_journal_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $immutable$
BEGIN RAISE EXCEPTION 'G17_IMMUTABLE_JOURNAL' USING ERRCODE='23514'; END
$immutable$;
REVOKE ALL ON FUNCTION g17_journal_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_journal_immutable BEFORE UPDATE OR DELETE ON gl_journal_entries
 FOR EACH ROW EXECUTE FUNCTION g17_journal_immutable();
CREATE TRIGGER gl_journal_no_truncate BEFORE TRUNCATE ON gl_journal_entries
 FOR EACH STATEMENT EXECUTE FUNCTION g17_journal_immutable();

CREATE FUNCTION g17_journal_validate_insert() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $validate$
DECLARE
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE;
 v_original public.gl_journal_entries%ROWTYPE;
 v_line jsonb; v_prior jsonb; v_normalized jsonb:='[]'::jsonb;
 v_seen text[]:=ARRAY[]::text[];
 v_id uuid; v_revision bigint; v_amount numeric;
 v_debit numeric:=0; v_credit numeric:=0;
 v_line_id text; v_side text; v_snapshot jsonb;
BEGIN
 IF NEW.shop_id IS NULL OR NEW.id IS NULL OR NEW.source_kind IS NULL OR NEW.source_id IS NULL
    OR NEW.source_digest IS NULL OR NEW.fiscal_revision IS NULL OR NEW.effective_day IS NULL
    OR NEW.effective_day>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
    OR NEW.lines IS NULL OR jsonb_typeof(NEW.lines)<>'array'
 THEN RAISE EXCEPTION 'G17_INVALID_JOURNAL_HEADER' USING ERRCODE='23514'; END IF;
 IF jsonb_array_length(NEW.lines) NOT BETWEEN 2 AND 1000
 THEN RAISE EXCEPTION 'G17_INVALID_JOURNAL_LINE_COUNT' USING ERRCODE='23514'; END IF;
 -- Current fiscal revision only; actual open-period enforcement belongs to
 -- the future writer, not this storage migration.
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=NEW.shop_id FOR SHARE;
 IF NOT FOUND OR v_fiscal.revision<>NEW.fiscal_revision
 THEN RAISE EXCEPTION 'G17_JOURNAL_FISCAL_STALE' USING ERRCODE='40001'; END IF;
 IF NEW.source_kind='JOURNAL_REVERSAL' THEN
   SELECT * INTO v_original FROM public.gl_journal_entries
     WHERE shop_id=NEW.shop_id AND id=NEW.reverses_id;
   IF NOT FOUND OR v_original.reverses_id IS NOT NULL OR NEW.source_id<>v_original.id::text
      OR NEW.source_digest<>v_original.receipt_digest OR NEW.effective_day<v_original.effective_day
      OR NEW.mapping_revision IS DISTINCT FROM v_original.mapping_revision
      OR jsonb_array_length(NEW.lines)<>jsonb_array_length(v_original.lines)
   THEN RAISE EXCEPTION 'G17_INVALID_JOURNAL_REVERSAL' USING ERRCODE='23514'; END IF;
 ELSIF NEW.reverses_id IS NOT NULL THEN
   RAISE EXCEPTION 'G17_INVALID_JOURNAL_REVERSAL' USING ERRCODE='23514';
 END IF;
 -- Deterministic account lock order prevents reversed line ordering deadlocks.
 FOR v_line IN SELECT value FROM jsonb_array_elements(NEW.lines)
   ORDER BY value->>'accountId',value->>'lineId' COLLATE "C" LOOP
   IF jsonb_typeof(v_line)<>'object'
   THEN RAISE EXCEPTION 'G17_INVALID_JOURNAL_LINE' USING ERRCODE='23514'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(v_line))<>5
      OR jsonb_typeof(v_line->'lineId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_line->'accountId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_line->'accountRevision') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_line->'side') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_line->'amountMinor') IS DISTINCT FROM 'string'
      OR NOT COALESCE(v_line->>'lineId' ~ '^[A-Za-z0-9_.:-]{1,160}$',false)
      OR NOT COALESCE(v_line->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
      OR NOT COALESCE(v_line->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
      OR NOT COALESCE(v_line->>'amountMinor' ~ '^[1-9][0-9]{0,18}$',false)
      OR v_line->>'side' NOT IN ('DEBIT','CREDIT')
   THEN RAISE EXCEPTION 'G17_INVALID_JOURNAL_LINE' USING ERRCODE='23514'; END IF;
   v_line_id:=v_line->>'lineId'; v_id:=(v_line->>'accountId')::uuid;
   v_revision:=(v_line->>'accountRevision')::bigint; v_amount:=(v_line->>'amountMinor')::numeric;
   v_side:=v_line->>'side';
   IF v_line_id=ANY(v_seen) OR v_revision>9007199254740991 OR v_amount>9223372036854775807
   THEN RAISE EXCEPTION 'G17_DUPLICATE_OR_OVERFLOW_JOURNAL_LINE' USING ERRCODE='23514'; END IF;
   v_seen:=array_append(v_seen,v_line_id);
   IF NEW.reverses_id IS NULL THEN
     SELECT * INTO v_account FROM public.gl_chart_accounts
       WHERE shop_id=NEW.shop_id AND id=v_id FOR SHARE;
     IF NOT FOUND OR NOT v_account.active OR v_account.revision<>v_revision
     THEN RAISE EXCEPTION 'G17_JOURNAL_ACCOUNT_STALE_OR_INVALID' USING ERRCODE='40001'; END IF;
     v_snapshot:=v_line||jsonb_build_object('accountCode',v_account.code,'accountName',v_account.name,'accountKind',v_account.kind);
   ELSE
     SELECT value INTO v_prior FROM jsonb_array_elements(v_original.lines)
       WHERE value->>'lineId'=v_line_id;
     IF NOT FOUND OR v_line IS DISTINCT FROM
       ((v_prior-'accountCode'-'accountName'-'accountKind')||
       jsonb_build_object('side',CASE v_prior->>'side' WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END))
     THEN RAISE EXCEPTION 'G17_JOURNAL_REVERSAL_LINE_MISMATCH' USING ERRCODE='23514'; END IF;
     -- Preserve original historical snapshot even after chart rename/disable.
     v_snapshot:=v_prior||jsonb_build_object('side',v_side);
   END IF;
   v_normalized:=v_normalized||jsonb_build_array(v_snapshot);
   IF v_side='DEBIT' THEN v_debit:=v_debit+v_amount; ELSE v_credit:=v_credit+v_amount; END IF;
 END LOOP;
 IF v_debit<>v_credit OR v_debit<=0 OR v_debit>9223372036854775807
 THEN RAISE EXCEPTION 'G17_UNBALANCED_OR_OVERFLOW_JOURNAL' USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(value ORDER BY value->>'lineId' COLLATE "C") INTO NEW.lines FROM jsonb_array_elements(v_normalized);
 -- Totals and receipt are generated by the DB; never trust supplied totals.
 NEW.debit_minor:=v_debit::bigint; NEW.credit_minor:=v_credit::bigint;
 NEW.recorded_at:=clock_timestamp();
 -- This DB receipt format deliberately differs from GL05A's proposal digest.
 -- Future posting compares the canonical source and payload, not a client hash.
 NEW.receipt_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_RECEIPT_V1',
   NEW.shop_id::text,NEW.source_kind,NEW.source_id,NEW.source_digest,
   to_char(NEW.effective_day,'YYYY-MM-DD'),NEW.fiscal_revision::text,
   NEW.mapping_revision::text,NEW.reverses_id::text,NEW.lines)::text,'UTF8')),'hex');
 RETURN NEW;
END
$validate$;
REVOKE ALL ON FUNCTION g17_journal_validate_insert() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_journal_validate_insert BEFORE INSERT ON gl_journal_entries
 FOR EACH ROW EXECUTE FUNCTION g17_journal_validate_insert();
-- Intentionally no INSERT function or app grants in this migration.
