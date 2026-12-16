-- G16/REST-09K: minimal source-location custody read for safe location closure.
-- Forward-only, no merchant activation, stock posting, finance change or
-- ordinary-app DML grants. The existing authorized G16 executor is NOLOGIN.
DO $g16_restaurant_custody_release$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname='restaurant_preparation_batches'
     AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
 ) THEN
   RAISE EXCEPTION 'G16_RESTAURANT_CUSTODY_FORCE_RLS_REQUIRED'
     USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM pg_policies p
   WHERE p.schemaname='public'
     AND p.tablename='restaurant_preparation_batches'
     AND 'public'=ANY(p.roles)
     AND p.cmd IN ('ALL','SELECT')
     AND position('app.shop_id' in p.qual)>0
 ) THEN
   RAISE EXCEPTION 'G16_RESTAURANT_CUSTODY_TENANT_POLICY_REQUIRED'
     USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM pg_constraint f
   WHERE f.contype='f'
     AND f.conrelid='public.restaurant_preparation_batches'::regclass
     AND f.confrelid='public.inventory_locations'::regclass
     AND pg_get_constraintdef(f.oid) LIKE
       'FOREIGN KEY (shop_id, source_location_id) REFERENCES inventory_locations(shop_id, id)%'
 ) THEN
   RAISE EXCEPTION 'G16_RESTAURANT_CUSTODY_LOCATION_FK_REQUIRED'
     USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS (
   SELECT 1 FROM pg_roles r
   WHERE r.rolname='ozzyl_g16_executor'
     AND NOT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
 ) THEN
   RAISE EXCEPTION 'G16_RESTAURANT_CUSTODY_EXECUTOR_ROLE_REQUIRED'
     USING ERRCODE='42501';
 END IF;
END $g16_restaurant_custody_release$;
-- The original restricted location closure scans all FK tables. Grant ONLY
-- the two source ID columns to identify historically consumed locations.
GRANT SELECT(shop_id,source_location_id)
 ON public.restaurant_preparation_batches TO ozzyl_g16_executor;
