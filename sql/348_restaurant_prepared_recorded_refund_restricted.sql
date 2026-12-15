-- REST-09M: Restaurant cooked-food FULL RECORDED refund, never a raw-stock return.
-- HOLD for private SQL348 proof. No merchant activation, no historical rewrites.
-- This records a reviewed liability/clearing; it does NOT send physical cash
-- or verify PSP/bank settlement. Only a posted complete original GL invoice,
-- exact positive original payment journals and immutable FOOD_SOLD KOT may pass.
-- No grant to the ordinary app to change refund records, invoices or GL directly.
DO $role$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_restaurant_refund_poster')
 THEN CREATE ROLE ozzyl_restaurant_refund_poster NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF;
END $role$;
GRANT USAGE ON SCHEMA public TO ozzyl_restaurant_refund_poster;
GRANT EXECUTE ON FUNCTION public.g17_chart_owner_authorized(uuid) TO ozzyl_restaurant_refund_poster;
-- GL264 remains guarded by its ORIGINAL source verifier; neither ozzyl_app
-- nor any human LOGIN receives EXECUTE. Only this NOLOGIN definer can call it.
GRANT EXECUTE ON FUNCTION public.g17_post_full_immediate_refund_engine(uuid,uuid)
 TO ozzyl_restaurant_refund_poster;

