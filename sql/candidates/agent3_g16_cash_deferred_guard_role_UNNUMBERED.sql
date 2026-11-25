-- QA-ONLY exact original tracked WARRANTY refund allocation guard execution role.
-- No privileges on original CASH tables granted to ordinary ozzyl_app.
BEGIN;
GRANT SELECT ON public.cash_refund_payouts,public.cash_drawer_events,
  public.g16_refund_payment_allocations,public.invoice_payments,
  public.refund_records,public.invoice_order_partial_returns,
  public.warranty_claims,public.warranty_claim_events,
  public.g10_exchange_allocations,public.g10_exchange_cash_refund_links,
  public.g16_shop_authority,public.invoices
 TO ozzyl_g16_bill_poster;
ALTER FUNCTION public.g16_tracked_refund_allocation_complete_guard() OWNER TO ozzyl_g16_bill_poster;
ALTER FUNCTION public.g16_tracked_refund_allocation_complete_guard() SECURITY DEFINER;
REVOKE ALL ON FUNCTION public.g16_tracked_refund_allocation_complete_guard() FROM PUBLIC,ozzyl_app;
COMMIT;
