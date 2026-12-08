-- COM-02 Public Dealer inquiry ingress: schema-only default OFF.
-- The public POS login, authenticated Dealer login and Admin login NEVER gain
-- raw contact PII access or EXECUTE on this function. A separate restricted
-- LOGIN must be provisioned externally (no secrets created by this migration).
DO $role$
DECLARE existing record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_dealer_public_ingress') THEN
  CREATE ROLE ozzyl_dealer_public_ingress NOLOGIN NOINHERIT
   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication
 INTO existing FROM pg_roles WHERE rolname='ozzyl_dealer_public_ingress';
 IF existing.rolcanlogin OR existing.rolsuper OR existing.rolbypassrls OR
    existing.rolcreaterole OR existing.rolcreatedb OR existing.rolreplication
 THEN RAISE EXCEPTION 'UNSAFE_DEALER_PUBLIC_INGRESS_ROLE' USING ERRCODE='42501'; END IF;
 IF pg_has_role('ozzyl_app','ozzyl_dealer_public_ingress','MEMBER') OR
    pg_has_role('ozzyl_dealer_platform','ozzyl_dealer_public_ingress','MEMBER') OR
    pg_has_role('ozzyl_auth_control_writer','ozzyl_dealer_public_ingress','MEMBER')
 THEN RAISE EXCEPTION 'UNSAFE_INGRESS_ROLE_MEMBERSHIP' USING ERRCODE='42501'; END IF;
END $role$;

CREATE TABLE public.dealer_public_inquiry_rate_buckets (
 fingerprint char(64) NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 period_start timestamptz NOT NULL,
 attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 100),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(fingerprint,period_start)
);
REVOKE ALL ON public.dealer_public_inquiry_rate_buckets
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_control_writer,ozzyl_dealer_public_ingress;
ALTER TABLE public.dealer_public_inquiry_rate_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealer_public_inquiry_rate_buckets FORCE ROW LEVEL SECURITY;
DO $policy$
BEGIN
 EXECUTE format('CREATE POLICY public_inquiry_bucket_owner ON public.dealer_public_inquiry_rate_buckets TO %I USING (true) WITH CHECK (true)',current_user);
END $policy$;

