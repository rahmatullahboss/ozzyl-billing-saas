-- OPS-01 / G07+G08: an Owner's independently audited shop preference.
-- Additive only. Never amend immutable 101, 068/069, or stock/finance writers.
-- A preference is never sufficient authorization: backend deployment flag and
-- per-shop operator allowlist remain mandatory.
DO $rolecheck$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_commerce_capability_writer'
     AND rolcanlogin=false AND rolinherit=false AND rolsuper=false
     AND rolbypassrls=false AND rolcreaterole=false AND rolcreatedb=false) OR
    pg_has_role('ozzyl_app','ozzyl_commerce_capability_writer','MEMBER') THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_WRITER_ROLE_UNSAFE' USING ERRCODE='42501';
 END IF;
END $rolecheck$;

CREATE TABLE inventory_shop_module_preferences(
 shop_id UUID NOT NULL REFERENCES shops(id),
 module TEXT NOT NULL CHECK(module IN ('G07','G08')),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 version BIGINT NOT NULL CHECK(version>=1 AND version<=1000000000),
 changed_by UUID NOT NULL REFERENCES users(id),
 change_reason TEXT NOT NULL CHECK(length(btrim(change_reason)) BETWEEN 8 AND 300),
 changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,module)
);
CREATE TABLE inventory_shop_module_events(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL REFERENCES shops(id),
 module TEXT NOT NULL CHECK(module IN ('G07','G08')),
 version BIGINT NOT NULL CHECK(version>=1 AND version<=1000000000),
 enabled BOOLEAN NOT NULL,
 actor_id UUID NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,module,version)
);
CREATE INDEX inventory_shop_module_events_latest
 ON inventory_shop_module_events(shop_id,recorded_at DESC,id DESC);
