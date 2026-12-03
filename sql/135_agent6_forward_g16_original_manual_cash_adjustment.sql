-- QA-only original manual drawer command. Requires #21 and supplier cash settlement.
-- No new cash ledger; request identity is an immutable property of the original event.
ALTER TABLE public.cash_drawer_events ADD COLUMN g16_manual_request_key text;
ALTER TABLE public.cash_drawer_events ADD CONSTRAINT g16_manual_drawer_request_valid CHECK(
 g16_manual_request_key IS NULL OR (g16_manual_request_key ~ '^[A-Za-z0-9_-]{16,100}$'
 AND event_kind IN('CASH_TOPUP','CASH_PAID_OUT') AND invoice_payment_id IS NULL
 AND supplier_payment_id IS NULL AND supplier_refund_receipt_id IS NULL));
CREATE UNIQUE INDEX g16_manual_drawer_request_once ON public.cash_drawer_events(shop_id,shift_id,g16_manual_request_key)
 WHERE g16_manual_request_key IS NOT NULL;
GRANT INSERT ON public.cash_drawer_events TO ozzyl_g16_shift_handover_writer;
CREATE FUNCTION public.g16_guard_original_manual_drawer() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 AND NEW.event_kind IN('CASH_TOPUP','CASH_PAID_OUT') THEN
  IF current_user='ozzyl_g16_supplier_cash_writer' AND NEW.g16_manual_request_key IS NULL
    AND (NEW.supplier_payment_id IS NOT NULL OR NEW.supplier_refund_receipt_id IS NOT NULL) THEN RETURN NEW; END IF;
  IF current_user<>'ozzyl_g16_shift_handover_writer' OR NEW.g16_manual_request_key IS NULL
    OR NEW.supplier_payment_id IS NOT NULL OR NEW.supplier_refund_receipt_id IS NOT NULL
  THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF NEW.g16_manual_request_key IS NOT NULL THEN
  RAISE EXCEPTION 'G16_MANUAL_DRAWER_ACTIVE_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER g16_original_manual_drawer BEFORE INSERT ON public.cash_drawer_events FOR EACH ROW
 EXECUTE FUNCTION public.g16_guard_original_manual_drawer();
REVOKE ALL ON FUNCTION public.g16_guard_original_manual_drawer() FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.g16_post_original_manual_drawer(p_shop uuid,p_shift uuid,p_actor uuid,p_session text,
 p_kind text,p_amount bigint,p_reason text,p_reference text,p_key text)
 RETURNS TABLE(id uuid,recorded_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s record; old_event record; v_cashier_role text; v_balance numeric; v_id uuid; v_when timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN('CASH_TOPUP','CASH_PAID_OUT') OR p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991
 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 5 AND 300
 OR (p_reference IS NOT NULL AND char_length(btrim(p_reference)) NOT BETWEEN 1 AND 120)
 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
 THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_INVALID_INPUT' USING ERRCODE='23514'; END IF;
 SELECT * INTO s FROM public.cash_shifts h WHERE h.shop_id=p_shop AND h.id=p_shift FOR UPDATE;
 IF NOT FOUND OR s.branch_id IS NULL THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,s.branch_id,p_actor,'OWNER');
 SELECT m.role INTO v_cashier_role FROM public.memberships m WHERE m.shop_id=p_shop AND m.user_id=s.cashier_user_id AND m.active AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,s.branch_id,s.cashier_user_id,v_cashier_role);
 SELECT d.* INTO old_event FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift AND d.g16_manual_request_key=p_key;
 IF FOUND THEN
  IF old_event.actor_user_id IS DISTINCT FROM p_actor OR old_event.event_kind IS DISTINCT FROM p_kind
   OR old_event.amount_minor IS DISTINCT FROM p_amount OR old_event.reason IS DISTINCT FROM btrim(p_reason)
   OR old_event.reference IS DISTINCT FROM btrim(p_reference) OR old_event.branch_id IS DISTINCT FROM s.branch_id
  THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_REQUEST_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN QUERY SELECT old_event.id,old_event.recorded_at; RETURN;
 END IF;
 IF s.status<>'OPEN' THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_SHIFT_CLOSED' USING ERRCODE='23514'; END IF;
 SELECT s.opening_float_minor+COALESCE(sum(CASE WHEN d.event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric ELSE -d.amount_minor::numeric END),0)
 INTO v_balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 IF v_balance NOT BETWEEN 0 AND 9007199254740991 OR (p_kind='CASH_PAID_OUT' AND v_balance<p_amount)
 OR (p_kind='CASH_TOPUP' AND v_balance+p_amount>9007199254740991)
 THEN RAISE EXCEPTION 'G16_MANUAL_DRAWER_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason,reference,branch_id,g16_manual_request_key)
 VALUES(p_shop,p_shift,s.cashier_user_id,p_actor,p_kind,p_amount,btrim(p_reason),btrim(p_reference),s.branch_id,p_key)
 RETURNING d.id,d.recorded_at INTO v_id,v_when;
 RETURN QUERY SELECT v_id,v_when;
END $$;
REVOKE ALL ON FUNCTION public.g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) OWNER TO ozzyl_g16_shift_handover_writer;
GRANT EXECUTE ON FUNCTION public.g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text) TO ozzyl_app;
