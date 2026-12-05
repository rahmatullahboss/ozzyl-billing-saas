-- GL265: exact immutable original-document custody linked to GL259 fingerprints.
-- No posting, eligibility, independent bank/counterparty attestation, or generic app DML.
-- Private PostgreSQL BYTEA is included in encrypted offsite DB backup, NOT product-media archives.
CREATE TABLE public.gl_opening_document_custody (
 shop_id uuid NOT NULL,
 id uuid NOT NULL,
 body bytea NOT NULL,
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 10485760),
 mime_type text NOT NULL,
 stored_by uuid NOT NULL REFERENCES public.users(id),
 stored_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,id),
 FOREIGN KEY(shop_id,id) REFERENCES public.gl_opening_document_fingerprints(shop_id,id),
 CHECK(octet_length(body)=byte_size),
 CHECK(encode(sha256(body),'hex')=sha256)
);
ALTER TABLE public.gl_opening_document_custody ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_opening_document_custody FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_opening_custody_owner ON public.gl_opening_document_custody
 FOR ALL TO ozzyl_owner USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.gl_opening_document_custody FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_opening_custody_immutable BEFORE UPDATE OR DELETE ON public.gl_opening_document_custody
 FOR EACH ROW EXECUTE FUNCTION public.g17_opening_document_immutable();
CREATE TRIGGER gl_opening_custody_no_truncate BEFORE TRUNCATE ON public.gl_opening_document_custody
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_opening_document_immutable();

-- Status list doesn't expose bytes and shares GL259 cursor semantics.
CREATE FUNCTION public.g17_opening_custody_status(p_shop uuid,p_revision bigint,p_offset integer)
 RETURNS TABLE(id uuid,stored boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $status$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT e.id,(c.id IS NOT NULL) FROM public.g17_opening_document_list(p_shop,p_revision,p_offset) e
   LEFT JOIN public.gl_opening_document_custody c ON c.shop_id=e.shop_id AND c.id=e.id
   ORDER BY e.recorded_at DESC,e.id DESC;
END
$status$;
REVOKE ALL ON FUNCTION public.g17_opening_custody_status(uuid,bigint,integer) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_custody_status(uuid,bigint,integer) TO ozzyl_app;

-- The Owner session is verified cryptographically inside the same DB transaction,
-- not trusted from the HTTP layer alone; no other role may call this data boundary.
CREATE FUNCTION public.g17_opening_custody_put(p_shop uuid,p_id uuid,p_body bytea,p_mime text)
 RETURNS TABLE(id uuid,sha256 text,byte_size text,mime_type text,stored_at timestamptz,replayed boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $put$
DECLARE
 v_actor uuid; v_ref public.gl_opening_document_fingerprints%ROWTYPE;
 v_saved public.gl_opening_document_custody%ROWTYPE;
 v_digest text; v_len integer; v_is_replay boolean:=false;
 v_count bigint; v_total bigint;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_body IS NULL OR p_mime IS NULL
 THEN RAISE EXCEPTION 'G17_INVALID_CUSTODY' USING ERRCODE='23514'; END IF;
 v_len:=octet_length(p_body);
 IF v_len NOT BETWEEN 1 AND 10485760
 THEN RAISE EXCEPTION 'G17_INVALID_CUSTODY_SIZE' USING ERRCODE='23514'; END IF;
 v_digest:=encode(sha256(p_body),'hex');
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
  NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp() ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Lock fingerprint to avoid racing a future revision/source correction.
 SELECT * INTO v_ref FROM public.gl_opening_document_fingerprints
  WHERE shop_id=p_shop AND gl_opening_document_fingerprints.id=p_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_CUSTODY_FINGERPRINT_MISSING' USING ERRCODE='40001'; END IF;
 IF v_ref.document_sha256<>v_digest OR v_ref.byte_size<>v_len OR v_ref.mime_type<>p_mime
 THEN RAISE EXCEPTION 'G17_CUSTODY_FINGERPRINT_MISMATCH' USING ERRCODE='40001'; END IF;
 -- Serialize all writes per shop to enforce a conservative storage quota
 -- even under simultaneous distinct-ID uploads. 100 originals / 100 MiB.
 -- This limit is separate from the 20-fingerprints-per-line limit in GL259.
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),265);
 SELECT * INTO v_saved FROM public.gl_opening_document_custody
  WHERE shop_id=p_shop AND gl_opening_document_custody.id=p_id;
 IF FOUND THEN
   IF v_saved.sha256<>v_digest OR v_saved.byte_size<>v_len OR v_saved.mime_type<>p_mime
     OR v_saved.body<>p_body
   THEN RAISE EXCEPTION 'G17_CUSTODY_ID_CONFLICT' USING ERRCODE='40001'; END IF;
   v_is_replay:=true;
 ELSE
   SELECT count(*),coalesce(sum(c.byte_size),0)
     INTO v_count,v_total FROM public.gl_opening_document_custody c WHERE c.shop_id=p_shop;
   IF v_count>=100 OR v_total+v_len>100*1024*1024
   THEN RAISE EXCEPTION 'G17_CUSTODY_QUOTA_EXCEEDED' USING ERRCODE='23514'; END IF;
   INSERT INTO public.gl_opening_document_custody(shop_id,id,body,sha256,byte_size,mime_type,stored_by)
    VALUES(p_shop,p_id,p_body,v_digest,v_len,p_mime,v_actor)
    RETURNING * INTO v_saved;
 END IF;
 RETURN QUERY SELECT v_saved.id,v_saved.sha256,v_saved.byte_size::text,
   v_saved.mime_type,v_saved.stored_at,v_is_replay;
END
$put$;
REVOKE ALL ON FUNCTION public.g17_opening_custody_put(uuid,uuid,bytea,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_custody_put(uuid,uuid,bytea,text) TO ozzyl_app;

CREATE FUNCTION public.g17_opening_custody_get(p_shop uuid,p_id uuid)
 RETURNS TABLE(body bytea,sha256 text,byte_size text,mime_type text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $get$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT c.body,c.sha256,c.byte_size::text,c.mime_type
  FROM public.gl_opening_document_custody c
  WHERE c.shop_id=p_shop AND c.id=p_id;
END
$get$;
REVOKE ALL ON FUNCTION public.g17_opening_custody_get(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_custody_get(uuid,uuid) TO ozzyl_app;
