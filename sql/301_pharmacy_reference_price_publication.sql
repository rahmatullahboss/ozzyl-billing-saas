-- OPS04: global non-PHI medicine reference catalog and immutable price history.
-- Canonical migration; existing invoice, cost, stock and batch values are untouched.
-- Deliberately fail if an unmanaged candidate relation already exists: reconcile first.
CREATE TABLE public.medicine_reference_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('HMS','DGDA','MEDEX')),
  source_key TEXT NOT NULL CHECK (length(btrim(source_key)) BETWEEN 1 AND 160),
  brand_name TEXT NOT NULL CHECK (length(btrim(brand_name)) BETWEEN 1 AND 160),
  generic_name TEXT NOT NULL CHECK (length(btrim(generic_name)) BETWEEN 1 AND 160),
  strength TEXT NOT NULL CHECK (length(btrim(strength)) BETWEEN 1 AND 120),
  dosage_form TEXT NOT NULL CHECK (length(btrim(dosage_form)) BETWEEN 1 AND 120),
  manufacturer TEXT NOT NULL CHECK (length(btrim(manufacturer)) BETWEEN 1 AND 160),
  pack_size TEXT CHECK (pack_size IS NULL OR length(btrim(pack_size)) BETWEEN 1 AND 160),
  registration_no TEXT CHECK (registration_no IS NULL OR length(btrim(registration_no)) BETWEEN 1 AND 160),
  mrp_minor BIGINT CHECK (mrp_minor IS NULL OR mrp_minor BETWEEN 0 AND 10000000000),
  source_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source,source_key)
);
CREATE INDEX medicine_reference_brand_prefix
  ON medicine_reference_catalog(lower(brand_name) text_pattern_ops,id);
CREATE INDEX medicine_reference_generic_prefix
  ON medicine_reference_catalog(lower(generic_name) text_pattern_ops,id);
REVOKE ALL ON medicine_reference_catalog FROM PUBLIC;
-- Non-PHI global reference data: users may only SELECT with the authenticated
-- shop-scoped HTTP endpoint. No generic INSERT, UPDATE, DELETE, TRUNCATE.
ALTER TABLE medicine_reference_catalog ENABLE ROW LEVEL SECURITY;
CREATE POLICY medicine_reference_read ON medicine_reference_catalog
  FOR SELECT USING (true);
