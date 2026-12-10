-- GL05BG candidate only, not in manifest. Explicit distinct supplier refund asset and return variance loss/gain slots; no implicit fallback. Existing clients preserve unknown new slots. Candidate policy requires review before release.
CREATE OR REPLACE FUNCTION g17_all_account_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $put$
DECLARE
 v_actor uuid; v_current public.gl_payment_mapping_revisions%ROWTYPE;
 v_old public.gl_payment_mapping_revisions%ROWTYPE; v_account public.gl_chart_accounts%ROWTYPE;
 v_new_key text; v_slot record; v_ids uuid[]:=ARRAY[]::uuid[]; v_id uuid; v_revision bigint;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740990
    OR p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO v_current FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 -- Old eight-slot API requests omit AP. Preserve existing Supplier AP mapping;
 -- only an explicit JSON null asks to clear it. Normalize before idempotency.
 IF p_slots ? 'SUPPLIER_AP_PAYABLE' THEN
  IF p_slots->'SUPPLIER_AP_PAYABLE'='null'::jsonb THEN
   p_slots:=p_slots-'SUPPLIER_AP_PAYABLE';
  END IF;
 ELSIF v_current.slots ? 'SUPPLIER_AP_PAYABLE' THEN
  p_slots:=p_slots||jsonb_build_object('SUPPLIER_AP_PAYABLE',
    v_current.slots->'SUPPLIER_AP_PAYABLE');
 END IF;
 FOREACH v_new_key IN ARRAY ARRAY['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN'] LOOP
  IF p_slots ? v_new_key THEN
   IF p_slots->v_new_key='null'::jsonb THEN p_slots:=p_slots-v_new_key; END IF;
  ELSIF v_current.slots ? v_new_key THEN
   p_slots:=p_slots||jsonb_build_object(v_new_key,v_current.slots->v_new_key);
  END IF;
 END LOOP;
 v_revision:=COALESCE(v_current.revision,0);
 SELECT * INTO v_old FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop AND request_id=p_request;
 IF FOUND THEN
   IF v_old.revision<>v_revision OR v_old.revision<>p_expected+1 OR v_old.slots<>p_slots OR v_old.configured_by<>v_actor
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_old; RETURN;
 END IF;
 IF v_revision<>p_expected THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_STALE' USING ERRCODE='40001'; END IF;

 -- Lock the selected chart accounts in deterministic order; all slots optional.
 -- Empty mapping explicitly clears configuration and never posts anything.
 FOR v_slot IN SELECT key,value FROM jsonb_each(p_slots) ORDER BY value->>'accountId',key LOOP
   IF v_slot.key NOT IN ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN')
      OR jsonb_typeof(v_slot.value)<>'object'
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(v_slot.value))<>2
      OR jsonb_typeof(v_slot.value->'accountId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_slot.value->'accountRevision') IS DISTINCT FROM 'string'
      OR NOT COALESCE(v_slot.value->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
      OR NOT COALESCE(v_slot.value->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   v_id:=(v_slot.value->>'accountId')::uuid;
   IF v_id=ANY(v_ids) THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ALIAS' USING ERRCODE='23514'; END IF;
   v_ids:=array_append(v_ids,v_id);
   SELECT * INTO v_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=v_id FOR SHARE;
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>(CASE v_slot.key WHEN 'SALES_REVENUE' THEN 'REVENUE' WHEN 'SALES_TAX_PAYABLE' THEN 'LIABILITY' WHEN 'SUPPLIER_AP_PAYABLE' THEN 'LIABILITY' WHEN 'COGS_EXPENSE' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_LOSS' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_GAIN' THEN 'REVENUE' ELSE 'ASSET' END)
     OR v_account.revision::text<>v_slot.value->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ACCOUNT_STALE_OR_INVALID' USING ERRCODE='40001'; END IF;
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
 VALUES(p_shop,v_revision+1,p_request,p_slots,v_actor) RETURNING * INTO v_current;
 RETURN NEXT v_current;
END
$put$;
REVOKE ALL ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;

CREATE OR REPLACE FUNCTION g17_account_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $legacy$
DECLARE v_current jsonb;v_preserved jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_slots) k WHERE k NOT IN
  ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING',
   'MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE'))
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT slots INTO v_current FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) INTO v_preserved
 FROM jsonb_each(COALESCE(v_current,'{}'::jsonb))
 WHERE key IN ('INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN');
 RETURN QUERY SELECT * FROM public.g17_all_account_mapping_put(
  p_shop,p_request,p_expected,p_slots||v_preserved);
END $legacy$;
REVOKE ALL ON FUNCTION public.g17_account_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_account_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;

CREATE OR REPLACE FUNCTION g17_payment_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $legacy$
DECLARE v_current jsonb; v_preserved jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_slots) k WHERE k NOT IN
   ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING'))
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT slots INTO v_current FROM public.gl_payment_mapping_revisions
   WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) INTO v_preserved
   FROM jsonb_each(COALESCE(v_current,'{}'::jsonb))
   WHERE key IN ('SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN');
 RETURN QUERY SELECT * FROM public.g17_all_account_mapping_put(p_shop,p_request,p_expected,p_slots||v_preserved);
END
$legacy$;
REVOKE ALL ON FUNCTION public.g17_payment_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_payment_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;
