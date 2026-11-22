-- QA-only: retain the original 038 payout writer and its ledger, add
-- transaction-duration session and actual drawer branch/cashier qualification.
-- Requires the original least-privilege G16 authorization reader.
CREATE FUNCTION public.g16_assert_cash_refund_principal(
 p_shop uuid,p_actor uuid,p_session text,p_branch uuid DEFAULT NULL,p_cashier uuid DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_role text;
BEGIN
 IF session_user='ozzyl_app' OR NOT pg_has_role(session_user,'ozzyl_cash_refund_executor','USAGE')
 OR p_shop IS NULL OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR p_session !~ '^[a-f0-9]{64}$'
 OR (p_branch IS NULL)<>(p_cashier IS NULL)
 THEN RAISE EXCEPTION 'G16_CASH_REFUND_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.sessions s WHERE s.token_hash=p_session AND s.user_id=p_actor
  AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_CASH_REFUND_SESSION_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.memberships m JOIN public.shops s ON s.id=m.shop_id
  WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL
   AND s.subscription_disabled_at IS NULL AND (s.subscription_mode='ONGOING' OR s.active_until>clock_timestamp())
  FOR SHARE OF m,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_CASH_REFUND_OWNER_REVOKED' USING ERRCODE='42501'; END IF;
 IF p_branch IS NOT NULL THEN
  PERFORM 1 FROM public.branches WHERE shop_id=p_shop AND id=p_branch AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_CASH_REFUND_BRANCH_INACTIVE' USING ERRCODE='42501'; END IF;
  SELECT role INTO v_role FROM public.memberships WHERE shop_id=p_shop AND user_id=p_cashier
   AND active AND invite_revoked_at IS NULL FOR SHARE;
  IF NOT FOUND OR v_role NOT IN('OWNER','CASHIER')
  THEN RAISE EXCEPTION 'G16_CASH_REFUND_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
  IF v_role='CASHIER' THEN
   PERFORM 1 FROM public.branch_memberships WHERE shop_id=p_shop AND branch_id=p_branch AND user_id=p_cashier
    AND active AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_CASH_REFUND_CASHIER_BRANCH_REVOKED' USING ERRCODE='42501'; END IF;
  END IF;
 END IF;
 RETURN true;
END $$;
ALTER FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid) OWNER TO ozzyl_g16_authority_reader;
REVOKE ALL ON FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid) TO ozzyl_cash_refund_executor;

-- SECURITY INVOKER: only the existing original payout definer has INSERT
-- privilege. No new payout/ledger grants, no alternate money command.
-- The original writer locks refund and shift before this point. Recheck
-- actual immutable shift identity and source authority, not caller metadata.
CREATE FUNCTION public.g16_cash_refund_payout_principal_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE v_mode text;sh record;
BEGIN
 SELECT mode INTO v_mode FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id FOR SHARE;
 IF v_mode IS DISTINCT FROM 'ACTIVE' THEN RETURN NEW; END IF;
 SELECT branch_id,cashier_user_id,status INTO sh FROM public.cash_shifts
  WHERE shop_id=NEW.shop_id AND id=NEW.shift_id FOR UPDATE;
 IF NOT FOUND OR sh.branch_id IS NULL OR sh.cashier_user_id IS DISTINCT FROM NEW.cashier_user_id OR sh.status<>'OPEN'
 THEN RAISE EXCEPTION 'G16_CASH_REFUND_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_assert_cash_refund_principal(NEW.shop_id,NEW.owner_user_id,
  NULLIF(current_setting('app.g16_cash_refund_session_hash',true),''),sh.branch_id,sh.cashier_user_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.g16_cash_refund_payout_principal_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_cash_refund_payout_principal_guard BEFORE INSERT ON public.cash_refund_payouts
 FOR EACH ROW EXECUTE FUNCTION public.g16_cash_refund_payout_principal_guard();
