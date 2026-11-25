-- QA-ONLY / UNNUMBERED. Same-XID original paid-backed warranty CASH exception
-- to existing 038 principal validator. Never grant ozzyl_app any original cash role.
-- The ordinary standalone executor login keeps all existing checks unchanged.
BEGIN;
CREATE FUNCTION public.g16_original_cash_warranty_source_proof(
 p_shop uuid,p_actor uuid,p_session text,p_branch uuid,p_cashier uuid
) RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,public AS $witness$
 SELECT session_user='ozzyl_app'
   AND p_shop IS NOT DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
   AND p_session IS NOT NULL AND p_session ~ '^[a-f0-9]{64}$'
   AND p_branch IS NOT NULL AND p_cashier IS NOT NULL
   AND NOT pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER')
   AND EXISTS(
    SELECT 1 FROM public.refund_records cash
    JOIN public.invoice_order_partial_returns ret
      ON ret.shop_id=cash.shop_id AND ret.id=cash.partial_return_id
      AND ret.invoice_id=cash.invoice_id
    JOIN public.warranty_claims claim
      ON claim.shop_id=ret.shop_id AND claim.id=ret.warranty_exchange_claim_id
    JOIN public.invoices original
      ON original.shop_id=ret.shop_id AND original.id=ret.invoice_id
    JOIN public.g10_exchange_allocations pair
      ON pair.shop_id=ret.shop_id AND pair.original_return_id=ret.id
      AND pair.original_invoice_id=original.id
      AND pair.actor_user_id=p_actor
    JOIN public.refund_records internal
      ON internal.shop_id=pair.shop_id AND internal.id=pair.original_refund_id
      AND internal.partial_return_id=ret.id AND internal.method='EXCHANGE_CREDIT'
    JOIN public.cash_shifts shift
      ON shift.shop_id=cash.shop_id AND shift.branch_id=p_branch
      AND shift.cashier_user_id=p_cashier AND shift.status='OPEN'
    WHERE cash.shop_id=p_shop AND cash.method='CASH'
      AND cash.actor_user_id=p_actor
      AND cash.original_cashier_user_id=original.cashier_user_id
      AND original.issue_branch_id=p_branch
      AND cash.refund_branch_id=p_branch
      AND cash.amount_minor>0
      AND cash.amount_minor+pair.allocated_minor=ret.refund_minor
      AND internal.amount_minor=pair.allocated_minor
      AND original.paid_minor=ret.refund_minor
      AND original.total_minor=ret.credit_minor
      AND original.status='POSTED' AND original.tracked_order
      AND claim.status='REPLACEMENT_APPROVED'
      AND claim.serial_unit_id IS NOT NULL
      AND ret.actor_user_id=p_actor
      AND cash.xmin::text=pg_current_xact_id()::text
      AND ret.xmin::text=pg_current_xact_id()::text
      AND internal.xmin::text=pg_current_xact_id()::text
      AND pair.xmin::text=pg_current_xact_id()::text
   )
$witness$;
ALTER FUNCTION public.g16_original_cash_warranty_source_proof(uuid,uuid,text,uuid,uuid)
 OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_original_cash_warranty_source_proof(uuid,uuid,text,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_original_cash_warranty_source_proof(uuid,uuid,text,uuid,uuid)
 TO ozzyl_g16_authority_reader;
CREATE OR REPLACE FUNCTION public.g16_assert_cash_refund_principal(
 p_shop uuid,p_actor uuid,p_session text,p_branch uuid DEFAULT NULL,p_cashier uuid DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE v_role text;
BEGIN
 IF (
   session_user='ozzyl_app' AND NOT
     public.g16_original_cash_warranty_source_proof(p_shop,p_actor,p_session,p_branch,p_cashier)
 ) OR (
   session_user<>'ozzyl_app' AND NOT pg_has_role(session_user,'ozzyl_cash_refund_executor','USAGE')
 )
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
ALTER FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)
 OWNER TO ozzyl_g16_authority_reader;
REVOKE ALL ON FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)
 TO ozzyl_cash_refund_executor;
COMMIT;