CREATE TABLE public.restaurant_prepared_refund_authority(
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 approved_at timestamptz,
 approved_by uuid REFERENCES public.users(id),
 CHECK(NOT enabled OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);
ALTER TABLE public.restaurant_prepared_refund_authority ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_prepared_refund_authority FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_refund_authority_view ON public.restaurant_prepared_refund_authority
 FOR SELECT TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_prepared_refund_authority FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_prepared_refund_authority TO ozzyl_restaurant_refund_poster;

CREATE TABLE public.restaurant_prepared_refund_receipts(
 shop_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 ticket_id uuid NOT NULL,
 refund_id uuid NOT NULL,
 request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 request_digest text NOT NULL CHECK(request_digest ~ '^[a-f0-9]{64}$'),
 original_issue_id uuid NOT NULL,
 invoice_reversal_id uuid NOT NULL,
 recorded_refund_gl_id uuid NOT NULL,
 source_payment_digest text NOT NULL CHECK(source_payment_digest ~ '^[a-f0-9]{64}$'),
 total_minor bigint NOT NULL CHECK(total_minor BETWEEN 1 AND 9007199254740991),
 recorded_by uuid NOT NULL REFERENCES public.users(id),
 recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(shop_id,invoice_id),
 UNIQUE(shop_id,request_key),
 UNIQUE(shop_id,refund_id),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES public.invoices(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,ticket_id) REFERENCES public.restaurant_tickets(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,refund_id) REFERENCES public.refund_records(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,original_issue_id) REFERENCES public.gl_journal_entries(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,invoice_reversal_id) REFERENCES public.gl_journal_entries(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,recorded_refund_gl_id) REFERENCES public.gl_journal_entries(shop_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.restaurant_prepared_refund_payment_sources(
 shop_id uuid NOT NULL,refund_id uuid NOT NULL,payment_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
 PRIMARY KEY(shop_id,refund_id,payment_id),
 UNIQUE(shop_id,payment_id),
 FOREIGN KEY(shop_id,refund_id) REFERENCES public.refund_records(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,payment_id) REFERENCES public.invoice_payments(shop_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.restaurant_prepared_refund_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_prepared_refund_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_prepared_refund_payment_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_prepared_refund_payment_sources FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_refund_receipts_shop_view ON public.restaurant_prepared_refund_receipts
 FOR SELECT TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_refund_sources_shop_view ON public.restaurant_prepared_refund_payment_sources
 FOR SELECT TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_refund_receipts_poster ON public.restaurant_prepared_refund_receipts
 FOR ALL TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_refund_sources_poster ON public.restaurant_prepared_refund_payment_sources
 FOR ALL TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.restaurant_prepared_refund_receipts,public.restaurant_prepared_refund_payment_sources
 FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_prepared_refund_receipts,public.restaurant_prepared_refund_payment_sources TO ozzyl_app;
GRANT SELECT,INSERT ON public.restaurant_prepared_refund_receipts,public.restaurant_prepared_refund_payment_sources
 TO ozzyl_restaurant_refund_poster;
CREATE TRIGGER restaurant_refund_receipts_immutable BEFORE UPDATE OR DELETE ON public.restaurant_prepared_refund_receipts
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();
CREATE TRIGGER restaurant_refund_sources_immutable BEFORE UPDATE OR DELETE ON public.restaurant_prepared_refund_payment_sources
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

-- Narrow source-only permissions. No stock_movements/location_stock/valuation
-- UPDATE/INSERT granted to this role. Existing engine owns its GL writes.
GRANT SELECT ON public.shops,public.memberships,public.sessions,
 public.invoice_order_returns,public.invoice_order_partial_returns,
 public.invoices,public.invoice_payments,public.refund_records,
 public.restaurant_ticket_bill_links,public.restaurant_tickets,
 public.restaurant_preparation_batches,public.restaurant_preparation_dispositions,
 public.restaurant_preparation_journal_links,public.restaurant_preparation_ingredients,
 public.gl_journal_entries,public.gl_journal_source_audit,
 public.g16_shop_authority,public.branches TO ozzyl_restaurant_refund_poster;
CREATE POLICY restaurant_refund_prepared_gl_source_read
 ON public.restaurant_preparation_journal_links
 FOR SELECT TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
  AND public.g17_chart_owner_authorized(shop_id));
GRANT INSERT ON public.refund_records,public.audit_events TO ozzyl_restaurant_refund_poster;
GRANT UPDATE(status) ON public.invoices TO ozzyl_restaurant_refund_poster;
CREATE POLICY restaurant_refund_gl_read ON public.gl_journal_entries
 FOR SELECT TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
 AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_refund_gl_audit_read ON public.gl_journal_source_audit
 FOR SELECT TO ozzyl_restaurant_refund_poster
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
 AND public.g17_chart_owner_authorized(shop_id));
CREATE POLICY restaurant_refund_actor_view ON public.sessions
 FOR SELECT TO ozzyl_restaurant_refund_poster USING(true);

CREATE FUNCTION public.restaurant_record_full_prepared_refund(
 p_shop uuid,p_invoice uuid,p_actor uuid,p_session_hash text,
 p_request_key text,p_expected_total bigint,p_method text,p_reason text,p_reference text
) RETURNS TABLE(refund_id uuid,invoice_reversal_id uuid,recorded_refund_gl_id uuid,
                 exact_replay boolean,recorded_only boolean,raw_ingredient_restored boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public
AS $restaurant_refund$
DECLARE v_inv record;v_ticket record;v_previous record;v_receipt record;v_original record;
 v_payment record;v_total numeric:=0;v_count integer:=0;v_batches integer;v_verified integer;
 v_digest text;v_source jsonb:='[]'::jsonb;v_source_digest text;v_id uuid;
 v_gl record;v_member record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR
  p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR p_invoice IS NULL OR p_actor IS NULL OR
  p_session_hash IS NULL OR p_session_hash !~ '^[0-9a-f]{64}$'
  OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
  OR p_expected_total NOT BETWEEN 1 AND 9007199254740991
  OR p_method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 4 AND 300
  OR p_reason<>btrim(p_reason)
  OR (p_reference IS NOT NULL AND
      (length(btrim(p_reference)) NOT BETWEEN 1 AND 120 OR p_reference<>btrim(p_reference)))
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_INPUT_OR_PRINCIPAL_INVALID' USING ERRCODE='42501'; END IF;
 SELECT m.role,m.active INTO v_member FROM public.sessions s
 JOIN public.memberships m ON m.user_id=s.user_id AND m.shop_id=p_shop
 WHERE s.token_hash=p_session_hash AND s.user_id=p_actor AND s.expires_at>clock_timestamp()
   AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL LIMIT 1;
 IF NOT FOUND OR encode(sha256(convert_to(
    NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
     IS DISTINCT FROM p_session_hash
    OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_OWNER_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_authority a
     WHERE a.shop_id=p_shop AND a.enabled)
 THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_REFUND_RELEASE_DISABLED' USING ERRCODE='42501'; END IF;
 -- Invoice is the serialization point for same-key replay and all refund races.
 SELECT * INTO v_inv FROM public.invoices
 WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_REFUND_INVOICE_MISSING' USING ERRCODE='23514'; END IF;
 SELECT l.ticket_id,t.status AS ticket_status INTO v_ticket
 FROM public.restaurant_ticket_bill_links l
 JOIN public.restaurant_tickets t ON t.shop_id=l.shop_id AND t.id=l.ticket_id
 WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice;
 -- Immutable ticket↔invoice link needs SELECT only. Do not grant UPDATE
 -- solely for PostgreSQL FOR SHARE; invoice FOR UPDATE serializes refunds.
 IF NOT FOUND OR v_ticket.ticket_status<>'BILLED'
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_ORIGINAL_KOT_MISSING' USING ERRCODE='23514'; END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array(
  'RESTAURANT_RECORDED_FULL_REFUND_V1',p_shop::text,p_invoice::text,p_actor::text,
  p_request_key,p_expected_total::text,p_method,p_reason,p_reference)::text,'UTF8')),'hex');
 SELECT * INTO v_previous FROM public.restaurant_prepared_refund_receipts
 WHERE shop_id=p_shop AND invoice_id=p_invoice;
 IF FOUND THEN
  -- Never return a stale historical receipt based only on a matching
  -- request-key/total: verify exact original payment IDs, amounts and method.
  SELECT jsonb_agg(jsonb_build_array(p.id::text,p.amount_minor::text,p.method)
    ORDER BY p.id) INTO v_source FROM public.invoice_payments p
    WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice;
  v_source_digest:=encode(sha256(convert_to(v_source::text,'UTF8')),'hex');
  IF v_previous.request_key<>p_request_key OR v_previous.request_digest<>v_digest
    OR v_inv.status<>'REFUNDED' OR v_previous.recorded_by<>p_actor
    OR v_previous.total_minor<>p_expected_total
    OR v_source IS NULL
    OR v_previous.source_payment_digest IS DISTINCT FROM v_source_digest
    OR (SELECT count(*) FROM public.restaurant_prepared_refund_payment_sources x
         WHERE x.shop_id=p_shop AND x.refund_id=v_previous.refund_id)
       IS DISTINCT FROM
       (SELECT count(*) FROM public.invoice_payments p
         WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)
    OR EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_payment_sources x
      LEFT JOIN public.invoice_payments p ON p.shop_id=x.shop_id
        AND p.id=x.payment_id AND p.invoice_id=p_invoice
      WHERE x.shop_id=p_shop AND x.refund_id=v_previous.refund_id
        AND (p.id IS NULL OR p.amount_minor IS DISTINCT FROM x.amount_minor))
    OR NOT EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=p_shop
      AND r.id=v_previous.refund_id AND r.invoice_id=p_invoice AND r.amount_minor=p_expected_total
      AND r.method=p_method AND r.reason=p_reason AND r.reference IS NOT DISTINCT FROM p_reference)
    OR NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
      AND j.id=v_previous.invoice_reversal_id AND j.source_kind='JOURNAL_REVERSAL'
      AND j.reverses_id=v_previous.original_issue_id)
    OR NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
      AND j.id=v_previous.recorded_refund_gl_id AND j.source_kind='REFUND_RECORDED'
      AND j.source_id=v_previous.refund_id::text)
    OR (SELECT COALESCE(SUM(a.amount_minor),0) FROM public.restaurant_prepared_refund_payment_sources a
      WHERE a.shop_id=p_shop AND a.refund_id=v_previous.refund_id)<>p_expected_total
  THEN RAISE EXCEPTION 'RESTAURANT_REFUND_REPLAY_CONFLICT' USING ERRCODE='23514'; END IF;
  SELECT * INTO v_gl FROM public.g17_post_full_immediate_refund_engine(
    p_shop,v_previous.refund_id);
  IF NOT FOUND OR v_gl.exact_replay IS DISTINCT FROM true
    OR v_gl.invoice_reversal_id IS DISTINCT FROM v_previous.invoice_reversal_id
    OR v_gl.recorded_refund_id IS DISTINCT FROM v_previous.recorded_refund_gl_id
  THEN RAISE EXCEPTION 'RESTAURANT_REFUND_REPLAY_GL_DRIFT' USING ERRCODE='40001'; END IF;
  RETURN QUERY SELECT v_previous.refund_id,v_previous.invoice_reversal_id,
    v_previous.recorded_refund_gl_id,true,true,false;
  RETURN;
 END IF;
 IF v_inv.status<>'POSTED' OR v_inv.tracked_order IS DISTINCT FROM false
  OR v_inv.voided_at IS NOT NULL OR v_inv.paid_minor<>v_inv.total_minor
  OR v_inv.total_minor IS DISTINCT FROM p_expected_total OR
  v_inv.issue_branch_id IS NULL
  OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE')
  OR NOT EXISTS(SELECT 1 FROM public.branches WHERE shop_id=p_shop AND id=v_inv.issue_branch_id AND active)
  OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_INVOICE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 -- KOT source must already be fully classified FOOD_SOLD and GL-linked,
 -- never FOOD_WASTE or an unproven cooked-food inventory source.
 SELECT count(*) INTO v_batches FROM public.restaurant_preparation_batches b
 WHERE b.shop_id=p_shop AND b.ticket_id=v_ticket.ticket_id;
 SELECT count(*) INTO v_verified FROM public.restaurant_preparation_batches b
 JOIN public.restaurant_preparation_dispositions d
   ON d.shop_id=b.shop_id AND d.batch_id=b.id
 JOIN public.restaurant_preparation_journal_links l
   ON l.shop_id=b.shop_id AND l.batch_id=b.id
 WHERE b.shop_id=p_shop AND b.ticket_id=v_ticket.ticket_id
  AND d.disposition='FOOD_SOLD' AND d.related_invoice_id=p_invoice
  AND l.amount_minor=(SELECT COALESCE(SUM(i.verified_cost_minor),0)
    FROM public.restaurant_preparation_ingredients i WHERE i.shop_id=b.shop_id AND i.batch_id=b.id);
 IF v_batches NOT BETWEEN 1 AND 200 OR v_batches<>v_verified
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_PREPARED_GL_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT j.id INTO v_original FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='INVOICE_ISSUED' AND j.source_id=p_invoice::text;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_REFUND_ORIGINAL_INVOICE_GL_REQUIRED' USING ERRCODE='40001'; END IF;
 FOR v_payment IN SELECT p.id,p.amount_minor,p.method,p.received_by,p.received_at,p.received_on,
   p.collected_branch_id,p.g16_correction_source_payment_id,p.g16_correction_paired_payment_id
  FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice
  ORDER BY p.id
 LOOP
  v_count:=v_count+1;
  IF v_count>50 OR v_payment.amount_minor<=0 OR
    v_payment.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
    v_payment.received_by IS DISTINCT FROM v_inv.cashier_user_id OR
    v_payment.collected_branch_id IS DISTINCT FROM v_inv.issue_branch_id OR
    v_payment.received_at IS NULL OR
    v_payment.received_at<v_inv.created_at OR v_payment.received_at>clock_timestamp() OR
    v_payment.received_on IS DISTINCT FROM (v_payment.received_at AT TIME ZONE 'Asia/Dhaka')::date
    OR v_payment.g16_correction_source_payment_id IS NOT NULL
    OR v_payment.g16_correction_paired_payment_id IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_payment_sources a
      WHERE a.shop_id=p_shop AND a.payment_id=v_payment.id)
  THEN RAISE EXCEPTION 'RESTAURANT_REFUND_ORIGINAL_PAYMENT_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
  v_total:=v_total+v_payment.amount_minor;
  v_source:=v_source||jsonb_build_array(jsonb_build_array(
    v_payment.id::text,v_payment.amount_minor::text,v_payment.method));
 END LOOP;
 IF v_count<1 OR v_total<>p_expected_total
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_ORIGINAL_PAYMENT_AMOUNT_MISMATCH' USING ERRCODE='23514'; END IF;
 v_source_digest:=encode(sha256(convert_to(v_source::text,'UTF8')),'hex');
 INSERT INTO public.refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,
   amount_minor,method,reason,reference,refund_branch_id)
 VALUES(p_shop,p_invoice,p_actor,v_inv.cashier_user_id,p_expected_total,p_method,p_reason,
   p_reference,v_inv.issue_branch_id) RETURNING id INTO v_id;
 INSERT INTO public.restaurant_prepared_refund_payment_sources(shop_id,refund_id,payment_id,amount_minor)
 SELECT p_shop,v_id,p.id,p.amount_minor FROM public.invoice_payments p
 WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice;
 UPDATE public.invoices SET status='REFUNDED'
 WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'RESTAURANT_REFUND_STATUS_RACE' USING ERRCODE='40001'; END IF;
 -- Existing immutable GL264 engine checks the ORIGINAL invoice digest, tax,
 -- each payment receipt/source, mapping revisions, and writes both canonical
 -- invoice reversal and refund clearing. No COGS reversal or stock restoration.
 SELECT * INTO v_gl FROM public.g17_post_full_immediate_refund_engine(p_shop,v_id);
 IF NOT FOUND OR v_gl.invoice_reversal_id IS NULL OR v_gl.recorded_refund_id IS NULL
    OR v_gl.exact_replay
 THEN RAISE EXCEPTION 'RESTAURANT_REFUND_ORIGINAL_GL_POSTING_FAILED' USING ERRCODE='40001'; END IF;
 INSERT INTO public.restaurant_prepared_refund_receipts
  (shop_id,invoice_id,ticket_id,refund_id,request_key,request_digest,original_issue_id,
   invoice_reversal_id,recorded_refund_gl_id,source_payment_digest,total_minor,recorded_by)
 VALUES(p_shop,p_invoice,v_ticket.ticket_id,v_id,p_request_key,v_digest,v_original.id,
  v_gl.invoice_reversal_id,v_gl.recorded_refund_id,v_source_digest,p_expected_total,p_actor);
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'RESTAURANT_PREPARED_FULL_REFUND_RECORDED',p_invoice,
  jsonb_build_object('ticketId',v_ticket.ticket_id,'refundId',v_id,
    'recordedOnly',true,'rawStockRestored',false,'paymentSourceDigest',v_source_digest));
 RETURN QUERY SELECT v_id,v_gl.invoice_reversal_id,v_gl.recorded_refund_id,false,true,false;
