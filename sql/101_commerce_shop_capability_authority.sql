-- A00 101: shop-scoped, audited optional commerce feature enrollment.
-- Source candidate ONLY until every installed migration ledger has been reviewed.
-- No upgrade script may rewrite any applied 001..100 SQL. No live provider enabled.
DO $roles$
DECLARE r record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_commerce_capability_writer') THEN
   CREATE ROLE ozzyl_commerce_capability_writer NOLOGIN NOINHERIT
     NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 SELECT rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,
   rolreplication,rolbypassrls INTO r
   FROM pg_roles WHERE rolname='ozzyl_commerce_capability_writer';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreatedb OR
    r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR
    pg_has_role('ozzyl_app','ozzyl_commerce_capability_writer','MEMBER') THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_WRITER_ROLE_UNSAFE' USING ERRCODE='42501';
 END IF;
END $roles$;

CREATE TABLE commerce_shop_capabilities (
 shop_id UUID NOT NULL REFERENCES shops(id),
 capability TEXT NOT NULL CHECK(capability IN
   ('INSTALLMENTS','SERIAL_TRACKING','WARRANTY','DIGITAL_INVOICE','TRANSACTIONAL_SMS')),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 version BIGINT NOT NULL CHECK(version>=1),
 changed_by UUID NOT NULL REFERENCES users(id),
 change_reason TEXT NOT NULL CHECK(length(btrim(change_reason)) BETWEEN 8 AND 300),
 changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,capability)
);
CREATE TABLE commerce_capability_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL REFERENCES shops(id),
 capability TEXT NOT NULL CHECK(capability IN
   ('INSTALLMENTS','SERIAL_TRACKING','WARRANTY','DIGITAL_INVOICE','TRANSACTIONAL_SMS')),
 version BIGINT NOT NULL CHECK(version>=1),
 enabled BOOLEAN NOT NULL,
 actor_id UUID NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,capability,version)
);
CREATE TABLE commerce_capability_commands (
 shop_id UUID NOT NULL REFERENCES shops(id),
 idem_key TEXT NOT NULL CHECK(idem_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 input_hash TEXT NOT NULL CHECK(length(input_hash)=32),
 result JSONB NOT NULL CHECK(jsonb_typeof(result)='object'),
 actor_id UUID NOT NULL REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,idem_key)
);

DO $scope$
DECLARE obj TEXT;
BEGIN
 FOREACH obj IN ARRAY ARRAY['commerce_shop_capabilities',
   'commerce_capability_events','commerce_capability_commands'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',obj);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',obj);
   EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING
     (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)
     WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
     obj||'_shop_scope',obj);
   EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app,ozzyl_commerce_capability_writer',obj);
 END LOOP;
END $scope$;