GRANT SELECT ON medicine_reference_catalog TO ozzyl_app;
CREATE TABLE public.medicine_reference_price_publications (
 id uuid PRIMARY KEY,
 input_sha256 text NOT NULL CHECK(input_sha256 ~ '^[0-9a-f]{64}$'),
 preview_sha256 text NOT NULL CHECK(preview_sha256 ~ '^[0-9a-f]{64}$'),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 240),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 requested_rows jsonb NOT NULL CHECK(jsonb_typeof(requested_rows)='array' AND jsonb_array_length(requested_rows) BETWEEN 1 AND 5000),
 proposed_count integer NOT NULL CHECK(proposed_count BETWEEN 1 AND 5000),
 changed_count integer NOT NULL CHECK(changed_count BETWEEN 1 AND proposed_count),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(input_sha256,preview_sha256)
);
CREATE TABLE public.medicine_reference_price_revisions (
 publication_id uuid NOT NULL REFERENCES public.medicine_reference_price_publications(id) ON DELETE RESTRICT,
 reference_id uuid NOT NULL REFERENCES public.medicine_reference_catalog(id) ON DELETE RESTRICT,
 previous_mrp_minor bigint CHECK(previous_mrp_minor BETWEEN 0 AND 10000000000),
 new_mrp_minor bigint NOT NULL CHECK(new_mrp_minor BETWEEN 1 AND 10000000000),
 reference_digest text NOT NULL CHECK(reference_digest ~ '^[0-9a-f]{64}
 PRIMARY KEY(publication_id,reference_id),
 CHECK(previous_mrp_minor IS DISTINCT FROM new_mrp_minor)
);
CREATE INDEX medicine_reference_price_revision_lookup
 ON public.medicine_reference_price_revisions(reference_id,publication_id);
CREATE FUNCTION public.medicine_reference_price_history_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
 BEGIN RAISE EXCEPTION 'MEDICINE_PRICE_HISTORY_IMMUTABLE' USING ERRCODE='23514'; END;
 $$;
CREATE TRIGGER medicine_reference_price_publication_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_publications FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
CREATE TRIGGER medicine_reference_price_revision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_revisions FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
REVOKE ALL ON public.medicine_reference_price_publications,public.medicine_reference_price_revisions FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer;
REVOKE ALL ON FUNCTION public.medicine_reference_price_history_immutable() FROM PUBLIC,ozzyl_app;
ALTER TABLE public.medicine_reference_catalog FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_publications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_revisions FORCE ROW LEVEL SECURITY;
DO $owner$
BEGIN
 EXECUTE format('CREATE POLICY medicine_reference_owner ON public.medicine_reference_catalog TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY medicine_price_publications_owner ON public.medicine_reference_price_publications TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY medicine_price_revisions_owner ON public.medicine_reference_price_revisions TO %I USING (true) WITH CHECK (true)',current_user);
END $owner$;
-- Runtime publisher is intentionally not the migration owner. Reuse the existing
-- transaction-locked verified platform-admin session boundary from SQL279.
CREATE FUNCTION public.platform_medicine_price_preview_rows(p_actor uuid,p_hash text,p_keys jsonb)
RETURNS TABLE(id uuid,source text,source_key text,brand_name text,generic_name text,strength text,dosage_form text,manufacturer text,pack_size text,mrp_minor text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_keys IS NULL OR jsonb_typeof(p_keys)<>'array' OR jsonb_array_length(p_keys) NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_KEYS' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT c.id,c.source,c.source_key,c.brand_name,c.generic_name,c.strength,c.dosage_form,c.manufacturer,c.pack_size,c.mrp_minor::text
 FROM public.medicine_reference_catalog c
 JOIN jsonb_to_recordset(p_keys) AS k(source text,source_key text)
 ON c.source=k.source AND c.source_key=k.source_key ORDER BY c.source,c.source_key;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_medicine_price_preview_rows(uuid,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_medicine_price_preview_rows(uuid,text,jsonb) TO ozzyl_auth_control_writer;
CREATE FUNCTION public.platform_publish_medicine_prices(
 p_actor uuid,p_hash text,p_id uuid,p_input text,p_preview text,p_evidence text,p_rows jsonb
) RETURNS TABLE(changed_count integer,replayed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE previous public.medicine_reference_price_publications%ROWTYPE;
 item jsonb; c public.medicine_reference_catalog%ROWTYPE; n integer:=0;
 row_count integer; next_price bigint; old_price bigint;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_input IS NULL OR p_input !~ '^[0-9a-f]{64}$' OR p_preview IS NULL OR p_preview !~ '^[0-9a-f]{64}$'
  OR p_evidence IS NULL OR p_evidence<>btrim(p_evidence) OR length(p_evidence) NOT BETWEEN 8 AND 240
  OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_PUBLICATION' USING ERRCODE='22023'; END IF;
 row_count:=jsonb_array_length(p_rows);
 PERFORM pg_advisory_xact_lock(hashtextextended('medicine_reference_price_publication_v1',0));
 SELECT * INTO previous FROM public.medicine_reference_price_publications WHERE id=p_id;
 IF FOUND THEN
  IF previous.actor_id<>p_actor OR previous.input_sha256<>p_input OR previous.preview_sha256<>p_preview OR previous.evidence_reference<>p_evidence OR previous.requested_rows<>p_rows THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_REQUEST_CONFLICT' USING ERRCODE='23505'; END IF;
  IF (SELECT count(*) FROM public.medicine_reference_price_revisions WHERE publication_id=p_id)<>previous.changed_count THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_HISTORY_INTEGRITY' USING ERRCODE='23514'; END IF;
  RETURN QUERY SELECT previous.changed_count,true; RETURN;
 END IF;
 IF (SELECT count(DISTINCT jsonb_build_array(value->'source',value->'source_key')) FROM jsonb_array_elements(p_rows))<>row_count THEN
  RAISE EXCEPTION 'DUPLICATE_MEDICINE_PRICE_KEY' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) ORDER BY value->>'source',value->>'source_key' LOOP
  IF jsonb_typeof(item)<>'object' OR NOT item ?& ARRAY['source','source_key','identity','previous_mrp_minor','proposed_mrp_minor','status','expected_reference_digest']
   OR (item-ARRAY['source','source_key','identity','previous_mrp_minor','proposed_mrp_minor','status','expected_reference_digest'])<>'{}'::jsonb
   OR coalesce(item->>'status','') NOT IN ('UNCHANGED','PRICE_CHANGED','NEW_REFERENCE_PRICE')
   OR coalesce(item->>'expected_reference_digest','') !~ '^[0-9a-f]{64}$'
   OR jsonb_typeof(item->'proposed_mrp_minor') IS DISTINCT FROM 'string'
   OR coalesce(item->>'proposed_mrp_minor','') !~ '^[1-9][0-9]{0,10}$'
   OR (item->>'proposed_mrp_minor')::bigint>10000000000
   OR (item->'previous_mrp_minor'<>'null'::jsonb AND
    (jsonb_typeof(item->'previous_mrp_minor') IS DISTINCT FROM 'string' OR coalesce(item->>'previous_mrp_minor','') !~ '^(0|[1-9][0-9]{0,10})$'))
  THEN RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_ROW' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM public.medicine_reference_catalog WHERE source=item->>'source' AND source_key=item->>'source_key' FOR UPDATE;
  IF NOT FOUND OR item->'identity' IS DISTINCT FROM jsonb_build_object('brand_name',c.brand_name,'generic_name',c.generic_name,'strength',c.strength,'dosage_form',c.dosage_form,'manufacturer',c.manufacturer,'pack_size',c.pack_size)
   OR c.mrp_minor IS DISTINCT FROM (item->>'previous_mrp_minor')::bigint THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_STALE_REFERENCE' USING ERRCODE='40001'; END IF;
  next_price:=(item->>'proposed_mrp_minor')::bigint;
  IF (item->>'status') IS DISTINCT FROM (CASE WHEN c.mrp_minor=next_price THEN 'UNCHANGED' WHEN c.mrp_minor IS NULL THEN 'NEW_REFERENCE_PRICE' ELSE 'PRICE_CHANGED' END) THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_INVALID_STATUS' USING ERRCODE='22023'; END IF;
  IF c.mrp_minor IS DISTINCT FROM next_price THEN n:=n+1; END IF;
 END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'MEDICINE_PRICE_NO_CHANGES' USING ERRCODE='22023'; END IF;
 INSERT INTO public.medicine_reference_price_publications(id,input_sha256,preview_sha256,evidence_reference,actor_id,requested_rows,proposed_count,changed_count)
 VALUES(p_id,p_input,p_preview,p_evidence,p_actor,p_rows,row_count,n);
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) WHERE value->>'status'<>'UNCHANGED' LOOP
  SELECT * INTO c FROM public.medicine_reference_catalog WHERE source=item->>'source' AND source_key=item->>'source_key';
  next_price:=(item->>'proposed_mrp_minor')::bigint; old_price:=c.mrp_minor;
  UPDATE public.medicine_reference_catalog SET mrp_minor=next_price,updated_at=clock_timestamp() WHERE id=c.id;
  INSERT INTO public.medicine_reference_price_revisions(publication_id,reference_id,previous_mrp_minor,new_mrp_minor,reference_digest,reference_snapshot)
  VALUES(p_id,c.id,old_price,next_price,item->>'expected_reference_digest',jsonb_build_object('source',c.source,'source_key',c.source_key)||item->'identity');
 END LOOP;
 RETURN QUERY SELECT n,false;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb) TO ozzyl_auth_control_writer;

-- Bounded admin-only audit reader. Publication rows are immutable.
CREATE FUNCTION public.platform_medicine_price_history(p_actor uuid,p_hash text,p_publication uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE result jsonb; total integer;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_HISTORY_PAGE' USING ERRCODE='22023'; END IF;
 IF p_publication IS NULL THEN
  SELECT count(*)::integer INTO total FROM public.medicine_reference_price_publications;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.recorded_at DESC,r.id DESC),'[]'::jsonb) INTO result FROM (
   SELECT id,actor_id,input_sha256,preview_sha256,evidence_reference,proposed_count,changed_count,recorded_at
   FROM public.medicine_reference_price_publications ORDER BY recorded_at DESC,id DESC OFFSET p_offset LIMIT p_limit
  ) r;
 ELSE
  SELECT count(*)::integer INTO total FROM public.medicine_reference_price_revisions WHERE publication_id=p_publication;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.reference_id),'[]'::jsonb) INTO result FROM (
   SELECT v.reference_id,v.reference_snapshot->>'source' AS source,v.reference_snapshot->>'source_key' AS source_key,
    v.reference_snapshot->>'brand_name' AS brand_name,v.reference_snapshot->>'generic_name' AS generic_name,
    v.reference_snapshot->>'strength' AS strength,v.reference_snapshot->>'dosage_form' AS dosage_form,
    v.reference_snapshot->>'manufacturer' AS manufacturer,v.reference_snapshot->>'pack_size' AS pack_size,
    v.previous_mrp_minor::text AS previous_mrp_minor,v.new_mrp_minor::text AS new_mrp_minor
   FROM public.medicine_reference_price_revisions v
   WHERE v.publication_id=p_publication ORDER BY v.reference_id OFFSET p_offset LIMIT p_limit
  ) r;
 END IF;
 RETURN jsonb_build_object('items',result,'total',total,'offset',p_offset,'limit',p_limit);
