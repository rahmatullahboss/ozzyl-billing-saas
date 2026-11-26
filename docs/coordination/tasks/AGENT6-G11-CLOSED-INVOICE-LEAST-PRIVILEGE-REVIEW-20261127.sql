-- Agent6/Agent09L review-only additive V1 successor, NOT ADMITTED / unnumbered.
-- Reproduced cross-module failure: G16 original paid return -> invoices REFUNDED
-- -> deferred g11_loyalty_closed_invoice_guard() -> 42501 reading
-- g11_points_events as the restricted refund writer. Preserve the reversal rule.
-- Do NOT grant loyalty event SELECT to broad G16/cash/app executors.
DO $g11_closed_scope_gate$
DECLARE v_func oid; v_source text; v_role record; v_rls record;
BEGIN
  v_func:=to_regprocedure('public.g11_loyalty_closed_invoice_guard()');
  IF v_func IS NULL THEN
    RAISE EXCEPTION 'AGENT6_G11_CLOSE_GUARD_ORIGINAL_MISSING';
  END IF;
  SELECT pg_get_functiondef(v_func) INTO v_source;
  IF v_source !~ 'G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL'
     OR v_source !~ 'g11_points_events'
     OR v_source !~ 'NEW.status'
  THEN RAISE EXCEPTION 'AGENT6_G11_CLOSE_GUARD_SOURCE_DRIFT'; END IF;
  SELECT relrowsecurity,relforcerowsecurity INTO v_rls
  FROM pg_class WHERE oid='public.g11_points_events'::regclass;
  IF v_rls.relrowsecurity IS DISTINCT FROM true
    OR v_rls.relforcerowsecurity IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'AGENT6_G11_EVENTS_RLS_MUST_BE_FORCED'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g11_invoice_close_guard') THEN
    CREATE ROLE ozzyl_g11_invoice_close_guard NOLOGIN NOINHERIT NOSUPERUSER
      NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  SELECT * INTO v_role FROM pg_roles WHERE rolname='ozzyl_g11_invoice_close_guard';
  IF v_role.rolcanlogin OR v_role.rolinherit OR v_role.rolsuper OR
     v_role.rolbypassrls OR v_role.rolcreatedb OR v_role.rolcreaterole OR
     v_role.rolreplication OR
     has_schema_privilege(v_role.oid,'public','CREATE') OR
     EXISTS(SELECT 1 FROM pg_auth_members m
       WHERE m.roleid=v_role.oid OR m.member=v_role.oid)
  THEN RAISE EXCEPTION 'AGENT6_G11_GUARD_OWNER_ROLE_UNSAFE'
       USING ERRCODE='42501'; END IF;
END $g11_closed_scope_gate$;

GRANT USAGE ON SCHEMA public TO ozzyl_g11_invoice_close_guard;
-- Only the exact columns required to prove immutable compensation.
-- No points balance, UPDATE, INSERT, DELETE or broader relation SELECT.
GRANT SELECT(shop_id,source_invoice_id,kind,id,customer_id,source_event_id)
  ON public.g11_points_events TO ozzyl_g11_invoice_close_guard;

CREATE OR REPLACE FUNCTION public.g11_loyalty_closed_invoice_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public
AS $g11_closed$
BEGIN
  IF NEW.status NOT IN ('VOIDED','REFUNDED') OR
     NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  -- The dedicated definer is non-bypass, but RLS could silently hide rows
  -- from a wrong-shop update. Fail closed rather than falsely seeing no points.
  IF NEW.shop_id IS DISTINCT FROM OLD.shop_id
    OR NEW.shop_id IS DISTINCT FROM
      NULLIF(current_setting('app.shop_id',true),'')::uuid
  THEN
    RAISE EXCEPTION 'G11_LOYALTY_CLOSED_SCOPE_DENIED'
      USING ERRCODE='42501';
  END IF;
  IF EXISTS(
    SELECT 1 FROM public.g11_points_events original
     WHERE original.shop_id=NEW.shop_id
       AND original.source_invoice_id=NEW.id
       AND original.kind IN ('EARN','REFERRAL','REDEEM')
       AND NOT EXISTS(
         SELECT 1 FROM public.g11_points_events reversal
           WHERE reversal.shop_id=original.shop_id
             AND reversal.customer_id=original.customer_id
             AND reversal.source_invoice_id=NEW.id
             AND reversal.source_event_id=original.id
             AND reversal.kind=CASE WHEN original.kind='REDEEM'
               THEN 'RESTORE_REDEEM' ELSE 'REVERSE_EARN' END
       )
  ) THEN
    RAISE EXCEPTION 'G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $g11_closed$;

ALTER FUNCTION public.g11_loyalty_closed_invoice_guard()
  OWNER TO ozzyl_g11_invoice_close_guard;
REVOKE ALL ON FUNCTION public.g11_loyalty_closed_invoice_guard()
  FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_bill_poster,ozzyl_cash_refund_executor;

DO $g11_closed_postflight$
DECLARE v_owner text; v_definer boolean; v_cfg text[]; v_role oid;
BEGIN
  SELECT p.proowner::regrole::text,p.prosecdef,p.proconfig
    INTO v_owner,v_definer,v_cfg
    FROM pg_proc p
    WHERE p.oid='public.g11_loyalty_closed_invoice_guard()'::regprocedure;
  v_role:='ozzyl_g11_invoice_close_guard'::regrole;
  IF v_owner<>'ozzyl_g11_invoice_close_guard' OR v_definer IS DISTINCT FROM true
     OR NOT ('search_path=pg_catalog, public'=ANY(v_cfg)
       OR 'search_path=pg_catalog,public'=ANY(v_cfg))
     OR has_table_privilege(v_role,'public.g11_points_events','SELECT')
     OR has_any_column_privilege(v_role,'public.g11_points_events','INSERT,UPDATE')
     OR has_table_privilege(v_role,'public.g11_points_events','DELETE')
     OR NOT has_column_privilege(v_role,'public.g11_points_events','shop_id','SELECT')
     OR NOT has_column_privilege(v_role,'public.g11_points_events','source_invoice_id','SELECT')
     OR has_function_privilege('ozzyl_app',
       'public.g11_loyalty_closed_invoice_guard()','EXECUTE')
     OR has_function_privilege('ozzyl_g16_bill_poster',
       'public.g11_loyalty_closed_invoice_guard()','EXECUTE')
  THEN
    RAISE EXCEPTION 'AGENT6_G11_CLOSED_GUARD_POSTFLIGHT_FAILED'
       USING ERRCODE='42501';
  END IF;
END $g11_closed_postflight$;
