-- REST-09I: audited prepared-food sale/wastage classification, no stock
-- restoration. COGS is retained at PREPARED; a VOID or a customer refund
-- never turns already cooked raw ingredients into physical on-hand stock.
-- Independent ingredient posting authority stays DEFAULT OFF.
CREATE TABLE public.restaurant_preparation_waste_commands(
 shop_id uuid NOT NULL,
 ticket_id uuid NOT NULL,
 request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 expected_version bigint NOT NULL CHECK(expected_version>=1),
 reason text NOT NULL CHECK(reason=btrim(reason) AND length(reason) BETWEEN 5 AND 300),
 reason_sha256 text NOT NULL CHECK(reason_sha256 ~ '^[a-f0-9]{64}$'),
 actor_user_id uuid NOT NULL REFERENCES public.users(id),
 waste_cost_minor bigint NOT NULL CHECK(waste_cost_minor BETWEEN 0 AND 9007199254740991),
 prepared_batches integer NOT NULL CHECK(prepared_batches BETWEEN 0 AND 200),
 recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(shop_id,ticket_id,request_key),
 FOREIGN KEY(shop_id,ticket_id) REFERENCES public.restaurant_tickets(shop_id,id)
   ON UPDATE RESTRICT ON DELETE RESTRICT
);
ALTER TABLE public.restaurant_preparation_waste_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_waste_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_waste_commands_shop ON public.restaurant_preparation_waste_commands FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_preparation_waste_commands FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_preparation_waste_commands TO ozzyl_app;
GRANT SELECT,INSERT ON public.restaurant_preparation_waste_commands TO ozzyl_g16_bill_poster;
CREATE TRIGGER restaurant_waste_commands_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_waste_commands FOR EACH ROW
 EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

GRANT SELECT,INSERT ON public.restaurant_preparation_dispositions TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.restaurant_ticket_bill_links TO ozzyl_g16_bill_poster;
-- Classifiers need to see previously posted GL receipts even when the
-- original Kitchen bill is completed by a Cashier, or Owner records waste
-- without a GL GUC. The no-login definer is still session/shop-checked.
CREATE POLICY restaurant_preparation_classification_link_read
 ON public.restaurant_preparation_journal_links FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);

