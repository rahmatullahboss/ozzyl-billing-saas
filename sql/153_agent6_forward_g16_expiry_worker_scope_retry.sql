-- QA-only operational hardening. Original owner consent and stock writer remain authoritative.
-- Operator-provisioned login grants are not customer configuration or financial records.
CREATE TABLE public.g16_expiry_worker_assignments(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 login_oid oid NOT NULL, login_name name NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 valid_until timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 approval_reference text NOT NULL CHECK(length(btrim(approval_reference)) BETWEEN 8 AND 300),
 lock_anchor smallint NOT NULL DEFAULT 0 CHECK(lock_anchor=0),
 PRIMARY KEY(shop_id,login_oid), CHECK(valid_until>granted_at)
);
ALTER TABLE public.g16_expiry_worker_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_expiry_worker_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.g16_expiry_worker_assignments FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
CREATE POLICY g16_expiry_scope_reader ON public.g16_expiry_worker_assignments FOR SELECT TO ozzyl_g16_authority_reader
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g16_expiry_scope_lock ON public.g16_expiry_worker_assignments FOR UPDATE TO ozzyl_g16_authority_reader
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND lock_anchor=0);
GRANT SELECT(shop_id,login_oid,login_name,enabled,valid_until),UPDATE(lock_anchor)
 ON public.g16_expiry_worker_assignments TO ozzyl_g16_authority_reader;

CREATE TABLE public.g16_expiry_attempt_state(
 shop_id uuid NOT NULL, invoice_id uuid NOT NULL,
 last_attempt_at timestamptz NOT NULL, retry_after timestamptz NOT NULL,
 attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 2147483647),
 last_result text NOT NULL CHECK(last_result='MANUAL_REVIEW' OR last_result~'^ERROR:[A-Z0-9_]{1,100}$'),
 execution_login name NOT NULL,
 PRIMARY KEY(shop_id,invoice_id),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES public.invoices(shop_id,id),
 CHECK(retry_after>=last_attempt_at)
);
ALTER TABLE public.g16_expiry_attempt_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_expiry_attempt_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.g16_expiry_attempt_state FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
CREATE POLICY g16_expiry_attempt_read ON public.g16_expiry_attempt_state FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g16_expiry_attempt_insert ON public.g16_expiry_attempt_state FOR INSERT TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND execution_login=session_user);
CREATE POLICY g16_expiry_attempt_update ON public.g16_expiry_attempt_state FOR UPDATE TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND execution_login=session_user);
GRANT SELECT,INSERT,UPDATE(last_attempt_at,retry_after,attempts,last_result,execution_login)
 ON public.g16_expiry_attempt_state TO ozzyl_g16_bill_poster;

