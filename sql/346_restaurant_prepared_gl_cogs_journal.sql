-- REST-09F: Restricted, source-locked Restaurant Prepared Food COGS journal.
-- No activation and no source data mutation in this migration.
-- The original PREPARED physical writer stays OFF until complete refund/waste
-- acceptance. Its journal call must remain in the SAME database transaction.
CREATE TABLE public.restaurant_preparation_journal_links(
 shop_id uuid NOT NULL,
 batch_id uuid NOT NULL,
 journal_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
 source_digest text NOT NULL CHECK(source_digest ~ '^[a-f0-9]{64}$'),
 receipt_digest text NOT NULL CHECK(receipt_digest ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(shop_id,batch_id),
 UNIQUE(shop_id,journal_id),
 FOREIGN KEY(shop_id,batch_id) REFERENCES public.restaurant_preparation_batches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,journal_id) REFERENCES public.gl_journal_entries(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
ALTER TABLE public.restaurant_preparation_journal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_journal_links FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_journal_links_shop ON public.restaurant_preparation_journal_links FOR SELECT TO ozzyl_app
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_preparation_journal_links_poster ON public.restaurant_preparation_journal_links FOR ALL TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.restaurant_preparation_journal_links FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_preparation_journal_links TO ozzyl_app;
GRANT SELECT,INSERT ON public.restaurant_preparation_journal_links TO ozzyl_g16_bill_poster;
CREATE TRIGGER restaurant_preparation_journal_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_journal_links FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

-- Existing GL table RLS is forced. Grant the no-login restricted caller only
-- the source-specific journal/audit INSERT and authenticated scoped SELECT.
GRANT EXECUTE ON FUNCTION public.g17_chart_owner_authorized(uuid) TO ozzyl_g16_bill_poster;
CREATE POLICY restaurant_prepared_gl_journal_read ON public.gl_journal_entries
 FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
  AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_gl_journal_insert ON public.gl_journal_entries
 FOR INSERT TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
  AND source_kind='RESTAURANT_PREPARED_COGS'
  AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_gl_audit_read ON public.gl_journal_source_audit
 FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
  AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_gl_audit_insert ON public.gl_journal_source_audit
 FOR INSERT TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
  AND source_kind='RESTAURANT_PREPARED_COGS'
  AND public.g17_chart_owner_authorized(shop_id));
GRANT SELECT,INSERT ON public.gl_journal_entries,public.gl_journal_source_audit TO ozzyl_g16_bill_poster;
CREATE POLICY restaurant_prepared_chart_read ON public.gl_chart_accounts
 FOR SELECT TO ozzyl_g16_bill_poster USING(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_fiscal_read ON public.gl_fiscal_policies
 FOR SELECT TO ozzyl_g16_bill_poster USING(public.g17_chart_owner_authorized(shop_id));
-- GL257 journal validator uses SELECT ... FOR SHARE; under FORCE RLS this
-- also requires a narrowly scoped UPDATE policy, even though no UPDATE runs.
CREATE POLICY restaurant_prepared_chart_share ON public.gl_chart_accounts
 FOR UPDATE TO ozzyl_g16_bill_poster
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_fiscal_share ON public.gl_fiscal_policies
 FOR UPDATE TO ozzyl_g16_bill_poster
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_mapping_read ON public.gl_payment_mapping_revisions
 FOR SELECT TO ozzyl_g16_bill_poster USING(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_prepared_period_read ON public.gl_accounting_periods
 FOR SELECT TO ozzyl_g16_bill_poster USING(public.g17_chart_owner_authorized(shop_id));
-- Existing GL260 period guard performs SELECT ... FOR SHARE on the active
-- month under a restricted prepared journal writer. PostgreSQL requires
-- a matching UPDATE policy and column privilege for the row lock even
-- though the function does not modify the period.
CREATE POLICY restaurant_prepared_period_share ON public.gl_accounting_periods
 FOR UPDATE TO ozzyl_g16_bill_poster
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
GRANT SELECT ON public.gl_chart_accounts,public.gl_fiscal_policies,public.gl_payment_mapping_revisions,
 public.gl_accounting_periods TO ozzyl_g16_bill_poster;
-- FOR SHARE in the original GL257 journal validation function takes row-level
-- update privilege; grant narrow no-login column privilege, never to app.
GRANT UPDATE(revision) ON public.gl_chart_accounts,public.gl_fiscal_policies TO ozzyl_g16_bill_poster;
GRANT UPDATE(revision) ON public.gl_accounting_periods TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.restaurant_post_prepared_cogs_journal(
 p_shop uuid,p_batch uuid,p_actor uuid
) RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $restaurant_journal$
DECLARE
 v_batch record;v_fiscal record;v_mapping record;v_existing record;
 v_asset record;v_expense record;v_slot jsonb;
 v_cost numeric;v_count integer;v_evidence_count integer;
 v_digest text;v_lines jsonb;v_day date;v_source jsonb;
 v_created record;v_period record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM
     nullif(current_setting('app.shop_id',true),'')::uuid
    OR p_shop IS NULL OR p_batch IS NULL OR p_actor IS NULL
    OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'RESTAURANT_GL_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT id,ticket_id,original_kot_sha256,batch_fingerprint,prepared_by,recorded_at
 INTO v_batch FROM public.restaurant_preparation_batches
 WHERE shop_id=p_shop AND id=p_batch;
 IF NOT FOUND OR v_batch.prepared_by<>p_actor
 THEN RAISE EXCEPTION 'RESTAURANT_GL_PREP_SOURCE_MISSING' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_preparation_portions p
      WHERE p.shop_id=p_shop AND p.batch_id=p_batch
        AND p.ticket_id=v_batch.ticket_id
        AND p.newly_prepared_portions BETWEEN 1 AND p.original_kot_portions)
 THEN RAISE EXCEPTION 'RESTAURANT_GL_PREP_PORTIONS_MISSING'
  USING ERRCODE='23514'; END IF;
 v_day:=(v_batch.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF v_day<>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 THEN RAISE EXCEPTION 'RESTAURANT_GL_BACKDATED_BATCH_DENIED' USING ERRCODE='23514'; END IF;
 -- Explicit CLOSED period disallows restaurant expense posting.
 SELECT status INTO v_period FROM public.gl_accounting_periods
 WHERE shop_id=p_shop AND period_start=date_trunc('month',v_day::timestamp)::date;
 IF v_period.status='CLOSED'
 THEN RAISE EXCEPTION 'RESTAURANT_GL_ACCOUNTING_PERIOD_CLOSED' USING ERRCODE='40001'; END IF;
 SELECT count(*)::integer,count(DISTINCT i.product_id)::integer,
    COALESCE(sum(i.verified_cost_minor::numeric),0)
 INTO v_count,v_evidence_count,v_cost
 FROM public.restaurant_preparation_ingredients i
 JOIN public.stock_movements m ON m.shop_id=i.shop_id AND m.id=i.stock_movement_id
 JOIN public.cogs_stock_events e ON e.shop_id=i.shop_id AND e.id=i.cogs_stock_event_id
 WHERE i.shop_id=p_shop AND i.batch_id=p_batch
   AND m.product_id=i.product_id AND m.kind='OUT'
   AND m.location_id=i.source_location_id AND m.delta_pieces=-i.consumed_base_units
   AND e.stock_movement_id=m.id AND e.cost_minor=i.verified_cost_minor
   AND e.unknown_reason IS NULL
   AND jsonb_typeof(e.source_evidence)='array'
   AND jsonb_array_length(e.source_evidence) BETWEEN 1 AND 500
   AND encode(sha256(convert_to(e.source_evidence::text,'UTF8')),'hex')=i.original_cost_source_digest;
 IF v_count NOT BETWEEN 1 AND 100 OR v_count<>v_evidence_count
   OR v_count<>(SELECT count(*) FROM public.restaurant_preparation_ingredients WHERE shop_id=p_shop AND batch_id=p_batch)
   OR v_cost<=0 OR v_cost>9007199254740991
 THEN RAISE EXCEPTION 'RESTAURANT_GL_SOURCE_COST_UNVERIFIED' USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(jsonb_build_array(i.product_id::text,i.source_location_id::text,
  i.consumed_base_units::text,i.stock_movement_id::text,i.cogs_stock_event_id::text,
  i.verified_cost_minor::text,i.original_cost_source_digest)
  ORDER BY i.product_id) INTO v_source
 FROM public.restaurant_preparation_ingredients i WHERE i.shop_id=p_shop AND i.batch_id=p_batch;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('RESTAURANT_PREPARED_COGS_V1',
  p_shop::text,p_batch::text,v_batch.ticket_id::text,v_batch.original_kot_sha256,
  v_batch.batch_fingerprint,v_cost::bigint::text,v_source)::text,'UTF8')),'hex');
 SELECT l.journal_id,l.source_digest,l.amount_minor,l.receipt_digest,
   j.source_kind,j.source_id,j.source_digest AS journal_source_digest,j.receipt_digest AS journal_receipt
 INTO v_existing FROM public.restaurant_preparation_journal_links l
 JOIN public.gl_journal_entries j ON j.shop_id=l.shop_id AND j.id=l.journal_id
 WHERE l.shop_id=p_shop AND l.batch_id=p_batch;
 IF FOUND THEN
  IF v_existing.source_digest<>v_digest OR v_existing.amount_minor<>v_cost
    OR v_existing.journal_source_digest<>v_digest
    OR v_existing.source_kind<>'RESTAURANT_PREPARED_COGS'
    OR v_existing.source_id<>p_batch::text
    OR v_existing.receipt_digest<>v_existing.journal_receipt
    OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
      WHERE a.shop_id=p_shop AND a.journal_id=v_existing.journal_id
        AND a.source_kind='RESTAURANT_PREPARED_COGS'
        AND a.source_id=p_batch::text AND a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'RESTAURANT_GL_REPLAY_SOURCE_DRIFT' USING ERRCODE='40001'; END IF;
  RETURN QUERY SELECT v_existing.journal_id,v_existing.receipt_digest,true;
  RETURN;
 END IF;
 SELECT revision INTO v_fiscal FROM public.gl_fiscal_policies
 WHERE shop_id=p_shop;
 IF NOT FOUND OR v_fiscal.revision<1
 THEN RAISE EXCEPTION 'RESTAURANT_GL_FISCAL_POLICY_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT revision,slots INTO v_mapping FROM public.gl_payment_mapping_revisions
 WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND
 THEN RAISE EXCEPTION 'RESTAURANT_GL_ACCOUNT_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 FOR v_slot IN SELECT value FROM jsonb_each(v_mapping.slots)
   WHERE key IN ('COGS_EXPENSE','INVENTORY_ASSET')
 LOOP
  IF jsonb_typeof(v_slot)<>'object' OR
     jsonb_typeof(v_slot->'accountId')<>'string' OR
     jsonb_typeof(v_slot->'accountRevision')<>'string'
  THEN RAISE EXCEPTION 'RESTAURANT_GL_ACCOUNT_MAPPING_INVALID' USING ERRCODE='40001'; END IF;
 END LOOP;
 SELECT a.id,a.revision,a.kind,a.active INTO v_expense FROM public.gl_chart_accounts a
  WHERE a.shop_id=p_shop AND a.id=(v_mapping.slots->'COGS_EXPENSE'->>'accountId')::uuid;
 SELECT a.id,a.revision,a.kind,a.active INTO v_asset FROM public.gl_chart_accounts a
  WHERE a.shop_id=p_shop AND a.id=(v_mapping.slots->'INVENTORY_ASSET'->>'accountId')::uuid;
 IF v_expense.id IS NULL OR v_asset.id IS NULL OR v_expense.id=v_asset.id
   OR v_expense.kind<>'EXPENSE' OR v_asset.kind<>'ASSET'
   OR v_expense.active IS DISTINCT FROM true OR v_asset.active IS DISTINCT FROM true
   OR v_expense.revision::text IS DISTINCT FROM v_mapping.slots->'COGS_EXPENSE'->>'accountRevision'
   OR v_asset.revision::text IS DISTINCT FROM v_mapping.slots->'INVENTORY_ASSET'->>'accountRevision'
 THEN RAISE EXCEPTION 'RESTAURANT_GL_ACCOUNT_MAPPING_STALE' USING ERRCODE='40001'; END IF;
 v_lines:=jsonb_build_array(
  jsonb_build_object('lineId','restaurant-prepared-cogs','accountId',v_expense.id::text,
    'accountRevision',v_expense.revision::text,'side','DEBIT','amountMinor',v_cost::bigint::text),
  jsonb_build_object('lineId','restaurant-ingredient-asset','accountId',v_asset.id::text,
    'accountRevision',v_asset.revision::text,'side','CREDIT','amountMinor',v_cost::bigint::text)
 );
 INSERT INTO public.gl_journal_entries AS journal(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'RESTAURANT_PREPARED_COGS',p_batch::text,
  v_digest,v_fiscal.revision,v_mapping.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING journal.id,journal.receipt_digest INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
  source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'RESTAURANT_PREPARED_COGS',
  p_batch::text,v_digest,p_actor);
 INSERT INTO public.restaurant_preparation_journal_links(shop_id,batch_id,journal_id,
  amount_minor,source_digest,receipt_digest)
 VALUES(p_shop,p_batch,v_created.id,v_cost::bigint,v_digest,v_created.receipt_digest);
 RETURN QUERY SELECT v_created.id,v_created.receipt_digest,false;