GRANT UPDATE(status,version,closed_by,closed_at,updated_at)
 ON public.restaurant_tickets TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.audit_events TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.restaurant_classify_prepared_food_sold(
 p_shop uuid,p_ticket uuid,p_invoice uuid,p_actor uuid,p_session_hash text,p_role text
) RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $food_sold$
DECLARE v_ticket record;v_invoice record;v_batches integer;v_linked integer;v_existing integer;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR p_shop IS DISTINCT FROM
    nullif(current_setting('app.shop_id',true),'')::uuid
    OR p_role NOT IN('OWNER','CASHIER') OR p_session_hash !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false);
 IF NOT public.restaurant_scaffold_write_allowed_locked(p_actor,p_session_hash,p_shop,false)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_SHOP_DISABLED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_ingredient_posting_authority a
  WHERE a.shop_id=p_shop AND a.enabled)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_POSTING_DISABLED' USING ERRCODE='42501'; END IF;
 SELECT id,status INTO v_ticket FROM public.restaurant_tickets
  WHERE shop_id=p_shop AND id=p_ticket FOR UPDATE;
 IF NOT FOUND OR v_ticket.status<>'BILLED'
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_TICKET_NOT_BILLED' USING ERRCODE='23514'; END IF;
 SELECT id,status,cashier_user_id,xmin::text AS invoice_xid INTO v_invoice
  FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'POSTED'
    OR v_invoice.cashier_user_id<>p_actor
    OR v_invoice.invoice_xid<>pg_current_xact_id()::text
    OR NOT EXISTS(SELECT 1 FROM public.restaurant_ticket_bill_links l
       WHERE l.shop_id=p_shop AND l.ticket_id=p_ticket AND l.invoice_id=p_invoice
        AND l.linked_by=p_actor AND l.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_CANONICAL_INVOICE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(*)::integer INTO v_batches FROM public.restaurant_preparation_batches
  WHERE shop_id=p_shop AND ticket_id=p_ticket;
 SELECT count(*)::integer INTO v_linked
  FROM public.restaurant_preparation_batches b
  JOIN public.restaurant_preparation_journal_links l ON l.shop_id=b.shop_id AND l.batch_id=b.id
  WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket;
 IF v_batches NOT BETWEEN 1 AND 200 OR v_batches<>v_linked
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_PREPARATION_OR_GL_INCOMPLETE' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_existing FROM public.restaurant_preparation_dispositions d
  JOIN public.restaurant_preparation_batches b ON b.shop_id=d.shop_id AND b.id=d.batch_id
  WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket
    AND (d.disposition<>'FOOD_SOLD' OR d.related_invoice_id IS DISTINCT FROM p_invoice);
 IF v_existing>0 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_ALREADY_CLASSIFIED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.restaurant_preparation_dispositions
   (shop_id,batch_id,disposition,related_invoice_id,reason,recorded_by)
 SELECT b.shop_id,b.id,'FOOD_SOLD',p_invoice,
   'Restaurant canonical invoice issued from fully prepared KOT',p_actor
 FROM public.restaurant_preparation_batches b
 WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket
 ON CONFLICT (shop_id,batch_id) DO NOTHING;
 IF (SELECT count(*) FROM public.restaurant_preparation_dispositions d
     JOIN public.restaurant_preparation_batches b ON b.shop_id=d.shop_id AND b.id=d.batch_id
     WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket
      AND d.disposition='FOOD_SOLD' AND d.related_invoice_id=p_invoice)<>v_batches
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_SOLD_CLASSIFICATION_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'RESTAURANT_PREPARED_FOOD_SOLD',p_invoice,
  jsonb_build_object('ticketId',p_ticket,'preparedBatches',v_batches));
 RETURN v_batches;
END $food_sold$;
REVOKE ALL ON FUNCTION public.restaurant_classify_prepared_food_sold(uuid,uuid,uuid,uuid,text,text)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_classify_prepared_food_sold(uuid,uuid,uuid,uuid,text,text)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_classify_prepared_food_sold(uuid,uuid,uuid,uuid,text,text)
 TO ozzyl_app;