END $restaurant_refund$;
REVOKE ALL ON FUNCTION public.restaurant_record_full_prepared_refund(uuid,uuid,uuid,text,text,bigint,text,text,text)
 FROM PUBLIC,ozzyl_app;
ALTER FUNCTION public.restaurant_record_full_prepared_refund(uuid,uuid,uuid,text,text,bigint,text,text,text)
 OWNER TO ozzyl_restaurant_refund_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_record_full_prepared_refund(uuid,uuid,uuid,text,text,bigint,text,text,text)
 TO ozzyl_app;
GRANT SELECT ON public.g11_coupon_redemptions TO ozzyl_restaurant_refund_poster;
GRANT SELECT ON public.g11_points_events TO ozzyl_restaurant_refund_poster;

-- REST-09M G16 source-aware deferred finality: a cooked-food recorded
-- refund NEVER fabricates immediate Retail REFUND stock events.
-- Original G16/serial/damaged return logic remains byte-for-byte intact
-- after an exact, narrowly guarded early return for SQL348 receipts only.
GRANT SELECT ON public.stock_movements,public.invoice_lines,
 public.g16_immediate_refund_lines TO ozzyl_restaurant_refund_poster;
CREATE FUNCTION public.restaurant_prepared_refund_nonrestock_proven(p_shop uuid,p_refund uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $restaurant_nonrestock$
DECLARE v_receipt record;v_payments record;v_batch_count integer;v_sold_count integer;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR
    p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RETURN false; END IF;
 SELECT rr.*,r.actor_user_id,r.method,r.reason,r.reference,
  r.amount_minor AS source_amount,r.recorded_only,r.original_cashier_user_id,
  r.refund_branch_id,r.invoice_id AS original_invoice_id,
  i.total_minor AS invoice_total,i.cashier_user_id AS invoice_cashier,
  i.issue_branch_id,i.status AS invoice_status
 INTO v_receipt
 FROM public.restaurant_prepared_refund_receipts rr
 JOIN public.refund_records r ON r.shop_id=rr.shop_id AND r.id=rr.refund_id
 JOIN public.invoices i ON i.shop_id=rr.shop_id AND i.id=rr.invoice_id
 WHERE rr.shop_id=p_shop AND rr.refund_id=p_refund
   AND rr.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR v_receipt.actor_user_id IS DISTINCT FROM v_receipt.recorded_by
    OR v_receipt.original_invoice_id IS DISTINCT FROM v_receipt.invoice_id
    OR v_receipt.invoice_status<>'REFUNDED'
    OR v_receipt.original_cashier_user_id IS DISTINCT FROM v_receipt.invoice_cashier
    OR v_receipt.refund_branch_id IS DISTINCT FROM v_receipt.issue_branch_id
    OR v_receipt.source_amount IS DISTINCT FROM v_receipt.total_minor
    OR v_receipt.invoice_total IS DISTINCT FROM v_receipt.total_minor
    OR v_receipt.recorded_only IS DISTINCT FROM true
    OR NOT EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_authority a
       WHERE a.shop_id=p_shop AND a.enabled)
 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.restaurant_ticket_bill_links l
   JOIN public.restaurant_tickets t ON t.shop_id=l.shop_id AND t.id=l.ticket_id
   WHERE l.shop_id=p_shop AND l.invoice_id=v_receipt.invoice_id
     AND l.ticket_id=v_receipt.ticket_id AND t.status='BILLED')
    OR EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines l
      WHERE l.shop_id=p_shop AND l.refund_id=p_refund)
    OR EXISTS(
      SELECT 1 FROM public.stock_movements m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
      WHERE m.shop_id=p_shop AND l.invoice_id=v_receipt.invoice_id
        AND m.kind IN ('REFUND','VOID'))
 THEN RETURN false; END IF;
 SELECT count(*) INTO v_batch_count FROM public.restaurant_preparation_batches b
  WHERE b.shop_id=p_shop AND b.ticket_id=v_receipt.ticket_id;
 SELECT count(*) INTO v_sold_count FROM public.restaurant_preparation_batches b
 JOIN public.restaurant_preparation_dispositions d ON d.shop_id=b.shop_id AND d.batch_id=b.id
 JOIN public.restaurant_preparation_journal_links l ON l.shop_id=b.shop_id AND l.batch_id=b.id
 WHERE b.shop_id=p_shop AND b.ticket_id=v_receipt.ticket_id
   AND d.disposition='FOOD_SOLD' AND d.related_invoice_id=v_receipt.invoice_id
   AND l.amount_minor=(SELECT COALESCE(sum(i.verified_cost_minor),0)
      FROM public.restaurant_preparation_ingredients i
      WHERE i.shop_id=b.shop_id AND i.batch_id=b.id);
 IF v_batch_count NOT BETWEEN 1 AND 200 OR v_sold_count<>v_batch_count
 THEN RETURN false; END IF;
 SELECT count(*) AS count_all,count(a.payment_id) AS allocated,
  COALESCE(sum(p.amount_minor),0) AS paid,
  COALESCE(sum(a.amount_minor),0) AS allocated_total,
  encode(sha256(convert_to(COALESCE(jsonb_agg(
   jsonb_build_array(p.id::text,p.amount_minor::text,p.method)
   ORDER BY p.id),'[]'::jsonb)::text,'UTF8')),'hex') AS evidence_digest
 INTO v_payments
 FROM public.invoice_payments p
 LEFT JOIN public.restaurant_prepared_refund_payment_sources a
   ON a.shop_id=p.shop_id AND a.payment_id=p.id AND a.refund_id=p_refund
 WHERE p.shop_id=p_shop AND p.invoice_id=v_receipt.invoice_id;
 IF v_payments.count_all NOT BETWEEN 1 AND 50
   OR v_payments.allocated<>v_payments.count_all
   OR v_payments.paid<>v_receipt.total_minor
   OR v_payments.allocated_total<>v_payments.paid
   OR v_payments.evidence_digest<>v_receipt.source_payment_digest
   OR EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_payment_sources a
     LEFT JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id
     WHERE a.shop_id=p_shop AND a.refund_id=p_refund
     AND (p.id IS NULL OR p.invoice_id IS DISTINCT FROM v_receipt.invoice_id
       OR p.amount_minor IS DISTINCT FROM a.amount_minor))
 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j
    WHERE j.shop_id=p_shop AND j.id=v_receipt.original_issue_id
      AND j.source_kind='INVOICE_ISSUED' AND j.source_id=v_receipt.invoice_id::text)
   OR NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j
    JOIN public.gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
    WHERE j.shop_id=p_shop AND j.id=v_receipt.invoice_reversal_id
      AND j.source_kind='JOURNAL_REVERSAL' AND j.reverses_id=v_receipt.original_issue_id
      AND a.source_kind='JOURNAL_REVERSAL' AND a.source_digest=j.source_digest)
   OR NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j
    JOIN public.gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
    WHERE j.shop_id=p_shop AND j.id=v_receipt.recorded_refund_gl_id
      AND j.source_kind='REFUND_RECORDED' AND j.source_id=p_refund::text
      AND a.source_kind='REFUND_RECORDED' AND a.source_digest=j.source_digest)
 THEN RETURN false; END IF;
 RETURN true;
