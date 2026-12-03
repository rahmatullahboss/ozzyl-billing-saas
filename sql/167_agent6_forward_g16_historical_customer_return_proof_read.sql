-- QA ONLY: original physical return and recorded refund evidence, read-only tenant-scoped.
GRANT SELECT(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,scope) ON public.invoice_order_returns TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor) ON public.invoice_order_partial_returns TO ozzyl_g16_executor;
GRANT SELECT(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces,physical_restocked_pieces) ON public.invoice_order_return_lines TO ozzyl_g16_executor;
GRANT SELECT(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable) ON public.invoice_order_partial_return_lines TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,invoice_id,partial_return_id,actor_user_id,original_cashier_user_id,amount_minor,method,refund_branch_id) ON public.refund_records TO ozzyl_g16_executor;
GRANT SELECT(shop_id,invoice_id,amount_minor) ON public.invoice_payments TO ozzyl_g16_executor;