CREATE FUNCTION public.restaurant_cancel_prepared_food_as_waste(
 p_shop uuid,p_ticket uuid,p_actor uuid,p_session_hash text,
 p_expected_version bigint,p_request_key text,p_reason text
) RETURNS TABLE(ticket_id uuid,exact_replay boolean,wasted_batches integer,wasted_cost_minor bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $food_waste$
DECLARE v_ticket record;v_prior record;v_batches integer;v_linked integer;
 v_cost numeric;v_sha text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR p_shop IS DISTINCT FROM
   nullif(current_setting('app.shop_id',true),'')::uuid
   OR p_session_hash !~ '^[a-f0-9]{64}$'
   OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   OR p_reason IS NULL OR p_reason<>btrim(p_reason)
   OR length(p_reason) NOT BETWEEN 5 AND 300
   OR p_expected_version IS NULL OR p_expected_version<1
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_INPUT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,'OWNER',true);
 IF NOT public.restaurant_scaffold_write_allowed_locked(p_actor,p_session_hash,p_shop,true)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_SHOP_DISABLED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_ingredient_posting_authority a
  WHERE a.shop_id=p_shop AND a.enabled)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_POSTING_DISABLED' USING ERRCODE='42501'; END IF;
 SELECT id,status,version INTO v_ticket FROM public.restaurant_tickets
  WHERE shop_id=p_shop AND id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_TICKET_MISSING' USING ERRCODE='23514'; END IF;
 v_sha:=encode(sha256(convert_to(
   jsonb_build_array('RESTAURANT_WASTE_V1',p_shop::text,p_ticket::text,
     p_actor::text,p_expected_version::text,p_request_key,p_reason)::text,'UTF8')),'hex');
 SELECT w.expected_version,w.reason_sha256,w.actor_user_id,w.waste_cost_minor,w.prepared_batches
 INTO v_prior FROM public.restaurant_preparation_waste_commands w
 WHERE w.shop_id=p_shop AND w.ticket_id=p_ticket AND w.request_key=p_request_key;
 IF FOUND THEN
  IF v_prior.expected_version<>p_expected_version OR
    v_prior.reason_sha256<>v_sha OR v_prior.actor_user_id<>p_actor OR
    v_ticket.status<>'CANCELLED'
  THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_REPLAY_DRIFT' USING ERRCODE='23514'; END IF;
  RETURN QUERY SELECT p_ticket,true,v_prior.prepared_batches,v_prior.waste_cost_minor;RETURN;
 END IF;
 IF v_ticket.status NOT IN('SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED')
   OR v_ticket.version<>p_expected_version
   OR EXISTS(SELECT 1 FROM public.restaurant_ticket_bill_links l
       WHERE l.shop_id=p_shop AND l.ticket_id=p_ticket)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_STATE_OR_BILL_CONFLICT' USING ERRCODE='23514'; END IF;
 SELECT count(*)::integer,coalesce(sum(l.amount_minor::numeric),0)
 INTO v_linked,v_cost
 FROM public.restaurant_preparation_batches b
 JOIN public.restaurant_preparation_journal_links l ON l.shop_id=b.shop_id AND l.batch_id=b.id
 WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket;
 SELECT count(*)::integer INTO v_batches FROM public.restaurant_preparation_batches b
 WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket;
 IF v_batches>200 OR v_batches<>v_linked OR v_cost>9007199254740991
   OR EXISTS(SELECT 1 FROM public.restaurant_preparation_dispositions d
      JOIN public.restaurant_preparation_batches b ON b.shop_id=d.shop_id AND b.id=d.batch_id
      WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket)
 THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_COST_OR_DISPOSITION_DRIFT' USING ERRCODE='23514'; END IF;
 INSERT INTO public.restaurant_preparation_waste_commands(
  shop_id,ticket_id,request_key,expected_version,reason,reason_sha256,
  actor_user_id,waste_cost_minor,prepared_batches)
 VALUES(p_shop,p_ticket,p_request_key,p_expected_version,p_reason,v_sha,p_actor,v_cost::bigint,v_batches);
 INSERT INTO public.restaurant_preparation_dispositions
   (shop_id,batch_id,disposition,related_invoice_id,reason,recorded_by)
 SELECT b.shop_id,b.id,'FOOD_WASTE',NULL,p_reason,p_actor
 FROM public.restaurant_preparation_batches b
 WHERE b.shop_id=p_shop AND b.ticket_id=p_ticket;
 UPDATE public.restaurant_tickets
  SET status='CANCELLED',version=version+1,
    closed_at=transaction_timestamp(),closed_by=p_actor,updated_at=transaction_timestamp()
  WHERE shop_id=p_shop AND id=p_ticket AND status=v_ticket.status AND version=p_expected_version;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_FOOD_WASTE_STATE_CHANGED' USING ERRCODE='40001'; END IF;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'RESTAURANT_PREPARED_FOOD_WASTED',p_ticket,
  jsonb_build_object('wasteBatches',v_batches,'verifiedCostMinor',v_cost::bigint,
    'reason',p_reason,'requestKey',p_request_key));
 RETURN QUERY SELECT p_ticket,false,v_batches,v_cost::bigint;
END $food_waste$;
REVOKE ALL ON FUNCTION public.restaurant_cancel_prepared_food_as_waste(uuid,uuid,uuid,text,bigint,text,text)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_cancel_prepared_food_as_waste(uuid,uuid,uuid,text,bigint,text,text)
 OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_cancel_prepared_food_as_waste(uuid,uuid,uuid,text,bigint,text,text)
 TO ozzyl_app;