END $fn$;
REVOKE ALL ON FUNCTION public.platform_medicine_price_history(uuid,text,uuid,integer,integer) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_medicine_price_history(uuid,text,uuid,integer,integer) TO ozzyl_auth_control_writer;
),
 reference_snapshot jsonb NOT NULL CHECK(jsonb_typeof(reference_snapshot)='object'),
 PRIMARY KEY(publication_id,reference_id),
 CHECK(previous_mrp_minor IS DISTINCT FROM new_mrp_minor)
);
CREATE INDEX medicine_reference_price_revision_lookup
 ON public.medicine_reference_price_revisions(reference_id,publication_id);
CREATE FUNCTION public.medicine_reference_price_history_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
 BEGIN RAISE EXCEPTION 'MEDICINE_PRICE_HISTORY_IMMUTABLE' USING ERRCODE='23514'; END;
 $$;
CREATE TRIGGER medicine_reference_price_publication_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_publications FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
CREATE TRIGGER medicine_reference_price_revision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_revisions FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
REVOKE ALL ON public.medicine_reference_price_publications,public.medicine_reference_price_revisions FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer;
REVOKE ALL ON FUNCTION public.medicine_reference_price_history_immutable() FROM PUBLIC,ozzyl_app;
ALTER TABLE public.medicine_reference_catalog FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_publications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_reference_price_revisions FORCE ROW LEVEL SECURITY;
DO $owner$
BEGIN
 EXECUTE format('CREATE POLICY medicine_reference_owner ON public.medicine_reference_catalog TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY medicine_price_publications_owner ON public.medicine_reference_price_publications TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY medicine_price_revisions_owner ON public.medicine_reference_price_revisions TO %I USING (true) WITH CHECK (true)',current_user);
