-- QA-only additive G16 supplier settlement candidate. Requires original shift authority #21.
-- Original supplier payment/receipt and original cash_drawer_events are the only monetary ledgers.
-- These nullable foreign keys identify a source-backed paid-out/top-up subtype, NOT a generic adjustment.
-- No historic backfill: only a new, same-transaction CASH source can be confirmed.
DO $role$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_supplier_cash_writer') THEN
  CREATE ROLE ozzyl_g16_supplier_cash_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_supplier_cash_writer' AND
   (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname='ozzyl_g16_supplier_cash_writer')
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_ROLE_UNSAFE'; END IF;
END $role$;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_supplier_cash_writer;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean),
 public.g16_lock_active_branch(uuid,uuid,uuid,text) TO ozzyl_g16_supplier_cash_writer;
GRANT SELECT ON public.g16_shop_authority,public.cash_shifts,public.cash_drawer_events,
 public.purchase_payables,public.purchase_supplier_payments,public.purchase_supplier_return_allocations,
 public.purchase_supplier_refund_receivables,public.purchase_supplier_refund_receipts TO ozzyl_g16_supplier_cash_writer;
GRANT SELECT(shop_id,user_id,role,active,invite_revoked_at) ON public.memberships TO ozzyl_g16_supplier_cash_writer;
-- Row locks only. Original shift authority forbids this role from changing ACTIVE shifts.
GRANT UPDATE(epoch) ON public.g16_shop_authority TO ozzyl_g16_supplier_cash_writer;
GRANT UPDATE(active) ON public.memberships TO ozzyl_g16_supplier_cash_writer;
GRANT UPDATE(status) ON public.cash_shifts TO ozzyl_g16_supplier_cash_writer;
GRANT INSERT ON public.cash_drawer_events TO ozzyl_g16_supplier_cash_writer;
ALTER TABLE public.cash_drawer_events ADD COLUMN supplier_payment_id uuid,
 ADD COLUMN supplier_refund_receipt_id uuid;
ALTER TABLE public.cash_drawer_events
 ADD CONSTRAINT g16_supplier_cash_payment_fk FOREIGN KEY(shop_id,supplier_payment_id)
 REFERENCES public.purchase_supplier_payments(shop_id,id),
 ADD CONSTRAINT g16_supplier_cash_receipt_fk FOREIGN KEY(shop_id,supplier_refund_receipt_id)
 REFERENCES public.purchase_supplier_refund_receipts(shop_id,id),
 ADD CONSTRAINT g16_supplier_cash_direction CHECK(
  (supplier_payment_id IS NULL AND supplier_refund_receipt_id IS NULL)
  OR (supplier_payment_id IS NOT NULL AND supplier_refund_receipt_id IS NULL AND event_kind='CASH_PAID_OUT' AND invoice_payment_id IS NULL)
  OR (supplier_payment_id IS NULL AND supplier_refund_receipt_id IS NOT NULL AND event_kind='CASH_TOPUP' AND invoice_payment_id IS NULL));
CREATE UNIQUE INDEX g16_supplier_cash_payment_once ON public.cash_drawer_events(shop_id,supplier_payment_id) WHERE supplier_payment_id IS NOT NULL;
CREATE UNIQUE INDEX g16_supplier_cash_receipt_once ON public.cash_drawer_events(shop_id,supplier_refund_receipt_id) WHERE supplier_refund_receipt_id IS NOT NULL;
CREATE FUNCTION public.g16_supplier_cash_source_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF OLD.supplier_payment_id IS NOT NULL OR OLD.supplier_refund_receipt_id IS NOT NULL THEN
     RAISE EXCEPTION 'G16_SUPPLIER_CASH_SOURCE_IMMUTABLE' USING ERRCODE='23514';
   END IF;
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 END IF;
 IF NEW.supplier_payment_id IS NOT NULL OR NEW.supplier_refund_receipt_id IS NOT NULL THEN
   IF TG_OP<>'INSERT' OR current_user<>'ozzyl_g16_supplier_cash_writer' THEN
     RAISE EXCEPTION 'G16_SUPPLIER_CASH_WRITER_REQUIRED' USING ERRCODE='42501';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER g16_supplier_cash_source_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cash_drawer_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_supplier_cash_source_guard();
