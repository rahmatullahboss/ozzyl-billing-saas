-- Forward candidate after original owner auto-expiry, worker-scope hardening,
-- exact pharmacy reservation and customer return. No new worker grant or writer.
-- Existing deadline, consent, authenticated actor and worker assignment boundaries
-- remain unchanged. Only exact proven ordinary pharmacy reservation is admitted.
GRANT SELECT ON public.pharmacy_g16_reservation_evidence,public.pharmacy_g16_batch_claims TO ozzyl_g16_bill_poster;
DO $patch$
DECLARE f text;
 needle text:='AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)';
 replacement text:=$r$AND (
    NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
    OR (
      l.reserved_pieces=COALESCE((SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c
        WHERE c.shop_id=l.shop_id AND c.product_id=l.product_id AND c.invoice_line_id=l.id
        AND c.location_id=l.source_location_id),0)
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=l.shop_id AND c.invoice_line_id=l.id
        AND (c.reserved_base<=0 OR c.product_id<>l.product_id OR c.location_id<>l.source_location_id))
      AND EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence c JOIN public.location_stock_events e
        ON e.shop_id=c.shop_id AND e.id=c.location_event_id AND e.product_id=c.product_id AND e.location_id=c.location_id
        WHERE c.shop_id=l.shop_id AND c.invoice_line_id=l.id AND c.delta_reserved_base>0
          AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_physical_base=0)
    )
  )$r$;
BEGIN
 SELECT pg_get_functiondef('public.g16_expiry_ordinary_line(uuid,uuid)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXPIRY_OWNER_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
-- No direct expiry-table access, no direct worker execution of batch attribution.
-- The existing canonical RELEASE event releases the original claims, including
-- held/expired/recalled lots, but never changes physical stock or medicine safety.
