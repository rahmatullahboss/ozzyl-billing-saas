-- AGENT 2 QA-ONLY physical portion of ACTIVE warranty exchange.
-- NOT ADMITTED: requires separately reviewed agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql.
-- Reuses EXACT ORIGINAL g16_apply_original_partial_return / serial event / stock writers.
-- No independent return/money/serial ledger; no stock privilege widening to ozzyl_app.
-- A real ACTIVE exchange COMMIT is deliberately denied until its real G10
-- allocation, replacement invoice/delivery and protected warranty resolution
-- are posted IN THE SAME original transaction by a jointly reviewed bridge.
ALTER TABLE public.invoice_order_partial_returns
 ADD COLUMN warranty_exchange_claim_id uuid,
 ADD CONSTRAINT agent2_warranty_return_claim_fk FOREIGN KEY(shop_id,warranty_exchange_claim_id)
   REFERENCES public.warranty_claims(shop_id,id);
CREATE UNIQUE INDEX agent2_warranty_one_original_return_per_claim
 ON public.invoice_order_partial_returns(shop_id,warranty_exchange_claim_id)
 WHERE warranty_exchange_claim_id IS NOT NULL;
-- New protected column is insertable only by the existing NOLOGIN original
-- bill poster; normal ozzyl_app INSERT remains rejected by the trigger.
GRANT INSERT(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,
 warranty_exchange_claim_id) ON public.invoice_order_partial_returns
 TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.agent2_warranty_return_header_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.warranty_exchange_claim_id IS NOT NULL AND
   (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
     OR NEW.refund_minor<>0
     OR NOT EXISTS(SELECT 1 FROM public.warranty_claims c
       JOIN public.invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
       WHERE c.shop_id=NEW.shop_id AND c.id=NEW.warranty_exchange_claim_id
         AND c.status='REPLACEMENT_APPROVED' AND l.invoice_id=NEW.invoice_id
         AND c.serial_unit_id IS NOT NULL))
 THEN RAISE EXCEPTION 'G16_WARRANTY_RETURN_HEADER_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.agent2_warranty_return_header_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER agent2_warranty_return_header_before
 BEFORE INSERT ON public.invoice_order_partial_returns
 FOR EACH ROW EXECUTE FUNCTION public.agent2_warranty_return_header_guard();

-- EXACT exception: cannot convert a general warranty repair or an ordinary
-- return into an APPROVED replacement return. The physical receipt/line/header
-- must be freshly emitted by the original restricted writer IN THIS TX.
CREATE OR REPLACE FUNCTION public.g16_serial_open_claim_return_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
DECLARE v_open boolean;
BEGIN
 IF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK')
 AND EXISTS(SELECT 1 FROM public.g16_shop_authority a
  WHERE a.shop_id=OLD.shop_id AND a.mode='ACTIVE') THEN
  SELECT EXISTS(SELECT 1 FROM public.warranty_claims c
   WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
   AND c.serial_invoice_line_id=OLD.invoice_line_id
   AND c.status IN('OPEN','IN_REPAIR','REPLACEMENT_APPROVED')) INTO v_open;
  IF v_open AND NOT(
     NEW.state='RETURN_NONSTOCK' AND session_user='ozzyl_app'
     AND current_user='ozzyl_g16_bill_poster'
     AND NOT EXISTS(SELECT 1 FROM public.warranty_claims c
       WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
       AND c.serial_invoice_line_id=OLD.invoice_line_id AND c.status IN('OPEN','IN_REPAIR'))
     AND EXISTS(SELECT 1 FROM public.warranty_claims c
       JOIN public.invoice_order_partial_returns r
         ON r.shop_id=c.shop_id AND r.warranty_exchange_claim_id=c.id
       JOIN public.invoice_order_partial_return_lines l
         ON l.shop_id=r.shop_id AND l.partial_return_id=r.id
         AND l.invoice_id=r.invoice_id AND l.invoice_line_id=c.serial_invoice_line_id
       JOIN public.electronics_serial_partial_return_units u
         ON u.shop_id=l.shop_id AND u.partial_return_id=r.id
         AND u.invoice_line_id=l.invoice_line_id AND u.unit_id=OLD.id
       WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
         AND c.serial_invoice_line_id=OLD.invoice_line_id
         AND c.status='REPLACEMENT_APPROVED'
         AND r.refund_minor=0 AND r.actor_user_id=u.actor_user_id
         AND l.quantity=1 AND l.received_quantity=1 AND l.unhanded_quantity=0
         AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0
         AND u.action='RECEIVED' AND u.container_id IS NULL
         AND r.xmin::text=pg_current_xact_id()::text
         AND l.xmin::text=pg_current_xact_id()::text
         AND u.xmin::text=pg_current_xact_id()::text))
  THEN RAISE EXCEPTION 'G16_SERIAL_OPEN_WARRANTY_CLAIM' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_serial_open_claim_return_guard() FROM PUBLIC,ozzyl_app;

