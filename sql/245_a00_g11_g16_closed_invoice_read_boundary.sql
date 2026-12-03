-- A00 QA-ONLY additive V1 review candidate AFTER proposed 244.
-- PostgreSQL 42501 reproduced on canonical G16 warranty/cash invoice update when
-- the G11 deferred closed-invoice trigger reads the RLS-protected points ledger
-- while the effective caller is the restricted ozzyl_g16_bill_poster.
--
-- No migration identity reserved; NOT_ADMITTED, NEVER RUN ON LIVE DB here.
-- Keep all historical 87 and proposed 102-244 SQL checksums untouched.
-- Do NOT grant table-wide SELECT, bypass FORCE RLS, change a function owner,
-- change SECURITY DEFINER, enable SMS/providers, or alter invoice money writers.

DO $g11_g16_preflight$
DECLARE v_enabled boolean;v_forced boolean;v_guard text;v_login boolean;
BEGIN
 IF to_regclass('public.g11_points_events') IS NULL OR
    to_regprocedure('public.g11_loyalty_closed_invoice_guard()') IS NULL OR
    to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NULL
 THEN RAISE EXCEPTION 'A00_G11_G16_REVIEW_DEPENDENCY_MISSING' USING ERRCODE='23514'; END IF;
 SELECT relrowsecurity,relforcerowsecurity INTO v_enabled,v_forced
 FROM pg_class WHERE oid='public.g11_points_events'::regclass;
 IF v_enabled IS DISTINCT FROM true OR v_forced IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'A00_G11_G16_FORCE_RLS_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT rolcanlogin INTO v_login FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster';
 IF NOT FOUND OR v_login IS DISTINCT FROM false OR
   pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','USAGE')
 THEN RAISE EXCEPTION 'A00_G11_G16_ROLE_BOUNDARY_INVALID' USING ERRCODE='42501'; END IF;
 SELECT pg_get_functiondef('public.g11_loyalty_closed_invoice_guard()'::regprocedure)
 INTO v_guard;
 IF v_guard !~ 'G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL' OR
    v_guard !~ 'g11_points_events' OR
    NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.invoices'::regclass
      AND tgname='g11_loyalty_closed_invoice_requires_compensation'
      AND tgdeferrable AND tginitdeferred)
 THEN RAISE EXCEPTION 'A00_G11_G16_CLOSED_INVOICE_GUARD_CHANGED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policies
   WHERE schemaname='public' AND tablename='g11_points_events'
    AND policyname='g11_points_events_scope'
    AND qual LIKE '%shop_id%'
    AND qual LIKE '%app.shop_id%')
 THEN RAISE EXCEPTION 'A00_G11_G16_TENANT_POLICY_MISSING' USING ERRCODE='42501'; END IF;
END $g11_g16_preflight$;

-- The original G11 trigger reads only these six immutable identity/link columns.
-- This NOLOGIN bill-poster role is already the restricted invoice writer.
-- All row reads still undergo shop-scoped FORCE RLS.
GRANT SELECT (shop_id,id,source_invoice_id,customer_id,kind,source_event_id)
 ON public.g11_points_events TO ozzyl_g16_bill_poster;

DO $g11_g16_postflight$
DECLARE v_column text;
BEGIN
 FOREACH v_column IN ARRAY ARRAY[
   'shop_id','id','source_invoice_id','customer_id','kind','source_event_id'
 ] LOOP
   IF NOT has_column_privilege('ozzyl_g16_bill_poster','public.g11_points_events',v_column,'SELECT')
   THEN RAISE EXCEPTION 'A00_G11_G16_MISSING_REQUIRED_READ_COLUMN %',v_column USING ERRCODE='42501'; END IF;
 END LOOP;
 FOREACH v_column IN ARRAY ARRAY[
   'actor_user_id','points_delta','expires_at','redeem_minor_per_point','recorded_at'
 ] LOOP
   IF has_column_privilege('ozzyl_g16_bill_poster','public.g11_points_events',v_column,'SELECT')
   THEN RAISE EXCEPTION 'A00_G11_G16_UNEXPECTED_SENSITIVE_COLUMN_READ %',v_column USING ERRCODE='42501'; END IF;
 END LOOP;
 IF has_table_privilege('ozzyl_g16_bill_poster','public.g11_points_events','INSERT')
 OR has_table_privilege('ozzyl_g16_bill_poster','public.g11_points_events','UPDATE')
 OR has_table_privilege('ozzyl_g16_bill_poster','public.g11_points_events','DELETE')
 OR pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','USAGE')
 THEN RAISE EXCEPTION 'A00_G11_G16_FINANCIAL_WRITER_OR_ROLE_ESCALATION' USING ERRCODE='42501'; END IF;
END $g11_g16_postflight$;
