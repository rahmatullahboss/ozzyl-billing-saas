-- GL05BJ / SQL300: exact Owner-only one-purchase AP/GL source-to-journal
-- reconciliation. READ ONLY. No bank verification, no posting or auto-backfill.
-- A non-cash recorded payment must never silently reduce posted AP.
CREATE FUNCTION public.g17_supplier_ap_gl_reconcile(p_shop uuid,p_receipt uuid)
RETURNS TABLE(
 status text,source_consistent boolean,linked_journals_valid boolean,
 original_minor text,recorded_due_minor text,
 posted_ap_remaining_minor text,operational_gl_gap_minor text,
 recorded_noncash_minor text,refund_claim_remaining_minor text,
 source_payment_count bigint,source_return_count bigint,source_refund_count bigint,
 linked_journal_count bigint,missing_cash_journal_count bigint,
 missing_return_journal_count bigint,missing_refund_journal_count bigint,
 reason text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $reconcile$
DECLARE
 v_payable public.purchase_payables%ROWTYPE;
 v_payment public.purchase_supplier_payments%ROWTYPE;
 v_return public.purchase_supplier_returns%ROWTYPE;
 v_refund public.purchase_supplier_refund_receipts%ROWTYPE;
 v_journal public.gl_journal_entries%ROWTYPE;
 v_original_journal public.gl_journal_entries%ROWTYPE;
 v_original_ap_account text;v_original_inventory_account text;
 v_move public.stock_movements%ROWTYPE;
 v_cost public.cogs_stock_events%ROWTYPE;
 v_alloc public.purchase_supplier_return_allocations%ROWTYPE;
 v_claim public.purchase_supplier_refund_receivables%ROWTYPE;
 v_drawer public.cash_drawer_events%ROWTYPE;
 v_adjust record;v_original record;v_core record;v_costproof record;
 v_cash_paid numeric:=0;v_return_ap numeric:=0;v_claim_booked numeric:=0;
 v_refund_booked numeric:=0;v_noncash numeric:=0;v_expected numeric;
 v_left numeric;v_gap numeric;v_unverified boolean:=false;
 v_reason text:=NULL;v_verify boolean;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
 NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 status:='RECEIPT_OR_PAYABLE_MISSING';
 source_consistent:=false;linked_journals_valid:=false;
 original_minor:=NULL;recorded_due_minor:=NULL;
 posted_ap_remaining_minor:=NULL;operational_gl_gap_minor:=NULL;
 recorded_noncash_minor:=NULL;refund_claim_remaining_minor:=NULL;
 source_payment_count:=0;source_return_count:=0;source_refund_count:=0;
 linked_journal_count:=0;missing_cash_journal_count:=0;
 missing_return_journal_count:=0;missing_refund_journal_count:=0;
 reason:='RECEIPT_OR_PAYABLE_MISSING';
 SELECT * INTO v_payable FROM public.purchase_payables p
 WHERE p.shop_id=p_shop AND p.receipt_id=p_receipt;
 IF NOT FOUND THEN RETURN NEXT;RETURN;END IF;
 SELECT * INTO v_adjust FROM public.g17_grn_ap_adjustment_source_readback(p_shop,p_receipt);
 SELECT * INTO v_costproof FROM public.g17_grn_ap_supplier_return_cost_readback(p_shop,p_receipt);
 source_payment_count:=v_adjust.payment_count;
 source_return_count:=v_adjust.return_count;
 source_refund_count:=v_adjust.refund_receipt_count;
 IF v_adjust.source_consistent IS DISTINCT FROM true OR v_adjust.scan_overflow
 OR v_costproof.source_consistent IS DISTINCT FROM true OR v_costproof.scan_overflow
 OR v_costproof.return_count IS DISTINCT FROM v_costproof.verified_return_count
 OR v_costproof.return_credit_minor IS DISTINCT FROM v_adjust.return_credit_minor
 THEN
  status:='SOURCE_EVIDENCE_CONFLICT';reason:='SOURCE_OR_RETURN_COST_NOT_VERIFIED';
  RETURN NEXT;RETURN;
 END IF;
 source_consistent:=true;
 original_minor:=v_adjust.original_minor;recorded_due_minor:=v_adjust.recorded_due_minor;
 SELECT * INTO v_original FROM public.g17_recompute_grn_ap_journal_receipt(p_shop,p_receipt);
 IF v_original.journal_found IS DISTINCT FROM true THEN
  status:='ORIGINAL_AP_JOURNAL_NOT_POSTED';
  reason:='ORIGINAL_AP_JOURNAL_NOT_POSTED';RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_core FROM public.g17_recompute_grn_ap_source_digest_core(p_shop,p_receipt,false);
 IF v_original.receipt_digest_matches IS DISTINCT FROM true
 OR v_original.audit_matches IS DISTINCT FROM true
 OR v_original.journal_lines_valid IS DISTINCT FROM true
 OR v_core.source_verified IS DISTINCT FROM true
 OR v_core.digest_matches IS DISTINCT FROM true
 OR v_core.source_amount_minor IS DISTINCT FROM v_adjust.original_minor
 THEN status:='ORIGINAL_GRN_JOURNAL_CONFLICT';
 reason:='ORIGINAL_SOURCE_OR_RECEIPT_DIGEST_INVALID';RETURN NEXT;RETURN;END IF;
 SELECT * INTO v_original_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='PURCHASE_GRN_AP_VERIFIED' AND j.source_id=p_receipt::text;
 SELECT x->>'accountId' INTO v_original_ap_account FROM jsonb_array_elements(v_original_journal.lines) x
 WHERE x->>'lineId'='supplier-ap-credit';
 SELECT x->>'accountId' INTO v_original_inventory_account FROM jsonb_array_elements(v_original_journal.lines) x
 WHERE x->>'lineId'='inventory-grn-debit';
 IF v_original_ap_account IS NULL OR v_original_inventory_account IS NULL THEN
  status:='ORIGINAL_GRN_JOURNAL_CONFLICT';reason:='ORIGINAL_ACCOUNT_SNAPSHOT_MISSING';RETURN NEXT;RETURN;END IF;
 linked_journal_count:=1;

 -- Each supplier cash payment needs its own exactly matching source-linked
 -- immutable receipt. Manual mobile/bank is separate recorded-only evidence.
 FOR v_payment IN SELECT * FROM public.purchase_supplier_payments p
 WHERE p.shop_id=p_shop AND p.payable_id=v_payable.id ORDER BY p.id LIMIT 1001 LOOP
 IF v_payment.method IS DISTINCT FROM 'CASH' THEN
  v_noncash:=v_noncash+v_payment.amount_minor;CONTINUE;
 END IF;
 SELECT * INTO v_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_CASH_PAYMENT_RECORDED'
 AND j.source_id=v_payment.id::text;
 IF NOT FOUND THEN
  missing_cash_journal_count:=missing_cash_journal_count+1;CONTINUE;
 END IF;
 v_verify:=public.g17_candidate_journal_receipt_verified(p_shop,v_journal.id);
 IF v_verify IS DISTINCT FROM true OR v_journal.debit_minor<>v_payment.amount_minor
 OR v_journal.credit_minor<>v_payment.amount_minor OR
 (SELECT count(*) FROM jsonb_array_elements(v_journal.lines) l)<>2 OR
 NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-ap-debit' AND l->>'side'='DEBIT'
 AND l->>'accountKind'='LIABILITY' AND l->>'accountId'=v_original_ap_account
 AND l->>'amountMinor'=v_payment.amount_minor::text) OR
 NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-cash-clearing-credit' AND l->>'side'='CREDIT'
 AND l->>'accountKind'='ASSET' AND l->>'amountMinor'=v_payment.amount_minor::text)
 THEN v_reason:='CASH_PAYMENT_JOURNAL_INVALID';EXIT;END IF;
 SELECT * INTO v_drawer FROM public.cash_drawer_events d
 WHERE d.shop_id=p_shop AND d.supplier_payment_id=v_payment.id;
 IF NOT FOUND OR v_drawer.event_kind IS DISTINCT FROM 'CASH_PAID_OUT'
 OR v_drawer.amount_minor IS DISTINCT FROM v_payment.amount_minor
 THEN v_reason:='CASH_PAYMENT_DRAWER_MISMATCH';EXIT;END IF;
 v_cash_paid:=v_cash_paid+v_payment.amount_minor;
 linked_journal_count:=linked_journal_count+1;
 END LOOP;
 IF v_reason IS NOT NULL THEN
  status:='LINKED_JOURNAL_CONFLICT';reason:=v_reason;RETURN NEXT;RETURN;END IF;

 FOR v_return IN SELECT * FROM public.purchase_supplier_returns r
 WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id ORDER BY r.id LIMIT 101 LOOP
 SELECT * INTO v_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_RETURN_RECORDED'
 AND j.source_id=v_return.id::text;
 IF NOT FOUND THEN
  missing_return_journal_count:=missing_return_journal_count+1;CONTINUE;
 END IF;
 SELECT * INTO v_alloc FROM public.purchase_supplier_return_allocations a
 WHERE a.shop_id=p_shop AND a.return_id=v_return.id;
 SELECT * INTO v_move FROM public.stock_movements m
 WHERE m.shop_id=p_shop AND m.purchase_supplier_return_id=v_return.id;
 SELECT * INTO v_cost FROM public.cogs_stock_events e
 WHERE e.shop_id=p_shop AND e.stock_movement_id=v_move.id;
 v_expected:=GREATEST(v_return.credit_minor,v_cost.cost_minor);
 IF v_alloc.id IS NULL OR v_move.id IS NULL OR v_cost.id IS NULL
 OR public.g17_candidate_journal_receipt_verified(p_shop,v_journal.id) IS DISTINCT FROM true
 OR v_journal.debit_minor<>v_expected OR v_journal.credit_minor<>v_expected
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='inventory-return-credit' AND l->>'side'='CREDIT'
 AND l->>'accountKind'='ASSET' AND l->>'accountId'=v_original_inventory_account
 AND l->>'amountMinor'=v_cost.cost_minor::text)
 OR (v_alloc.ap_offset_minor>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-ap-debit' AND l->>'side'='DEBIT'
 AND l->>'accountKind'='LIABILITY' AND l->>'accountId'=v_original_ap_account
 AND l->>'amountMinor'=v_alloc.ap_offset_minor::text))
 OR (v_alloc.receivable_minor>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-refund-receivable-debit' AND l->>'side'='DEBIT'
 AND l->>'accountKind'='ASSET' AND l->>'amountMinor'=v_alloc.receivable_minor::text))
 OR (v_cost.cost_minor>v_return.credit_minor AND NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='return-loss-debit' AND l->>'side'='DEBIT'
 AND l->>'accountKind'='EXPENSE' AND l->>'amountMinor'=(v_cost.cost_minor-v_return.credit_minor)::text))
 OR (v_cost.cost_minor<v_return.credit_minor AND NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='return-gain-credit' AND l->>'side'='CREDIT'
 AND l->>'accountKind'='REVENUE' AND l->>'amountMinor'=(v_return.credit_minor-v_cost.cost_minor)::text))
 THEN v_reason:='SUPPLIER_RETURN_JOURNAL_INVALID';EXIT;END IF;
 v_return_ap:=v_return_ap+v_alloc.ap_offset_minor;
 v_claim_booked:=v_claim_booked+v_alloc.receivable_minor;
 linked_journal_count:=linked_journal_count+1;
 END LOOP;
 IF v_reason IS NOT NULL THEN
  status:='LINKED_JOURNAL_CONFLICT';reason:=v_reason;RETURN NEXT;RETURN;END IF;

 FOR v_refund IN SELECT r.* FROM public.purchase_supplier_refund_receipts r
 JOIN public.purchase_supplier_refund_receivables c ON
 c.shop_id=r.shop_id AND c.id=r.receivable_id
 WHERE c.shop_id=p_shop AND c.payable_id=v_payable.id
 ORDER BY r.id LIMIT 1001 LOOP
 IF v_refund.method IS DISTINCT FROM 'CASH' THEN CONTINUE;END IF;
 SELECT * INTO v_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_CASH_REFUND_RECORDED'
 AND j.source_id=v_refund.id::text;
 IF NOT FOUND THEN
  missing_refund_journal_count:=missing_refund_journal_count+1;CONTINUE;
 END IF;
 IF public.g17_candidate_journal_receipt_verified(p_shop,v_journal.id) IS DISTINCT FROM true
 OR v_journal.debit_minor<>v_refund.amount_minor
 OR v_journal.credit_minor<>v_refund.amount_minor
 OR (SELECT count(*) FROM jsonb_array_elements(v_journal.lines))<>2 OR
 NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-refund-cash-clearing-debit' AND l->>'side'='DEBIT'
 AND l->>'accountKind'='ASSET' AND l->>'amountMinor'=v_refund.amount_minor::text) OR
 NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_journal.lines) l
 WHERE l->>'lineId'='supplier-refund-claim-credit' AND l->>'side'='CREDIT'
 AND l->>'accountKind'='ASSET' AND l->>'amountMinor'=v_refund.amount_minor::text)
 THEN v_reason:='CASH_REFUND_JOURNAL_INVALID';EXIT;END IF;
 SELECT * INTO v_drawer FROM public.cash_drawer_events d
 WHERE d.shop_id=p_shop AND d.supplier_refund_receipt_id=v_refund.id;
 IF NOT FOUND OR v_drawer.event_kind IS DISTINCT FROM 'CASH_TOPUP'
 OR v_drawer.amount_minor IS DISTINCT FROM v_refund.amount_minor
 THEN v_reason:='CASH_REFUND_DRAWER_MISMATCH';EXIT;END IF;
 v_refund_booked:=v_refund_booked+v_refund.amount_minor;
 linked_journal_count:=linked_journal_count+1;
 END LOOP;
 IF v_reason IS NOT NULL THEN
  status:='LINKED_JOURNAL_CONFLICT';reason:=v_reason;RETURN NEXT;RETURN;END IF;
 v_left:=v_payable.original_amount_minor-v_cash_paid-v_return_ap;
 v_gap:=v_left-v_adjust.recorded_due_minor::numeric;
 IF v_left<0 OR v_claim_booked-v_refund_booked<0
 OR v_gap<0 OR v_gap<>v_noncash+(
 SELECT COALESCE(sum(p.amount_minor),0) FROM public.purchase_supplier_payments p
 WHERE p.shop_id=p_shop AND p.payable_id=v_payable.id AND p.method='CASH'
 AND NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_CASH_PAYMENT_RECORDED'
 AND j.source_id=p.id::text))+
 (SELECT COALESCE(sum(a.ap_offset_minor),0)
 FROM public.purchase_supplier_returns r
 JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id
 WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id
 AND NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_RETURN_RECORDED'
 AND j.source_id=r.id::text))
 THEN status:='LINKED_JOURNAL_CONFLICT';
 reason:='AP_GL_BALANCE_SOURCE_CONFLICT';RETURN NEXT;RETURN;END IF;
 posted_ap_remaining_minor:=v_left::bigint::text;
 operational_gl_gap_minor:=v_gap::bigint::text;
 recorded_noncash_minor:=v_noncash::bigint::text;
 refund_claim_remaining_minor:=(v_claim_booked-v_refund_booked)::bigint::text;
 linked_journals_valid:=missing_cash_journal_count=0
 AND missing_return_journal_count=0 AND missing_refund_journal_count=0;
 status:=CASE
 WHEN NOT linked_journals_valid THEN 'COMPENSATING_JOURNALS_INCOMPLETE'
 WHEN v_noncash>0 THEN 'RECORDED_NONCASH_NOT_BANK_VERIFIED'
 WHEN v_claim_booked-v_refund_booked>0 THEN 'REFUND_CLAIM_STILL_OUTSTANDING'
 ELSE 'LINKED_RECORDED_CASH_JOURNALS_RECONCILED' END;
 reason:=status;
 RETURN NEXT;
END $reconcile$;
REVOKE ALL ON FUNCTION public.g17_supplier_ap_gl_reconcile(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_supplier_ap_gl_reconcile(uuid,uuid) TO ozzyl_app;
-- No payments, external bank, ledger, sources or assignments are mutated.