GRANT USAGE ON SCHEMA public TO ozzyl_commerce_capability_writer;
GRANT SELECT ON commerce_shop_capabilities,commerce_capability_events TO ozzyl_app;
-- An RLS-scoped locking read cannot rely on direct SELECT FOR SHARE: PG also
-- requires UPDATE privilege for that clause, which must NEVER be granted to
-- generic ozzyl_app. Instead expose a narrowly scoped, read-only function
-- with the table owner's row lock inside the caller's existing transaction.
CREATE FUNCTION commerce_shop_capability_active(p_shop UUID,p_capability TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $read$
DECLARE found_row BOOLEAN;
BEGIN
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
    OR p_capability IS NULL OR p_capability NOT IN
    ('INSTALLMENTS','SERIAL_TRACKING','WARRANTY','DIGITAL_INVOICE','TRANSACTIONAL_SMS')
 THEN
   RETURN false;
 END IF;
 SELECT EXISTS(SELECT 1 FROM commerce_shop_capabilities
   WHERE shop_id=p_shop AND capability=p_capability AND enabled=true
   FOR SHARE) INTO found_row;
 RETURN COALESCE(found_row,false);
END $read$;
REVOKE ALL ON FUNCTION commerce_shop_capability_active(UUID,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION commerce_shop_capability_active(UUID,TEXT)
 TO ozzyl_app;
-- The dedicated role gets no table writes, nor raw access to sessions/memberships/shops.
-- Its sole mutating authority is the tightly checked SECURITY DEFINER command.
CREATE FUNCTION commerce_set_shop_capability(
 p_shop UUID,p_actor UUID,p_capability TEXT,p_enabled BOOLEAN,
 p_expected_version BIGINT,p_key TEXT,p_reason TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public
AS $command$
DECLARE previous commerce_shop_capabilities%ROWTYPE;
 existing commerce_capability_commands%ROWTYPE;
 answer JSONB; fingerprint TEXT;
BEGIN
 IF session_user IN ('ozzyl_app','ozzyl_owner') OR
    NOT pg_has_role(session_user,'ozzyl_commerce_capability_writer','MEMBER') OR
    EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND
      (rolsuper OR rolbypassrls OR rolcreaterole)) THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_RESTRICTED_LOGIN_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_capability IS NULL OR p_capability NOT IN
   ('INSTALLMENTS','SERIAL_TRACKING','WARRANTY','DIGITAL_INVOICE','TRANSACTIONAL_SMS') OR
    p_enabled IS NULL OR p_expected_version IS NULL OR p_expected_version<0 OR
    p_expected_version>1000000000 OR
    p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_INVALID_COMMAND' USING ERRCODE='22023';
 END IF;
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_SHOP_MISMATCH' USING ERRCODE='42501';
 END IF;
 -- Serialize the entire shop opt-in sequence before reading idempotency/version.
 PERFORM 1 FROM shops s WHERE s.id=p_shop FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_SHOP_MISSING' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM memberships m JOIN shops s ON s.id=m.shop_id
   WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER'
     AND m.active=true AND m.invite_revoked_at IS NULL
     AND s.subscription_disabled_at IS NULL
     AND (s.subscription_mode='ONGOING' OR s.active_until>now())
   FOR SHARE OF m;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_OWNER_REQUIRED' USING ERRCODE='42501';
 END IF;
 fingerprint:=md5(p_shop::text||':'||p_actor::text||':'||p_capability||':'||
      p_enabled::text||':'||p_expected_version::text||':'||btrim(p_reason));
 SELECT * INTO existing FROM commerce_capability_commands
   WHERE shop_id=p_shop AND idem_key=p_key FOR UPDATE;
 IF FOUND THEN
   IF existing.input_hash<>fingerprint OR existing.actor_id<>p_actor THEN
     RAISE EXCEPTION 'COMMERCE_CAPABILITY_IDEMPOTENCY_CONFLICT' USING ERRCODE='23505';
   END IF;
   RETURN existing.result||'{"replayed":true}'::jsonb;
 END IF;
 -- Provider/consent approval cannot be granted by an owner setting alone.
 IF p_capability='TRANSACTIONAL_SMS' AND p_enabled THEN
   RAISE EXCEPTION 'COMMERCE_SMS_PROVIDER_NOT_CERTIFIED' USING ERRCODE='42501';
 END IF;
 -- Legacy warranty claims are contractual obligations and remain available.
 -- The optional WARRANTY shop module cannot pretend to control those claims
 -- until its NEW-policy writer is independently migrated and certified.
 IF p_capability='WARRANTY' AND p_enabled THEN
   RAISE EXCEPTION 'COMMERCE_WARRANTY_RUNTIME_NOT_CERTIFIED' USING ERRCODE='42501';
 END IF;
 SELECT * INTO previous FROM commerce_shop_capabilities
   WHERE shop_id=p_shop AND capability=p_capability FOR UPDATE;
 IF FOUND THEN
   IF previous.version<>p_expected_version THEN
     RAISE EXCEPTION 'COMMERCE_CAPABILITY_STALE_VERSION' USING ERRCODE='40001';
   END IF;
   IF previous.enabled<>p_enabled THEN
     UPDATE commerce_shop_capabilities
       SET enabled=p_enabled,version=previous.version+1,
        changed_by=p_actor,change_reason=btrim(p_reason),changed_at=clock_timestamp()
       WHERE shop_id=p_shop AND capability=p_capability;
     INSERT INTO commerce_capability_events(shop_id,capability,version,enabled,actor_id,reason)
       VALUES(p_shop,p_capability,previous.version+1,p_enabled,p_actor,btrim(p_reason));
     previous.version:=previous.version+1;
   END IF;
 ELSE
   IF p_expected_version<>0 THEN
     RAISE EXCEPTION 'COMMERCE_CAPABILITY_STALE_VERSION' USING ERRCODE='40001';
   END IF;
   INSERT INTO commerce_shop_capabilities
       (shop_id,capability,enabled,version,changed_by,change_reason)
     VALUES(p_shop,p_capability,p_enabled,1,p_actor,btrim(p_reason));
   INSERT INTO commerce_capability_events(shop_id,capability,version,enabled,actor_id,reason)
     VALUES(p_shop,p_capability,1,p_enabled,p_actor,btrim(p_reason));
   previous.version:=1;
 END IF;
 answer:=jsonb_build_object('capability',p_capability,'enabled',p_enabled,
   'version',previous.version,'replayed',false);
 INSERT INTO commerce_capability_commands(shop_id,idem_key,input_hash,result,actor_id)
 VALUES(p_shop,p_key,fingerprint,answer,p_actor);
 RETURN answer;
END $command$;

REVOKE ALL ON FUNCTION commerce_set_shop_capability(UUID,UUID,TEXT,BOOLEAN,BIGINT,TEXT,TEXT)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION commerce_set_shop_capability(UUID,UUID,TEXT,BOOLEAN,BIGINT,TEXT,TEXT)
 TO ozzyl_commerce_capability_writer;

CREATE FUNCTION commerce_capability_history_immutable() RETURNS trigger
LANGUAGE plpgsql AS $immutable$
BEGIN
 RAISE EXCEPTION 'COMMERCE_CAPABILITY_HISTORY_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
CREATE TRIGGER commerce_capability_events_immutable
 BEFORE UPDATE OR DELETE ON commerce_capability_events
 FOR EACH ROW EXECUTE FUNCTION commerce_capability_history_immutable();
CREATE TRIGGER commerce_capability_commands_immutable
 BEFORE UPDATE OR DELETE ON commerce_capability_commands
 FOR EACH ROW EXECUTE FUNCTION commerce_capability_history_immutable();
REVOKE ALL ON FUNCTION commerce_capability_history_immutable() FROM PUBLIC,ozzyl_app;

DO $grantcheck$
BEGIN
 IF has_function_privilege('ozzyl_app',
   'public.commerce_set_shop_capability(uuid,uuid,text,boolean,bigint,text,text)','EXECUTE') OR
   has_table_privilege('ozzyl_app','public.commerce_shop_capabilities','UPDATE') OR
   has_table_privilege('ozzyl_app','public.commerce_capability_events','INSERT') OR
   has_table_privilege('ozzyl_commerce_capability_writer','public.memberships','SELECT') THEN
   RAISE EXCEPTION 'COMMERCE_CAPABILITY_UNSAFE_GRANTS' USING ERRCODE='42501';
 END IF;
END $grantcheck$;
