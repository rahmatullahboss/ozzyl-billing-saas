-- Proposed QA-only forward candidate after A00 #105.
-- Existing immutable pharmacy batch events; no new table, money or stock writer.
-- Accelerates the owner's bounded original-lot recall trace and affected-invoice
-- lookup without indexing or exposing private customer names/phone numbers.
CREATE INDEX pharmacy_batch_events_original_lot_trace
 ON public.pharmacy_batch_events(shop_id,batch_id,recorded_at,id)
 INCLUDE (kind,pieces,stock_movement_id,original_sale_event_id);