-- Validate actual login/role and explicit operator assignment at every queue and attempt boundary.
-- Shared row lock serializes revocation with any already-authorized transaction.
CREATE FUNCTION public.g16_assert_expiry_worker_scope(p_shop uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE principal_oid oid;
BEGIN
 IF p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR session_user='ozzyl_app' OR NOT pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE')
 OR pg_has_role(session_user,'ozzyl_g16_executor','MEMBER') OR pg_has_role(session_user,'ozzyl_g16_bill_poster','MEMBER')
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 SELECT oid INTO principal_oid FROM pg_roles WHERE rolname=session_user AND rolcanlogin
  AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 -- A worker login may inherit exactly the expiry group, never general
 -- read/write roles or administrative membership in its own group.
 IF has_schema_privilege(principal_oid,'public','CREATE')
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=principal_oid
   AND (m.roleid<>'ozzyl_g16_expiry_executor'::regrole OR m.admin_option))
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member='ozzyl_g16_expiry_executor'::regrole)
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_WORKER_ROLE_UNSAFE' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.g16_expiry_worker_assignments
 WHERE shop_id=p_shop AND login_oid=principal_oid AND login_name=session_user
 AND enabled AND valid_until>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.g16_assert_expiry_worker_scope(uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_assert_expiry_worker_scope(uuid) OWNER TO ozzyl_g16_authority_reader;
GRANT EXECUTE ON FUNCTION public.g16_assert_expiry_worker_scope(uuid) TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.g16_due_auto_expiry_orders(p_shop uuid,p_limit integer)
 RETURNS TABLE(invoice_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE') OR p_shop IS NULL
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_QUEUE_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_expiry_worker_scope(p_shop);
 RETURN QUERY SELECT i.id FROM public.invoices i LEFT JOIN public.g16_expiry_attempt_state a ON a.shop_id=i.shop_id AND a.invoice_id=i.id WHERE i.shop_id=p_shop AND i.tracked_order AND i.status='POSTED'
 AND i.delivery_stage IN ('PENDING','READY') AND i.paid_minor=0 AND i.reservation_auto_release_by IS NOT NULL
 AND i.reservation_expires_on<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=p_shop AND a.mode='ACTIVE')
 AND NOT EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM public.invoice_handovers h WHERE h.shop_id=p_shop AND h.invoice_id=i.id)
 AND (a.retry_after IS NULL OR a.retry_after<=clock_timestamp())
 ORDER BY a.last_attempt_at NULLS FIRST,i.reservation_expires_on,i.id LIMIT p_limit;
END $f$;

-- Original expiry body stays unchanged and is no longer directly callable by the worker.
ALTER FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) RENAME TO g16_expire_original_authorized_order_private;
REVOKE ALL ON FUNCTION public.g16_expire_original_authorized_order_private(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_expire_original_authorized_order(p_shop uuid,p_invoice uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE v_result text; v_now timestamptz; v_state text; v_msg text;
BEGIN
 PERFORM public.g16_assert_expiry_worker_scope(p_shop);
 -- Match existing order of authority and invoice locks, then inspect retry state.
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RETURN 'NOT_ACTIVE'; END IF;
 PERFORM 1 FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND THEN RETURN 'NOT_AUTHORIZED'; END IF;
 IF EXISTS(SELECT 1 FROM public.g16_expiry_attempt_state a JOIN public.invoices i
  ON i.shop_id=a.shop_id AND i.id=a.invoice_id
  WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice AND a.retry_after>clock_timestamp()
    AND i.status='POSTED' AND i.reservation_auto_release_by IS NOT NULL)
 THEN RETURN 'DEFERRED'; END IF;
 BEGIN
  v_result:=public.g16_expire_original_authorized_order_private(p_shop,p_invoice);
 EXCEPTION WHEN SQLSTATE '42501' OR SQLSTATE '23514' OR SQLSTATE '23505' OR SQLSTATE '55P03' THEN
  -- The subtransaction rolls back every original custody mutation before recording a bounded retry.
  GET STACKED DIAGNOSTICS v_state=RETURNED_SQLSTATE,v_msg=MESSAGE_TEXT;
  v_result:='ERROR:'||CASE WHEN v_msg~'^G16_[A-Z0-9_]{1,90}$' THEN v_msg ELSE v_state END;
 END;
 IF v_result='MANUAL_REVIEW' OR v_result LIKE 'ERROR:%' THEN
  v_now:=clock_timestamp();
  INSERT INTO public.g16_expiry_attempt_state(shop_id,invoice_id,last_attempt_at,retry_after,attempts,last_result,execution_login)
   VALUES(p_shop,p_invoice,v_now,v_now+interval '15 minutes',1,v_result,session_user)
   ON CONFLICT(shop_id,invoice_id) DO UPDATE SET last_attempt_at=excluded.last_attempt_at,
     retry_after=excluded.retry_after,attempts=least(g16_expiry_attempt_state.attempts::bigint+1,2147483647)::integer,
     last_result=excluded.last_result,execution_login=excluded.execution_login;
 END IF;
 RETURN v_result;
END $f$;
REVOKE ALL ON FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) TO ozzyl_g16_expiry_executor;
