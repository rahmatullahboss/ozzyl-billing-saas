/** GL05V: Owner-only read-only internal drawer payout custody witness.
 * Recorded CASH refund is NOT a physical payout. Cash drawer evidence is NOT
 * external cash handover, independent till count, or bank/provider settlement.
 * Correlated only to existing shop/invoice-scoped 'invoices i' header.
 */
export const returnCashPayoutEvidenceSql=`
 (SELECT COUNT(*)::text FROM public.refund_records f
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
    AND f.method='CASH') AS "cashRefundRecords",
 (SELECT COALESCE(SUM(f.amount_minor),0)::text FROM public.refund_records f
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
    AND f.method='CASH') AS "cashRefundRecordedMinor",
 (SELECT COUNT(*)::text FROM public.cash_refund_payouts p
   JOIN public.refund_records f ON f.shop_id=p.shop_id AND f.id=p.refund_record_id
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id) AS "internalPayoutRecords",
 (SELECT COALESCE(SUM(p.amount_minor),0)::text FROM public.cash_refund_payouts p
   JOIN public.refund_records f ON f.shop_id=p.shop_id AND f.id=p.refund_record_id
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id) AS "internalPayoutMinor",
 (SELECT COUNT(*)::text FROM public.refund_records f
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id AND f.method='CASH'
   AND NOT EXISTS(SELECT 1 FROM public.cash_refund_payouts p
    WHERE p.shop_id=f.shop_id AND p.refund_record_id=f.id))
   AS "cashRecordedOnlyRecords",
 (SELECT COUNT(*)::text FROM public.cash_refund_payouts p
   JOIN public.refund_records f ON f.shop_id=p.shop_id AND f.id=p.refund_record_id
   LEFT JOIN public.cash_drawer_events e ON e.shop_id=p.shop_id AND e.id=p.id
   LEFT JOIN public.cash_shifts sh ON sh.shop_id=p.shop_id AND sh.id=p.shift_id
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id AND
   (f.method IS DISTINCT FROM 'CASH'
    OR f.recorded_only IS DISTINCT FROM true
    OR f.amount_minor IS DISTINCT FROM p.amount_minor
    OR p.method IS DISTINCT FROM 'CASH'
    OR e.id IS NULL OR e.event_kind IS DISTINCT FROM 'CASH_REFUND'
    OR e.amount_minor IS DISTINCT FROM p.amount_minor
    OR e.shift_id IS DISTINCT FROM p.shift_id
    OR e.cashier_user_id IS DISTINCT FROM p.cashier_user_id
    OR e.actor_user_id IS DISTINCT FROM p.owner_user_id
    OR e.recorded_at IS DISTINCT FROM p.physically_disbursed_at
    OR e.invoice_payment_id IS NOT NULL
    OR e.reason IS DISTINCT FROM p.reason
    OR e.reference IS DISTINCT FROM p.reference
    OR sh.id IS NULL
    OR sh.cashier_user_id IS DISTINCT FROM p.cashier_user_id))
  AS "invalidInternalPayoutRecords"`;