END $owner$;
-- Runtime publisher is intentionally not the migration owner. Reuse the existing
-- transaction-locked verified platform-admin session boundary from SQL279.
CREATE FUNCTION public.platform_medicine_price_preview_rows(p_actor uuid,p_hash text,p_keys jsonb)
RETURNS TABLE(id uuid,source text,source_key text,brand_name text,generic_name text,strength text,dosage_form text,manufacturer text,pack_size text,mrp_minor text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_keys IS NULL OR jsonb_typeof(p_keys)<>'array' OR jsonb_array_length(p_keys) NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_KEYS' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT c.id,c.source,c.source_key,c.brand_name,c.generic_name,c.strength,c.dosage_form,c.manufacturer,c.pack_size,c.mrp_minor::text
 FROM public.medicine_reference_catalog c
 JOIN jsonb_to_recordset(p_keys) AS k(source text,source_key text)
 ON c.source=k.source AND c.source_key=k.source_key ORDER BY c.source,c.source_key;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_medicine_price_preview_rows(uuid,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_medicine_price_preview_rows(uuid,text,jsonb) TO ozzyl_auth_control_writer;
CREATE FUNCTION public.platform_publish_medicine_prices(
 p_actor uuid,p_hash text,p_id uuid,p_input text,p_preview text,p_evidence text,p_rows jsonb
) RETURNS TABLE(changed_count integer,replayed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE previous public.medicine_reference_price_publications%ROWTYPE;
 item jsonb; c public.medicine_reference_catalog%ROWTYPE; n integer:=0;
 row_count integer; next_price bigint; old_price bigint;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_input IS NULL OR p_input !~ '^[0-9a-f]{64}$' OR p_preview IS NULL OR p_preview !~ '^[0-9a-f]{64}$'
  OR p_evidence IS NULL OR p_evidence<>btrim(p_evidence) OR length(p_evidence) NOT BETWEEN 8 AND 240
  OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_PUBLICATION' USING ERRCODE='22023'; END IF;
 row_count:=jsonb_array_length(p_rows);
 PERFORM pg_advisory_xact_lock(hashtextextended('medicine_reference_price_publication_v1',0));
 SELECT * INTO previous FROM public.medicine_reference_price_publications WHERE id=p_id;
 IF FOUND THEN
  IF previous.actor_id<>p_actor OR previous.input_sha256<>p_input OR previous.preview_sha256<>p_preview OR previous.evidence_reference<>p_evidence OR previous.requested_rows<>p_rows THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_REQUEST_CONFLICT' USING ERRCODE='23505'; END IF;
  IF (SELECT count(*) FROM public.medicine_reference_price_revisions WHERE publication_id=p_id)<>previous.changed_count THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_HISTORY_INTEGRITY' USING ERRCODE='23514'; END IF;
  RETURN QUERY SELECT previous.changed_count,true; RETURN;
 END IF;
 IF (SELECT count(DISTINCT jsonb_build_array(value->'source',value->'source_key')) FROM jsonb_array_elements(p_rows))<>row_count THEN
  RAISE EXCEPTION 'DUPLICATE_MEDICINE_PRICE_KEY' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) ORDER BY value->>'source',value->>'source_key' LOOP
  IF jsonb_typeof(item)<>'object' OR NOT item ?& ARRAY['source','source_key','identity','previous_mrp_minor','proposed_mrp_minor','status','expected_reference_digest']
   OR (item-ARRAY['source','source_key','identity','previous_mrp_minor','proposed_mrp_minor','status','expected_reference_digest'])<>'{}'::jsonb
   OR coalesce(item->>'status','') NOT IN ('UNCHANGED','PRICE_CHANGED','NEW_REFERENCE_PRICE')
   OR coalesce(item->>'expected_reference_digest','') !~ '^[0-9a-f]{64}$'
   OR jsonb_typeof(item->'proposed_mrp_minor') IS DISTINCT FROM 'string'
   OR coalesce(item->>'proposed_mrp_minor','') !~ '^[1-9][0-9]{0,10}$'
   OR (item->>'proposed_mrp_minor')::bigint>10000000000
   OR (item->'previous_mrp_minor'<>'null'::jsonb AND
    (jsonb_typeof(item->'previous_mrp_minor') IS DISTINCT FROM 'string' OR coalesce(item->>'previous_mrp_minor','') !~ '^(0|[1-9][0-9]{0,10})$'))
  THEN RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_ROW' USING ERRCODE='22023'; END IF;
  SELECT * INTO c FROM public.medicine_reference_catalog WHERE source=item->>'source' AND source_key=item->>'source_key' FOR UPDATE;
  IF NOT FOUND OR item->'identity' IS DISTINCT FROM jsonb_build_object('brand_name',c.brand_name,'generic_name',c.generic_name,'strength',c.strength,'dosage_form',c.dosage_form,'manufacturer',c.manufacturer,'pack_size',c.pack_size)
   OR c.mrp_minor IS DISTINCT FROM (item->>'previous_mrp_minor')::bigint THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_STALE_REFERENCE' USING ERRCODE='40001'; END IF;
  next_price:=(item->>'proposed_mrp_minor')::bigint;
  IF (item->>'status') IS DISTINCT FROM (CASE WHEN c.mrp_minor=next_price THEN 'UNCHANGED' WHEN c.mrp_minor IS NULL THEN 'NEW_REFERENCE_PRICE' ELSE 'PRICE_CHANGED' END) THEN
   RAISE EXCEPTION 'MEDICINE_PRICE_INVALID_STATUS' USING ERRCODE='22023'; END IF;
  IF c.mrp_minor IS DISTINCT FROM next_price THEN n:=n+1; END IF;
 END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'MEDICINE_PRICE_NO_CHANGES' USING ERRCODE='22023'; END IF;
 INSERT INTO public.medicine_reference_price_publications(id,input_sha256,preview_sha256,evidence_reference,actor_id,requested_rows,proposed_count,changed_count)
 VALUES(p_id,p_input,p_preview,p_evidence,p_actor,p_rows,row_count,n);
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) WHERE value->>'status'<>'UNCHANGED' LOOP
  SELECT * INTO c FROM public.medicine_reference_catalog WHERE source=item->>'source' AND source_key=item->>'source_key';
  next_price:=(item->>'proposed_mrp_minor')::bigint; old_price:=c.mrp_minor;
  UPDATE public.medicine_reference_catalog SET mrp_minor=next_price,updated_at=clock_timestamp() WHERE id=c.id;
  INSERT INTO public.medicine_reference_price_revisions(publication_id,reference_id,previous_mrp_minor,new_mrp_minor,reference_digest)
  VALUES(p_id,c.id,old_price,next_price,item->>'expected_reference_digest');
 END LOOP;
 RETURN QUERY SELECT n,false;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb) TO ozzyl_auth_control_writer;

