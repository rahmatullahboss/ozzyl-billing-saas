/** GL05X. Source-owned accounting classification of recorded refund methods.
 * No independently verified cash handover, provider/bank statement, clearing
 * or actual bank/mobile refund is inferred from recorded method/reference.
 * The correlated invoice header i carries the authoritative tenant scope.
 */
export const returnRecordedRefundChannelsSql=`(
 SELECT jsonb_build_object(
  'cashCount',count(*) FILTER(WHERE f.method='CASH')::text,
  'cashMinor',coalesce(sum(f.amount_minor) FILTER(WHERE f.method='CASH'),0)::text,
  'manualBankCount',count(*) FILTER(WHERE f.method='MANUAL_BANK')::text,
  'manualBankMinor',coalesce(sum(f.amount_minor) FILTER(WHERE f.method='MANUAL_BANK'),0)::text,
  'manualMobileCount',count(*) FILTER(WHERE f.method='MANUAL_MOBILE')::text,
  'manualMobileMinor',coalesce(sum(f.amount_minor) FILTER(WHERE f.method='MANUAL_MOBILE'),0)::text,
  'exchangeCreditCount',count(*) FILTER(WHERE f.method='EXCHANGE_CREDIT')::text,
  'exchangeCreditMinor',coalesce(sum(f.amount_minor) FILTER(WHERE f.method='EXCHANGE_CREDIT'),0)::text
 ) FROM public.refund_records f
 WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
) AS "recordedRefundChannels"`;
