-- QA ONLY. Read-only historical original GRN / supplier-return physical provenance.
-- No new authority, no financial posting, no generic app permission expansion.
GRANT SELECT(shop_id,id,order_id,received_by) ON public.purchase_receipts TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,receipt_id,order_id,purchase_order_line_id,product_id,received_base_units,stock_before,stock_after)
 ON public.purchase_receipt_lines TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,purchase_order_id,product_id,sale_unit_code) ON public.purchase_order_lines TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,confirmed_at) ON public.purchase_orders TO ozzyl_g16_executor;
GRANT SELECT(shop_id,id,receipt_id,purchase_receipt_line_id,product_id,returned_base_units,stock_before,stock_after,recorded_by)
 ON public.purchase_supplier_returns TO ozzyl_g16_executor;
