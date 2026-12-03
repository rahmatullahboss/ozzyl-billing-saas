-- QA ONLY: read-only exact historical closed reservation provenance.
-- No new mutation, generic app grants, or historical row updates.
GRANT SELECT(shop_id,id,invoice_id,actor_user_id,handover_branch_id)
 ON public.invoice_handovers TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,invoice_id,invoice_line_id,handover_id,quantity)
 ON public.invoice_handover_lines TO ozzyl_g16_executor;
GRANT SELECT(shop_id,invoice_id) ON public.invoice_order_partial_returns,public.invoice_order_returns,public.invoice_payments TO ozzyl_g16_executor;