CREATE TABLE inventory_shop_module_commands(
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
 FOREACH obj IN ARRAY ARRAY[
   'inventory_shop_module_preferences','inventory_shop_module_events',
   'inventory_shop_module_commands'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',obj);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',obj);
  EXECUTE format(
    'CREATE POLICY %I ON %I FOR ALL USING
     (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)
     WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
    obj||'_shop_scope',obj);
  EXECUTE format(
    'REVOKE ALL ON %I FROM PUBLIC,ozzyl_app,ozzyl_commerce_capability_writer',obj);
 END LOOP;
END $scope$;
GRANT SELECT ON inventory_shop_module_preferences,inventory_shop_module_events TO ozzyl_app;
CREATE TRIGGER inventory_shop_module_events_immutable
 BEFORE UPDATE OR DELETE ON inventory_shop_module_events
 FOR EACH ROW EXECUTE FUNCTION commerce_capability_history_immutable();
CREATE TRIGGER inventory_shop_module_commands_immutable
 BEFORE UPDATE OR DELETE ON inventory_shop_module_commands
 FOR EACH ROW EXECUTE FUNCTION commerce_capability_history_immutable();

-- A lock is mandatory inside any stock- or variant-creating transaction:
-- an Owner revocation waits for that transaction and vice versa.
-- Ordinary shop reads use p_lock=false in their READ ONLY transactions.
CREATE FUNCTION inventory_shop_module_active(
 p_shop UUID,p_module TEXT,p_lock BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $read$
DECLARE active BOOLEAN;
BEGIN
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop OR
    p_module IS NULL OR p_module NOT IN ('G07','G08') THEN RETURN false; END IF;
 IF p_lock THEN
  SELECT enabled INTO active FROM inventory_shop_module_preferences
   WHERE shop_id=p_shop AND module=p_module FOR SHARE;
 ELSE
  SELECT enabled INTO active FROM inventory_shop_module_preferences
   WHERE shop_id=p_shop AND module=p_module;
 END IF;
 RETURN COALESCE(active,false);
END $read$;
REVOKE ALL ON FUNCTION inventory_shop_module_active(UUID,TEXT,BOOLEAN)
 FROM PUBLIC,ozzyl_commerce_capability_writer;
GRANT EXECUTE ON FUNCTION inventory_shop_module_active(UUID,TEXT,BOOLEAN) TO ozzyl_app;

-- Reuse restricted Commerce writer custody, not the generic app/owner login.
CREATE FUNCTION inventory_set_shop_module(
 p_shop UUID,p_actor UUID,p_module TEXT,p_enabled BOOLEAN,
 p_expected_version BIGINT,p_key TEXT,p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $command$
DECLARE previous inventory_shop_module_preferences%ROWTYPE;
 existing inventory_shop_module_commands%ROWTYPE;
 fingerprint TEXT; answer JSONB; next_version BIGINT;
BEGIN
 IF session_user IN ('ozzyl_app','ozzyl_owner') OR
    NOT pg_has_role(session_user,'ozzyl_commerce_capability_writer','MEMBER') OR
    EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND
      (rolsuper OR rolbypassrls OR rolcreaterole)) THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_RESTRICTED_LOGIN_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_module IS NULL OR p_module NOT IN ('G07','G08') OR p_enabled IS NULL OR
    p_expected_version IS NULL OR p_expected_version<0 OR
    p_expected_version>1000000000 OR
    p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_INVALID_COMMAND' USING ERRCODE='22023';
 END IF;
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_SHOP_MISMATCH' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM shops WHERE id=p_shop FOR UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_SHOP_MISSING' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM memberships m JOIN shops s ON s.id=m.shop_id
  WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER'
    AND m.active=true AND m.invite_revoked_at IS NULL
    AND s.subscription_disabled_at IS NULL
    AND (s.subscription_mode='ONGOING' OR s.active_until>now())
  FOR SHARE OF m;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_REQUIRED' USING ERRCODE='42501';
 END IF;
 fingerprint:=md5(p_shop::text||':'||p_actor::text||':'||p_module||':'||
    p_enabled::text||':'||p_expected_version::text||':'||btrim(p_reason));
 SELECT * INTO existing FROM inventory_shop_module_commands
  WHERE shop_id=p_shop AND idem_key=p_key FOR UPDATE;
 IF FOUND THEN
  IF existing.input_hash<>fingerprint OR existing.actor_id<>p_actor THEN
   RAISE EXCEPTION 'INVENTORY_OWNER_IDEMPOTENCY_CONFLICT' USING ERRCODE='23505';
  END IF;
  RETURN existing.result||'{"replayed":true}'::jsonb;
 END IF;
 SELECT * INTO previous FROM inventory_shop_module_preferences
  WHERE shop_id=p_shop AND module=p_module FOR UPDATE;
 IF FOUND THEN
  IF previous.version<>p_expected_version THEN
   RAISE EXCEPTION 'INVENTORY_OWNER_STALE_VERSION' USING ERRCODE='40001';
  END IF;
  next_version:=previous.version;
  IF previous.enabled<>p_enabled THEN
   next_version:=previous.version+1;
   UPDATE inventory_shop_module_preferences
    SET enabled=p_enabled,version=next_version,changed_by=p_actor,
      change_reason=btrim(p_reason),changed_at=clock_timestamp()
    WHERE shop_id=p_shop AND module=p_module;
   INSERT INTO inventory_shop_module_events(shop_id,module,version,enabled,actor_id,reason)
    VALUES(p_shop,p_module,next_version,p_enabled,p_actor,btrim(p_reason));
  END IF;
 ELSE
  IF p_expected_version<>0 THEN
   RAISE EXCEPTION 'INVENTORY_OWNER_STALE_VERSION' USING ERRCODE='40001';
  END IF;
  next_version:=1;
  INSERT INTO inventory_shop_module_preferences
   (shop_id,module,enabled,version,changed_by,change_reason)
   VALUES(p_shop,p_module,p_enabled,next_version,p_actor,btrim(p_reason));
  INSERT INTO inventory_shop_module_events(shop_id,module,version,enabled,actor_id,reason)
   VALUES(p_shop,p_module,next_version,p_enabled,p_actor,btrim(p_reason));
 END IF;
 answer:=jsonb_build_object('module',p_module,'enabled',p_enabled,
   'version',next_version,'replayed',false);
 INSERT INTO inventory_shop_module_commands(shop_id,idem_key,input_hash,result,actor_id)
  VALUES(p_shop,p_key,fingerprint,answer,p_actor);
 RETURN answer;
END $command$;
REVOKE ALL ON FUNCTION inventory_set_shop_module(UUID,UUID,TEXT,BOOLEAN,BIGINT,TEXT,TEXT)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION inventory_set_shop_module(UUID,UUID,TEXT,BOOLEAN,BIGINT,TEXT,TEXT)
 TO ozzyl_commerce_capability_writer;

DO $check$
BEGIN
 IF has_table_privilege('ozzyl_app','inventory_shop_module_preferences','UPDATE') OR
    has_table_privilege('ozzyl_app','inventory_shop_module_events','INSERT') OR
    has_table_privilege('ozzyl_commerce_capability_writer','memberships','SELECT') OR
    has_function_privilege('ozzyl_app',
      'inventory_set_shop_module(uuid,uuid,text,boolean,bigint,text,text)','EXECUTE') THEN
  RAISE EXCEPTION 'INVENTORY_OWNER_UNSAFE_GRANT' USING ERRCODE='42501';
 END IF;
END $check$;
