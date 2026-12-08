-- GL292 / GL05BB: independent, Owner-only immutable original GRN/AP
-- journal RECEIPT replay (GL257 V1). No posting, bank, supplier adjustment or
-- journal generic DML grants. This validates a stored journal, not external cash.
CREATE FUNCTION public.g17_recompute_grn_ap_journal_receipt(
 p_shop uuid,p_receipt uuid
) RETURNS TABLE(
 journal_found boolean,recomputed_receipt_digest text,
 stored_receipt_digest text,receipt_digest_matches boolean,
 stored_source_digest text,booked_amount_minor text,
 audit_count bigint,audit_matches boolean,
 journal_lines_valid boolean,reason text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $receipt$
DECLARE
 v_journal public.gl_journal_entries%ROWTYPE;
 v_count bigint;v_exact bigint;
 v_lines jsonb;v_asset jsonb;v_ap jsonb;
 v_expected text;v_valid boolean:=false;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
    NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 journal_found:=false;recomputed_receipt_digest:=NULL;
 stored_receipt_digest:=NULL;receipt_digest_matches:=false;
 stored_source_digest:=NULL;booked_amount_minor:=NULL;
 audit_count:=0;audit_matches:=false;journal_lines_valid:=false;
 reason:='ORIGINAL_AP_JOURNAL_NOT_POSTED';
 SELECT * INTO v_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='PURCHASE_GRN_AP_VERIFIED'
   AND j.source_id=p_receipt::text;
 IF NOT FOUND THEN RETURN NEXT;RETURN;END IF;
 journal_found:=true;
 stored_receipt_digest:=v_journal.receipt_digest;
 stored_source_digest:=v_journal.source_digest;
 booked_amount_minor:=v_journal.debit_minor::text;
 SELECT count(*),count(*) FILTER(
   WHERE a.source_kind='PURCHASE_GRN_AP_VERIFIED'
   AND a.source_id=p_receipt::text
   AND a.source_digest=v_journal.source_digest
   AND a.journal_id=v_journal.id
 ) INTO v_count,v_exact
 FROM public.gl_journal_source_audit a
 WHERE a.shop_id=p_shop AND a.journal_id=v_journal.id;
 audit_count:=v_count;
 audit_matches:=(v_count=1 AND v_exact=1);
 IF v_journal.reverses_id IS NOT NULL OR v_journal.mapping_revision IS NULL OR
   v_journal.debit_minor<=0 OR
   v_journal.debit_minor IS DISTINCT FROM v_journal.credit_minor OR
   v_journal.lines IS NULL OR jsonb_typeof(v_journal.lines)<>'array' OR
   jsonb_array_length(v_journal.lines)<>2 OR
   v_journal.fiscal_revision<1 OR
   v_journal.source_digest !~ '^[0-9a-f]{64}$'
 THEN
  reason:='JOURNAL_HEADER_OR_AMOUNT_INVALID';
  RETURN NEXT;RETURN;
 END IF;
 SELECT value INTO v_asset FROM jsonb_array_elements(v_journal.lines)
 WHERE value->>'lineId'='inventory-grn-debit';
 SELECT value INTO v_ap FROM jsonb_array_elements(v_journal.lines)
 WHERE value->>'lineId'='supplier-ap-credit';
 -- The GL257 normalizer stores 5 source keys plus exactly 3 Chart snapshots,
 -- sorted by lineId, with distinct active-at-posting account identities.
 IF v_asset IS NULL OR v_ap IS NULL OR
   (SELECT count(*) FROM jsonb_array_elements(v_journal.lines))<>2 OR
   v_asset->>'side' IS DISTINCT FROM 'DEBIT' OR
   v_ap->>'side' IS DISTINCT FROM 'CREDIT' OR
   v_asset->>'accountKind' IS DISTINCT FROM 'ASSET' OR
   v_ap->>'accountKind' IS DISTINCT FROM 'LIABILITY' OR
   v_asset->>'amountMinor' IS DISTINCT FROM booked_amount_minor OR
   v_ap->>'amountMinor' IS DISTINCT FROM booked_amount_minor OR
   v_asset->>'accountId' IS NULL OR
   v_asset->>'accountId' IS NOT DISTINCT FROM v_ap->>'accountId' OR
   NOT COALESCE(v_asset->>'accountId' ~
     '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) OR
   NOT COALESCE(v_ap->>'accountId' ~
     '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) OR
   NOT COALESCE(v_asset->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false) OR
   NOT COALESCE(v_ap->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false) OR
   NOT COALESCE(v_asset->>'accountCode' ~ '^[A-Z][A-Z0-9.-]{1,23}$',false) OR
   NOT COALESCE(v_ap->>'accountCode' ~ '^[A-Z][A-Z0-9.-]{1,23}$',false) OR
   NULLIF(v_asset->>'accountName','') IS NULL OR
   NULLIF(v_ap->>'accountName','') IS NULL OR
   jsonb_typeof(v_asset)<>'object' OR
   jsonb_typeof(v_ap)<>'object' OR
   (SELECT count(*) FROM jsonb_object_keys(v_asset))<>8 OR
   (SELECT count(*) FROM jsonb_object_keys(v_ap))<>8
 THEN
  reason:='JOURNAL_LINE_SNAPSHOT_INVALID';
  RETURN NEXT;RETURN;
 END IF;
 journal_lines_valid:=true;
 -- Built independently of GL257 INSERT trigger: derive its original
 -- receipt material from the persisted immutable journal snapshot.
 v_expected:=encode(sha256(convert_to(jsonb_build_array(
   'GL_DB_RECEIPT_V1',p_shop::text,v_journal.source_kind,
   v_journal.source_id,v_journal.source_digest,
   to_char(v_journal.effective_day,'YYYY-MM-DD'),
   v_journal.fiscal_revision::text,v_journal.mapping_revision::text,
   v_journal.reverses_id::text,v_journal.lines
 )::text,'UTF8')),'hex');
 recomputed_receipt_digest:=v_expected;
 receipt_digest_matches:=v_expected=stored_receipt_digest;
 reason:=CASE
   WHEN NOT audit_matches THEN 'JOURNAL_AUDIT_IDENTITY_MISMATCH'
   WHEN NOT receipt_digest_matches THEN 'JOURNAL_RECEIPT_SHA256_MISMATCH'
   ELSE NULL END;
 RETURN NEXT;
END $receipt$;
REVOKE ALL ON FUNCTION public.g17_recompute_grn_ap_journal_receipt(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_recompute_grn_ap_journal_receipt(uuid,uuid)
 TO ozzyl_app;
-- GL287's original journal-posting engine remains migration-owner-only.