END $restaurant_nonrestock$;
ALTER FUNCTION public.restaurant_prepared_refund_nonrestock_proven(uuid,uuid)
 OWNER TO ozzyl_restaurant_refund_poster;
REVOKE ALL ON FUNCTION public.restaurant_prepared_refund_nonrestock_proven(uuid,uuid)
 FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_prepared_refund_nonrestock_proven(uuid,uuid)
 TO ozzyl_app;

-- Protected G16 patch: never drop/disable its deferrable constraint trigger.
DO $surgical$
DECLARE original_sql text;patched_sql text;needle text:=E'\nBEGIN\n';
BEGIN
 SELECT pg_get_functiondef('public.g16_immediate_refund_complete()'::regprocedure)
 INTO original_sql;
 IF original_sql IS NULL OR
    position('G16_IMMEDIATE_REFUND_INCOMPLETE' IN original_sql)=0 OR
    position('g16_immediate_refund_lines' IN original_sql)=0 OR
    position('damaged_serial_keys' IN original_sql)=0 OR
    position('RETURN_NONSTOCK' IN original_sql)=0 OR
    position('restaurant_prepared_refund_nonrestock_proven' IN original_sql)>0 OR
    (length(original_sql)-length(replace(original_sql,needle,'')))/length(needle)<>1
 THEN RAISE EXCEPTION 'REST09_G16_HISTORICAL_TRIGGER_PATCH_UNSAFE'
    USING ERRCODE='23514'; END IF;
 patched_sql:=replace(original_sql,needle,
   E'\nBEGIN\n IF public.restaurant_prepared_refund_nonrestock_proven(NEW.shop_id,NEW.id) THEN RETURN NULL; END IF;\n');
 EXECUTE patched_sql;
 IF position('restaurant_prepared_refund_nonrestock_proven' IN
     pg_get_functiondef('public.g16_immediate_refund_complete()'::regprocedure))=0
 THEN RAISE EXCEPTION 'REST09_G16_HISTORICAL_TRIGGER_PATCH_MISSING'
    USING ERRCODE='23514'; END IF;
END $surgical$;

-- Read-only UI capability: only a verified Owner session can inspect the
-- independently disabled refund authority. This function never records money.
CREATE FUNCTION public.restaurant_prepared_refund_capability(p_shop uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $refund_capability$
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM public.restaurant_prepared_refund_authority a
   WHERE a.shop_id=p_shop AND a.enabled);
END $refund_capability$;
ALTER FUNCTION public.restaurant_prepared_refund_capability(uuid)
 OWNER TO ozzyl_restaurant_refund_poster;
REVOKE ALL ON FUNCTION public.restaurant_prepared_refund_capability(uuid)
 FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_prepared_refund_capability(uuid)
 TO ozzyl_app;