REVOKE ALL ON FUNCTION public.g16_supplier_cash_source_guard() FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.g16_confirm_original_supplier_cash(
 p_shop uuid,p_actor uuid,p_session text,p_shift uuid,p_payment uuid,p_receipt uuid
) RETURNS TABLE(event_id uuid,branch_id uuid,cashier_id uuid,amount_minor bigint,settled_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE src record; sh record; v_cashier_role text; v_kind text; v_reason text; v_balance numeric; v_id uuid; v_when timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR (p_payment IS NULL)=(p_receipt IS NULL)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_payment IS NOT NULL THEN
   SELECT p.amount_minor,p.method,p.recorded_by,p.reference,p.recorded_only,p.xmin::text AS xid,p.recorded_at AS effective_at,
          a.original_amount_minor AS ceiling,
          (SELECT COALESCE(sum(k.amount_minor),0) FROM public.purchase_supplier_payments k WHERE k.shop_id=p_shop AND k.payable_id=p.payable_id)+
          (SELECT COALESCE(sum(k.ap_offset_minor),0) FROM public.purchase_supplier_return_allocations k WHERE k.shop_id=p_shop AND k.payable_id=p.payable_id) AS aggregate
   INTO src FROM public.purchase_supplier_payments p JOIN public.purchase_payables a ON a.shop_id=p.shop_id AND a.id=p.payable_id
    WHERE p.shop_id=p_shop AND p.id=p_payment;
   v_kind:='CASH_PAID_OUT';v_reason:='Original supplier cash payment';
 ELSE
   SELECT p.amount_minor,p.method,p.recorded_by,p.reference,p.recorded_only,p.xmin::text AS xid,p.received_at AS effective_at,
          c.amount_minor AS ceiling,
          (SELECT COALESCE(sum(k.amount_minor),0) FROM public.purchase_supplier_refund_receipts k WHERE k.shop_id=p_shop AND k.receivable_id=p.receivable_id) AS aggregate
   INTO src FROM public.purchase_supplier_refund_receipts p JOIN public.purchase_supplier_refund_receivables c ON c.shop_id=p.shop_id AND c.id=p.receivable_id
    WHERE p.shop_id=p_shop AND p.id=p_receipt;
   v_kind:='CASH_TOPUP';v_reason:='Original supplier cash refund receipt';
 END IF;
 IF NOT FOUND OR src.xid IS DISTINCT FROM pg_current_xact_id()::text OR src.recorded_by IS DISTINCT FROM p_actor
 OR src.method<>'CASH' OR src.recorded_only IS DISTINCT FROM true OR src.amount_minor<=0 OR src.aggregate>src.ceiling
 OR src.effective_at<transaction_timestamp()-interval '5 minutes' OR src.effective_at>clock_timestamp()+interval '5 minutes'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 SELECT s.id,s.branch_id,s.cashier_user_id,s.status,s.opening_float_minor INTO sh FROM public.cash_shifts s
 WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.status<>'OPEN' OR sh.branch_id IS NULL THEN
   RAISE EXCEPTION 'G16_SUPPLIER_CASH_SHIFT_INVALID' USING ERRCODE='23514';
 END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 SELECT m.role INTO v_cashier_role FROM public.memberships m WHERE m.shop_id=p_shop AND m.user_id=sh.cashier_user_id AND m.active AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,sh.cashier_user_id,v_cashier_role);
 SELECT sh.opening_float_minor+
   COALESCE(sum(CASE WHEN d.event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric
        WHEN d.event_kind IN('CASH_REFUND','CASH_PAID_OUT') THEN -d.amount_minor::numeric ELSE 0 END),0)
 INTO v_balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 IF v_balance NOT BETWEEN 0 AND 9007199254740991 OR
    (v_kind='CASH_PAID_OUT' AND v_balance<src.amount_minor) OR
    (v_kind='CASH_TOPUP' AND v_balance+src.amount_minor>9007199254740991)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_DRAWER_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
   reason,reference,branch_id,supplier_payment_id,supplier_refund_receipt_id)
 VALUES(p_shop,p_shift,sh.cashier_user_id,p_actor,v_kind,src.amount_minor,v_reason,src.reference,sh.branch_id,p_payment,p_receipt)
 RETURNING d.id,d.recorded_at INTO v_id,v_when;
 RETURN QUERY SELECT v_id,sh.branch_id,sh.cashier_user_id,src.amount_minor,v_when;
END $$;
REVOKE ALL ON FUNCTION public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid) OWNER TO ozzyl_g16_supplier_cash_writer;
GRANT EXECUTE ON FUNCTION public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid) TO ozzyl_app;