END $restaurant_journal$;
REVOKE ALL ON FUNCTION public.restaurant_post_prepared_cogs_journal(uuid,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_post_prepared_cogs_journal(uuid,uuid,uuid)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_post_prepared_cogs_journal(uuid,uuid,uuid)
 TO ozzyl_g16_bill_poster;

-- A deferred constraint trigger binds the source Stock/COGS movement and GL
-- receipt in the SAME original COMMIT, without modifying the historical
-- SQL345 restricted poster or inserting a second financial transaction.
CREATE FUNCTION public.restaurant_prepared_gl_commit_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $commit_guard$
DECLARE v_j record;
BEGIN
 IF session_user<>'ozzyl_app' OR NEW.shop_id IS DISTINCT FROM
     nullif(current_setting('app.shop_id',true),'')::uuid
     OR NOT public.g17_chart_owner_authorized(NEW.shop_id)
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_GL_AUTH_MISSING'
  USING ERRCODE='42501'; END IF;
 SELECT * INTO v_j FROM public.restaurant_post_prepared_cogs_journal(
  NEW.shop_id,NEW.id,NEW.prepared_by);
 IF NOT FOUND OR v_j.journal_id IS NULL OR v_j.receipt_digest IS NULL OR v_j.exact_replay
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_GL_RECEIPT_MISSING'
  USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $commit_guard$;
REVOKE ALL ON FUNCTION public.restaurant_prepared_gl_commit_guard()
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_prepared_gl_commit_guard()
 OWNER TO ozzyl_g16_bill_poster;
CREATE CONSTRAINT TRIGGER restaurant_prepared_cogs_journal_deferred
 AFTER INSERT ON public.restaurant_preparation_batches
 DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_prepared_gl_commit_guard();
