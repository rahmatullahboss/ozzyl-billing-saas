-- QA ONLY. An owner-authorized immutable deadline on the original invoice.
-- No scheduler identity, extra reservation ledger, guessed delivery-date expiry,
-- or bypass of the original authenticated cancellation/release transaction.
ALTER TABLE public.invoices ADD COLUMN reservation_expires_on date;
ALTER TABLE public.invoices ADD CONSTRAINT g16_reservation_expiry_order
 CHECK(reservation_expires_on IS NULL OR (tracked_order AND handover_method IN('PICKUP_LATER','SHIP_LATER') AND issue_branch_id IS NOT NULL));
CREATE INDEX g16_expiring_order_idx ON public.invoices(shop_id,reservation_expires_on,id)
 WHERE reservation_expires_on IS NOT NULL AND status='POSTED';
GRANT UPDATE(reservation_expires_on) ON public.invoices TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_guard_original_expiry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $f$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reservation_expires_on IS NOT NULL THEN
   RAISE EXCEPTION 'G16_EXPIRY_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501';
  END IF;
 ELSIF NEW.reservation_expires_on IS DISTINCT FROM OLD.reservation_expires_on THEN
  IF OLD.reservation_expires_on IS NOT NULL OR current_user<>'ozzyl_g16_bill_poster' THEN
   RAISE EXCEPTION 'G16_EXPIRY_IMMUTABLE' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER g16_original_expiry_guard BEFORE INSERT OR UPDATE OF reservation_expires_on ON public.invoices
 FOR EACH ROW EXECUTE FUNCTION public.g16_guard_original_expiry();
REVOKE ALL ON FUNCTION public.g16_guard_original_expiry() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE FUNCTION public.g16_set_original_reservation_expiry(p_shop uuid,p_invoice uuid,p_actor uuid,p_session text,p_day date)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16
 THEN RAISE EXCEPTION 'G16_EXPIRY_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_EXPIRY_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT id,tracked_order,status,delivery_stage,handover_method,cashier_user_id,issue_branch_id,paid_minor,reservation_expires_on,xmin::text AS xid
 INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage<>'PENDING'
 OR i.handover_method NOT IN('PICKUP_LATER','SHIP_LATER') OR i.cashier_user_id<>p_actor
 OR i.xid<>pg_current_xact_id()::text OR i.issue_branch_id IS NULL OR i.paid_minor<>0 OR i.reservation_expires_on IS NOT NULL
 OR p_day IS NULL OR p_day<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND requires_delivery)
 OR EXISTS(SELECT 1 FROM public.invoice_lines l LEFT JOIN public.line_location_reservations r
  ON r.shop_id=l.shop_id AND r.invoice_line_id=l.id AND r.invoice_id=l.invoice_id AND r.product_id=l.product_id AND r.source_location_id=l.source_location_id
  WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice AND
   (NOT l.requires_delivery OR l.delivered_quantity<>0 OR l.reserved_pieces<=0 OR r.reserved_base IS DISTINCT FROM l.reserved_pieces
    OR r.xmin::text IS DISTINCT FROM pg_current_xact_id()::text
    OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
     WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id AND e.location_id=l.source_location_id
       AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_physical_base=0
       AND e.delta_reserved_base=l.reserved_pieces AND e.actor_user_id=p_actor
       AND e.xmin::text=pg_current_xact_id()::text)))
 THEN RAISE EXCEPTION 'G16_EXPIRY_ORIGINAL_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
 UPDATE public.invoices SET reservation_expires_on=p_day WHERE shop_id=p_shop AND id=p_invoice AND reservation_expires_on IS NULL;
 RETURN FOUND;
END $f$;
REVOKE ALL ON FUNCTION public.g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date) TO ozzyl_app;