-- Bounded admin-only audit reader. Publication rows are immutable.
CREATE FUNCTION public.platform_medicine_price_history(p_actor uuid,p_hash text,p_publication uuid,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE result jsonb; total integer;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash) THEN
  RAISE EXCEPTION 'MEDICINE_PRICE_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'INVALID_MEDICINE_PRICE_HISTORY_PAGE' USING ERRCODE='22023'; END IF;
 IF p_publication IS NULL THEN
  SELECT count(*)::integer INTO total FROM public.medicine_reference_price_publications;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.recorded_at DESC,r.id DESC),'[]'::jsonb) INTO result FROM (
   SELECT id,actor_id,input_sha256,preview_sha256,evidence_reference,proposed_count,changed_count,recorded_at
   FROM public.medicine_reference_price_publications ORDER BY recorded_at DESC,id DESC OFFSET p_offset LIMIT p_limit
  ) r;
 ELSE
  SELECT count(*)::integer INTO total FROM public.medicine_reference_price_revisions WHERE publication_id=p_publication;
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.reference_id),'[]'::jsonb) INTO result FROM (
   SELECT v.reference_id,c.source,c.source_key,c.brand_name,c.generic_name,c.strength,c.dosage_form,c.manufacturer,c.pack_size,
    v.previous_mrp_minor::text AS previous_mrp_minor,v.new_mrp_minor::text AS new_mrp_minor
   FROM public.medicine_reference_price_revisions v JOIN public.medicine_reference_catalog c ON c.id=v.reference_id
   WHERE v.publication_id=p_publication ORDER BY v.reference_id OFFSET p_offset LIMIT p_limit
  ) r;
 END IF;
 RETURN jsonb_build_object('items',result,'total',total,'offset',p_offset,'limit',p_limit);
END $fn$;
REVOKE ALL ON FUNCTION public.platform_medicine_price_history(uuid,text,uuid,integer,integer) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_medicine_price_history(uuid,text,uuid,integer,integer) TO ozzyl_auth_control_writer;
