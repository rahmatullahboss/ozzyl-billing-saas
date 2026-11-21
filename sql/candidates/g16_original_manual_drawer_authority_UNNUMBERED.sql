-- QA-only follow-on: authenticated ACTIVE original manual drawer adjustment.
-- Requires original shift authority and supplier cash settlement. No new ledger.
ALTER TABLE public.cash_drawer_events ADD COLUMN manual_adjustment_key text;
ALTER TABLE public.cash_drawer_events ADD CONSTRAINT g16_manual_drawer_key_scope CHECK(
 manual_adjustment_key IS NULL OR (manual_adjustment_key ~ '^[A-Za-z0-9_-]{16,100}$'
 AND event_kind IN ('CASH_TOPUP','CASH_PAID_OUT') AND invoice_payment_id IS NULL
 AND supplier_payment_id IS NULL AND supplier_refund_receipt_id IS NULL));
CREATE UNIQUE INDEX g16_manual_drawer_once ON public.cash_drawer_events(shop_id,shift_id,manual_adjustment_key)
 WHERE manual_adjustment_key IS NOT NULL;
GRANT INSERT ON public.cash_drawer_events TO ozzyl_g16_shift_handover_writer;
CREATE FUNCTION public.g16_guard_original_drawer_adjustment() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.event_kind IN ('CASH_TOPUP','CASH_PAID_OUT')
    AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
   IF current_user='ozzyl_g16_shift_handover_writer' AND NEW.manual_adjustment_key IS NOT NULL
      AND NEW.supplier_payment_id IS NULL AND NEW.supplier_refund_receipt_id IS NULL THEN RETURN NEW; END IF;
   IF current_user='ozzyl_g16_supplier_cash_writer' AND NEW.manual_adjustment_key IS NULL
      AND (NEW.supplier_payment_id IS NOT NULL OR NEW.supplier_refund_receipt_id IS NOT NULL) THEN RETURN NEW; END IF;
   RAISE EXCEPTION 'G16_DRAWER_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF NEW.manual_adjustment_key IS NOT NULL THEN
   RAISE EXCEPTION 'G16_DRAWER_MANUAL_KEY_SCOPE_INVALID' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER g16_original_drawer_adjustment_guard BEFORE INSERT ON public.cash_drawer_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_guard_original_drawer_adjustment();
REVOKE ALL ON FUNCTION public.g16_guard_original_drawer_adjustment() FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.g16_adjust_original_cash_drawer(p_shop uuid,p_shift uuid,p_actor uuid,p_session text,
 p_kind text,p_amount bigint,p_reason text,p_reference text,p_key text)
 RETURNS TABLE(id uuid,recorded_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE sh record; prior record; balance numeric; new_id uuid; new_at timestamptz; cashier_role text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_DRAWER_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_DRAWER_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('CASH_TOPUP','CASH_PAID_OUT') OR p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991
 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 5 AND 300
 OR (p_reference IS NOT NULL AND char_length(btrim(p_reference)) NOT BETWEEN 1 AND 120)
 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
 THEN RAISE EXCEPTION 'G16_DRAWER_ADJUST_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT s.id,s.branch_id,s.cashier_user_id,s.status,s.opening_float_minor INTO sh
 FROM public.cash_shifts s WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.branch_id IS NULL THEN RAISE EXCEPTION 'G16_DRAWER_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 SELECT m.role INTO cashier_role FROM public.memberships m
 WHERE m.shop_id=p_shop AND m.user_id=sh.cashier_user_id AND m.active AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_DRAWER_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,sh.cashier_user_id,cashier_role);
 SELECT d.id,d.recorded_at,d.event_kind,d.amount_minor,d.reason,d.reference,d.actor_user_id INTO prior
 FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift AND d.manual_adjustment_key=p_key;
 IF FOUND THEN
   IF (prior.event_kind,prior.amount_minor,prior.reason,prior.reference,prior.actor_user_id)
     IS DISTINCT FROM (p_kind,p_amount,btrim(p_reason),nullif(btrim(p_reference),''),p_actor)
   THEN RAISE EXCEPTION 'G16_DRAWER_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
   RETURN QUERY SELECT prior.id,prior.recorded_at; RETURN;
 END IF;
 IF sh.status<>'OPEN' THEN RAISE EXCEPTION 'G16_DRAWER_SHIFT_CLOSED' USING ERRCODE='23514'; END IF;
 SELECT sh.opening_float_minor+coalesce(sum(CASE WHEN d.event_kind IN ('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric
 WHEN d.event_kind IN ('CASH_REFUND','CASH_PAID_OUT') THEN -d.amount_minor::numeric ELSE 0 END),0)
 INTO balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 IF balance NOT BETWEEN 0 AND 9007199254740991 OR
 (p_kind='CASH_PAID_OUT' AND balance<p_amount) OR (p_kind='CASH_TOPUP' AND balance+p_amount>9007199254740991)
 THEN RAISE EXCEPTION 'G16_DRAWER_ADJUST_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
 reason,reference,branch_id,manual_adjustment_key)
 VALUES(p_shop,p_shift,sh.cashier_user_id,p_actor,p_kind,p_amount,btrim(p_reason),nullif(btrim(p_reference),''),sh.branch_id,p_key)
 RETURNING d.id,d.recorded_at INTO new_id,new_at;
 RETURN QUERY SELECT new_id,new_at;
END $$;
REVOKE ALL ON FUNCTION public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) OWNER TO ozzyl_g16_shift_handover_writer;
GRANT EXECUTE ON FUNCTION public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) TO ozzyl_app;
