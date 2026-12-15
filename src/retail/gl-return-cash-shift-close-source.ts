/** GL05W. Source-owned, read-only CASH_REFUND payout shift close snapshot.
 * An internally matched closed shift is not a counted handover, external
 * settlement, bank receipt, posted GL entry or completed cash audit.
 * Correlate only to the already tenant/invoice-scoped invoices i.
 */
export const returnCashShiftCloseSourceSql=`(
 SELECT jsonb_build_object(
  'payoutShiftCount',COUNT(*)::text,
  'closedMatchedShiftCount',COUNT(*) FILTER(WHERE x.state='CLOSED_MATCHED')::text,
  'openShiftCount',COUNT(*) FILTER(WHERE x.state='OPEN')::text,
  'invalidShiftCount',COUNT(*) FILTER(WHERE x.state='INVALID')::text
 ) FROM (
  SELECT CASE
   WHEN sh.id IS NULL THEN 'INVALID'
   WHEN sh.status='OPEN' AND sh.closed_at IS NULL THEN 'OPEN'
   WHEN sh.status='CLOSED' AND sh.closed_at IS NOT NULL
     AND sh.counted_cash_minor IS NOT NULL
     AND sh.expected_cash_minor IS NOT NULL AND sh.variance_minor IS NOT NULL
     AND sh.collected_cash_minor=ev.collected
     AND sh.cash_refunds_minor=ev.refunded
     AND sh.cash_paid_out_minor=ev.paid_out
     AND sh.cash_topups_minor=ev.topup
     AND sh.expected_cash_minor=sh.opening_float_minor+ev.collected
       -ev.refunded-ev.paid_out+ev.topup
     AND sh.variance_minor=sh.counted_cash_minor-sh.expected_cash_minor
     AND sh.variance_minor=0
    THEN 'CLOSED_MATCHED'
   ELSE 'INVALID'
   END AS state
  FROM (
   SELECT DISTINCT p.shift_id
   FROM public.cash_refund_payouts p
   JOIN public.refund_records f ON f.shop_id=p.shop_id AND f.id=p.refund_record_id
   WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
  ) payout_shift
  LEFT JOIN public.cash_shifts sh ON sh.shop_id=i.shop_id
    AND sh.id=payout_shift.shift_id
  LEFT JOIN LATERAL (
   SELECT
    (COALESCE(SUM(e.amount_minor) FILTER(
      WHERE e.event_kind IN('CASH_SALE','CASH_COLLECTION')),0)
      -COALESCE(SUM(e.amount_minor) FILTER(
      WHERE e.event_kind='CASH_RECORD_CORRECTION'),0)) AS collected,
    COALESCE(SUM(e.amount_minor) FILTER(
      WHERE e.event_kind='CASH_REFUND'),0) AS refunded,
    COALESCE(SUM(e.amount_minor) FILTER(
      WHERE e.event_kind='CASH_PAID_OUT'),0) AS paid_out,
    COALESCE(SUM(e.amount_minor) FILTER(
      WHERE e.event_kind='CASH_TOPUP'),0) AS topup
   FROM public.cash_drawer_events e WHERE e.shop_id=sh.shop_id
     AND e.shift_id=sh.id
  ) ev ON TRUE
 ) x
) AS "cashShiftCloseSource"`;
