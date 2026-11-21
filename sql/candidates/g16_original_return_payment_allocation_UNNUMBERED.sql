-- QA-only: original refund/payment provenance, never another money ledger or provider reversal.
-- No historic imputation; an explicit current confirmed allocation is required.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_refund_allocation_writer') THEN
  CREATE ROLE ozzyl_g16_refund_allocation_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_refund_allocation_writer' AND
  (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname='ozzyl_g16_refund_allocation_writer')
 THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_ROLE_UNSAFE'; END IF;
END $$;
CREATE TABLE public.g16_refund_payment_allocations(
 shop_id uuid NOT NULL,invoice_id uuid NOT NULL,refund_id uuid NOT NULL,payment_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
 actor_user_id uuid NOT NULL REFERENCES public.users(id),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,refund_id,payment_id),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES public.invoices(shop_id,id),
 FOREIGN KEY(shop_id,refund_id) REFERENCES public.refund_records(shop_id,id),
 FOREIGN KEY(shop_id,payment_id) REFERENCES public.invoice_payments(shop_id,id)
);
CREATE INDEX g16_refund_alloc_invoice ON public.g16_refund_payment_allocations(shop_id,invoice_id,payment_id);
ALTER TABLE public.g16_refund_payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_refund_payment_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_refund_alloc_scope ON public.g16_refund_payment_allocations
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid) WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_refund_payment_allocations FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.g16_refund_payment_allocations TO ozzyl_app,ozzyl_g16_refund_allocation_writer;
GRANT INSERT ON public.g16_refund_payment_allocations TO ozzyl_g16_refund_allocation_writer;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_refund_allocation_writer;
GRANT SELECT ON public.invoices,public.invoice_payments,public.refund_records,public.invoice_order_returns,public.invoice_order_partial_returns,public.g16_shop_authority TO ozzyl_g16_refund_allocation_writer;
-- Dedicated NOLOGIN function owner only; row locks, no generic app metadata grant.
GRANT UPDATE(status) ON public.invoices TO ozzyl_g16_refund_allocation_writer;
GRANT UPDATE(epoch) ON public.g16_shop_authority TO ozzyl_g16_refund_allocation_writer;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean), public.g16_lock_active_branch(uuid,uuid,uuid,text) TO ozzyl_g16_refund_allocation_writer;
CREATE FUNCTION public.g16_allocate_original_return_payment(p_shop uuid,p_invoice uuid,p_refund uuid,p_actor uuid,p_session text,p_sources jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record;r record;p record;x jsonb;v_amount bigint;v_total numeric:=0;v_prior numeric;v_result jsonb:='[]';
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.issue_branch_id IS NULL OR i.status NOT IN('POSTED','REFUNDED')
 THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text xid INTO r FROM public.refund_records WHERE shop_id=p_shop AND id=p_refund AND invoice_id=p_invoice;
 IF NOT FOUND OR r.xid IS DISTINCT FROM pg_current_xact_id()::text OR r.actor_user_id IS DISTINCT FROM p_actor OR r.refund_branch_id IS NULL OR r.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
 OR r.original_cashier_user_id IS DISTINCT FROM i.cashier_user_id
 OR EXISTS(SELECT 1 FROM public.g16_refund_payment_allocations WHERE shop_id=p_shop AND refund_id=p_refund)
 OR jsonb_typeof(p_sources) IS DISTINCT FROM 'array' OR jsonb_array_length(p_sources) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT j.value->>'paymentId') FROM jsonb_array_elements(p_sources) j(value))<>jsonb_array_length(p_sources)
 THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,r.refund_branch_id,p_actor,'OWNER');
 IF (r.partial_return_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns e WHERE e.shop_id=p_shop AND e.invoice_id=p_invoice AND e.id=r.partial_return_id AND e.actor_user_id=p_actor AND e.refund_minor=r.amount_minor AND e.xmin::text=pg_current_xact_id()::text))
 OR (r.partial_return_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.invoice_order_returns e WHERE e.shop_id=p_shop AND e.invoice_id=p_invoice AND e.actor_user_id=p_actor AND e.refund_minor=r.amount_minor AND e.xmin::text=pg_current_xact_id()::text))
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.refund_records f WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice AND f.id<>p_refund AND
    f.amount_minor<>(SELECT COALESCE(sum(a.amount_minor),0) FROM public.g16_refund_payment_allocations a WHERE a.shop_id=f.shop_id AND a.refund_id=f.id))
 THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_HISTORY_INCOMPLETE' USING ERRCODE='23514'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(p_sources) ORDER BY value->>'paymentId' LOOP
  IF x->>'amountMinor' IS NULL OR x->>'amountMinor' !~ '^[1-9][0-9]{0,15}$'
  THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_AMOUNT_INVALID' USING ERRCODE='23514'; END IF;
  v_amount:=(x->>'amountMinor')::bigint;
  SELECT * INTO p FROM public.invoice_payments WHERE shop_id=p_shop AND id=(x->>'paymentId')::uuid AND invoice_id=p_invoice;
  IF NOT FOUND OR p.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR p.collected_branch_id IS NULL OR p.received_at IS NULL OR p.received_at>r.recorded_at OR p.received_by IS NULL
  THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_PAYMENT_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(amount_minor),0) INTO v_prior FROM public.g16_refund_payment_allocations WHERE shop_id=p_shop AND payment_id=p.id;
  IF v_amount+v_prior>p.amount_minor THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_OVER_PAYMENT' USING ERRCODE='23514'; END IF;
  INSERT INTO public.g16_refund_payment_allocations(shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id)
  VALUES(p_shop,p_invoice,p_refund,p.id,v_amount,p_actor);
  v_total:=v_total+v_amount;
  v_result:=v_result||jsonb_build_array(jsonb_build_object('paymentId',p.id,'amountMinor',v_amount));
 END LOOP;
 IF v_total<>r.amount_minor THEN RAISE EXCEPTION 'G16_REFUND_ALLOCATION_TOTAL_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN v_result;
END $$;
ALTER FUNCTION public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb) OWNER TO ozzyl_g16_refund_allocation_writer;
REVOKE ALL ON FUNCTION public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb) TO ozzyl_app;