-- SECURITY DEFINER operates as migration owner; session_user is used to
-- verify the ACTUAL externally provisioned restricted ingress login. Input
-- HMAC values are created only in the application with a runtime-only secret.
CREATE FUNCTION public.dealer_public_submit_inquiry(
 p_request_hash char(64),p_body_hash char(64),
 p_contact_hash char(64),p_network_hash char(64),
 p_name text,p_phone text,p_area text,p_business text,p_email text,
 p_message text,p_privacy_version text,p_marketing boolean,p_retention_days integer
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $submit$
DECLARE older record; application_id uuid; receipt_id uuid;
 rate_key char(64); rate_start timestamptz; allowed integer;
BEGIN
 IF session_user IN ('ozzyl_app','ozzyl_owner','ozzyl_dealer_platform',
                     'ozzyl_auth_control_writer','ozzyl_dealer_public_ingress')
    OR NOT pg_has_role(session_user,'ozzyl_dealer_public_ingress','USAGE')
    OR NOT EXISTS (
      SELECT 1 FROM pg_roles r
      WHERE r.rolname=session_user AND r.rolcanlogin
        AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
    )
 THEN RAISE EXCEPTION 'DEALER_PUBLIC_INGRESS_DENIED' USING ERRCODE='42501'; END IF;
 IF p_request_hash IS NULL OR p_request_hash !~ '^[a-f0-9]{64}$'
    OR p_body_hash IS NULL OR p_body_hash !~ '^[a-f0-9]{64}$'
    OR p_contact_hash IS NULL OR p_contact_hash !~ '^[a-f0-9]{64}$'
    OR p_network_hash IS NULL OR p_network_hash !~ '^[a-f0-9]{64}$'
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 100
    OR p_phone IS NULL OR p_phone !~ '^\+8801[3-9][0-9]{8}$'
    OR p_area IS NULL OR length(btrim(p_area)) NOT BETWEEN 2 AND 160
    OR (p_business IS NOT NULL AND length(p_business)>120)
    OR (p_email IS NOT NULL AND length(p_email)>254)
    OR (p_message IS NOT NULL AND length(p_message)>1000)
    OR p_privacy_version IS DISTINCT FROM 'dealer-inquiry-v1-2026-11-07'
    OR p_marketing IS NULL OR p_retention_days IS NULL
    OR p_retention_days NOT BETWEEN 1 AND 365
 THEN RAISE EXCEPTION 'INVALID_DEALER_PUBLIC_INQUIRY' USING ERRCODE='22023'; END IF;
 -- Exact request replay returns original immutable receipt, even across
 -- policy/version changes; changed body with reused key is a conflict.
 PERFORM pg_advisory_xact_lock(hashtextextended('dealer-inquiry-key:'||p_request_hash::text,0));
 SELECT r.id,r.request_hash INTO older
 FROM public.dealer_application_receipts r WHERE r.request_key_hash=p_request_hash;
 IF FOUND THEN
  IF older.request_hash<>p_body_hash
  THEN RAISE EXCEPTION 'DEALER_PUBLIC_IDEMPOTENCY_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN older.id;
 END IF;
 -- Distributed, transactionally atomic per-network 4/hour and per-contact
 -- 2/day quotas; normalized HMACs only. Even when HTTP workers differ these
 -- counters cannot race past their limit. No untrusted IP/phone in bucket keys.
 FOR rate_key,rate_start,allowed IN
  SELECT p_network_hash,date_trunc('hour',clock_timestamp()),4
  UNION ALL
  SELECT p_contact_hash,date_trunc('day',clock_timestamp()),2
 LOOP
  INSERT INTO public.dealer_public_inquiry_rate_buckets
    (fingerprint,period_start,attempts,expires_at)
  VALUES(rate_key,rate_start,1,rate_start+interval '2 days')
  ON CONFLICT (fingerprint,period_start) DO UPDATE SET
    attempts=public.dealer_public_inquiry_rate_buckets.attempts+1
  WHERE public.dealer_public_inquiry_rate_buckets.attempts<allowed;
  IF NOT FOUND
  THEN RAISE EXCEPTION 'DEALER_INQUIRY_RATE_LIMITED' USING ERRCODE='53300'; END IF;
 END LOOP;

 INSERT INTO public.dealer_applications(
   contact_fingerprint,name,phone,preferred_area,business_name,email,
   message,privacy_version,marketing_consent,purge_after
 ) VALUES(
   p_contact_hash,btrim(p_name),p_phone,btrim(p_area),p_business,p_email,
   p_message,p_privacy_version,p_marketing,
   clock_timestamp()+p_retention_days*interval '1 day'
 ) ON CONFLICT (contact_fingerprint) DO NOTHING RETURNING id INTO application_id;
 IF application_id IS NULL THEN
   SELECT a.id INTO application_id FROM public.dealer_applications a
   WHERE a.contact_fingerprint=p_contact_hash;
 END IF;
 IF application_id IS NULL
 THEN RAISE EXCEPTION 'DEALER_INQUIRY_SAVE_UNAVAILABLE' USING ERRCODE='40001'; END IF;
 -- No applicant identity or contact existence is included in response.
 receipt_id=gen_random_uuid();
 INSERT INTO public.dealer_application_receipts(
   id,application_id,request_key_hash,request_hash,privacy_version,
   marketing_consent,purge_after
 ) VALUES(
   receipt_id,application_id,p_request_hash,p_body_hash,p_privacy_version,
   p_marketing,clock_timestamp()+p_retention_days*interval '1 day'
 );
 RETURN receipt_id;
END $submit$;
REVOKE ALL ON FUNCTION public.dealer_public_submit_inquiry(
 char,char,char,char,text,text,text,text,text,text,text,boolean,integer
) FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_control_writer;
GRANT USAGE ON SCHEMA public TO ozzyl_dealer_public_ingress;
GRANT EXECUTE ON FUNCTION public.dealer_public_submit_inquiry(
 char,char,char,char,text,text,text,text,text,text,text,boolean,integer
) TO ozzyl_dealer_public_ingress;