-- Only one original protected physical return, with the original actual
-- serial/stock effects. Existing original protected writer performs ALL stock
-- and line money arithmetic; wrapper never constructs those writes directly.
CREATE FUNCTION public.g16_apply_approved_warranty_nonstock_return(
 p_shop uuid,p_claim uuid,p_old_unit uuid,p_new_unit uuid,
 p_original_location uuid,p_new_location uuid,p_actor uuid,p_session text,
 p_epoch bigint,p_credit_minor bigint,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g$
DECLARE v_proof jsonb;v_line uuid;v_invoice uuid;v_serial text;v_id uuid;v_result jsonb;
BEGIN
 IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR p_credit_minor NOT BETWEEN 1 AND 9007199254740991
    OR length(btrim(COALESCE(p_reason,''))) NOT BETWEEN 12 AND 300
 THEN RAISE EXCEPTION 'G16_WARRANTY_NONSTOCK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 SELECT public.g16_warranty_exchange_lock_sources(p_shop,p_claim,p_old_unit,p_new_unit,
   p_original_location,p_new_location,p_actor,p_session,p_epoch) INTO v_proof;
 SELECT l.id,l.invoice_id,u.serial_key INTO v_line,v_invoice,v_serial
 FROM public.warranty_claims c JOIN public.invoice_lines l
   ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
 JOIN public.electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
 WHERE c.shop_id=p_shop AND c.id=p_claim AND c.serial_unit_id=p_old_unit
   AND u.state='DELIVERED' AND l.source_location_id=p_original_location;
 IF NOT FOUND OR v_invoice::text<>v_proof->>'originalInvoiceId'
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_RECEIPT_CHANGED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_order_partial_returns AS r
   (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,warranty_exchange_claim_id)
 VALUES(p_shop,v_invoice,p_actor,p_credit_minor,0,p_reason,p_claim)
 RETURNING r.id INTO v_id;
 SELECT public.g16_apply_original_partial_return(
   p_shop,v_invoice,v_id,p_actor,p_session,p_epoch,NULL,
   jsonb_build_array(jsonb_build_object(
     'invoiceLineId',v_line,'quantity','1','unhandedQuantity','0',
     'receivedQuantity','1','returnLocationId',p_original_location,
     'inspected',true,'restockable',false,'creditMinor',p_credit_minor::text,
     'serialNumbers',jsonb_build_array(v_serial),'releaseSerialNumbers','[]'::jsonb)))
 INTO v_result;
 IF v_result IS NULL OR jsonb_array_length(v_result->'effects')<>1
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u
      WHERE u.shop_id=p_shop AND u.id=p_old_unit AND u.state='RETURN_NONSTOCK'
      AND u.invoice_line_id=v_line)
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_RETURN_UNPROVEN' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('returnId',v_id,'originalInvoiceId',v_invoice,
   'claimId',p_claim,'originalUnitId',p_old_unit,
   'sourceLockProof',v_proof,'originalReturnEffects',v_result,
   'postingAllowed',false,'commitUncertified',true);
END $g$;
ALTER FUNCTION public.g16_apply_approved_warranty_nonstock_return(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text)
 OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_approved_warranty_nonstock_return(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_apply_approved_warranty_nonstock_return(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text) TO ozzyl_app;

-- The original NOLOGIN poster needs only tenant-scoped READ of the exact
-- G10 allocation for the deferred receipt fence. No INSERT or UPDATE on G10.
-- The G10 executor's separate real login requirement remains unchanged.
GRANT SELECT ON public.g10_exchange_allocations TO ozzyl_g16_bill_poster;
CREATE POLICY agent2_warranty_original_poster_allocation_read
 ON public.g10_exchange_allocations FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- COMMIT fence is the essential safety property. Physical-only functions may
-- run inside a transaction but can NEVER commit unless BOTH real G10 money
-- and original replacement/claim evidence exist in THAT SAME transaction.
-- Current G16/G10 cross-principal incompatibility intentionally holds this
-- fence red until Agent 3/A00 certify the joint restricted writer.
CREATE FUNCTION public.agent2_warranty_return_commit_fence()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.warranty_claims c
   JOIN public.warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id
   WHERE c.shop_id=NEW.shop_id AND c.id=NEW.warranty_exchange_claim_id
     AND c.status='RESOLVED' AND e.status='RESOLVED'
     AND e.actor_user_id=NEW.actor_user_id
     AND e.xmin::text=pg_current_xact_id()::text)
 OR to_regclass('public.g10_exchange_allocations') IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
    JOIN public.refund_records f ON f.shop_id=a.shop_id AND f.id=a.original_refund_id
    JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id
    WHERE a.shop_id=NEW.shop_id AND a.original_invoice_id=NEW.invoice_id
      AND a.original_return_id=NEW.id AND a.actor_user_id=NEW.actor_user_id
      AND a.xmin::text=pg_current_xact_id()::text
      AND f.method='EXCHANGE_CREDIT' AND p.method='EXCHANGE_CREDIT'
      AND f.amount_minor=p.amount_minor AND p.amount_minor=a.allocated_minor
      AND f.xmin::text=pg_current_xact_id()::text
      AND p.xmin::text=pg_current_xact_id()::text)
 OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
    JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id
      AND ev.order_partial_return_id=q.partial_return_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id
    JOIN public.warranty_claims c ON c.shop_id=q.shop_id AND c.serial_unit_id=q.unit_id
    WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.id
      AND c.id=NEW.warranty_exchange_claim_id
      AND q.action='RECEIVED' AND ev.event_type='RETURNED'
      AND u.state='RETURN_NONSTOCK' AND q.xmin::text=pg_current_xact_id()::text
      AND ev.xmin::text=pg_current_xact_id()::text)
 -- In addition to a paired internal payment, a different exact replacement
 -- serial must actually be delivered and warranted on the replacement invoice
 -- IN THIS TX. Payment-only or pre-existing delivery can never close custody.
 OR NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.invoice_id=a.replacement_invoice_id
    JOIN public.electronics_serial_units nu ON nu.shop_id=l.shop_id
      AND nu.invoice_line_id=l.id AND nu.state='DELIVERED'
    JOIN public.electronics_serial_events de ON de.shop_id=nu.shop_id
      AND de.unit_id=nu.id AND de.invoice_line_id=l.id
      AND de.event_type='DELIVERED'
    JOIN public.electronics_serial_warranties w ON w.shop_id=nu.shop_id
      AND w.unit_id=nu.id AND w.invoice_line_id=l.id AND w.started_at IS NOT NULL
    JOIN public.warranty_claims orig_claim ON orig_claim.shop_id=nu.shop_id
      AND orig_claim.id=NEW.warranty_exchange_claim_id
    WHERE a.shop_id=NEW.shop_id AND a.original_return_id=NEW.id
      AND nu.id<>orig_claim.serial_unit_id
      AND de.handover_line_id IS NOT DISTINCT FROM nu.handover_line_id
      AND de.xmin::text=pg_current_xact_id()::text
      AND w.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_WARRANTY_EXCHANGE_FULL_COMMIT_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $g$;
REVOKE ALL ON FUNCTION public.agent2_warranty_return_commit_fence() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER agent2_warranty_exchange_atomic_commit
 AFTER INSERT ON public.invoice_order_partial_returns
 DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.warranty_exchange_claim_id IS NOT NULL)
 EXECUTE FUNCTION public.agent2_warranty_return_commit_fence();
