-- QA-only forward proposal: take original pharmacy conservation triggers off the
-- installation superuser. No posting authority, new ledger or app grant.
DO $role$
DECLARE r record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_pharmacy_verifier') THEN
  CREATE ROLE ozzyl_g16_pharmacy_verifier NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 SELECT * INTO r FROM pg_roles WHERE rolname='ozzyl_g16_pharmacy_verifier';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE')
 THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_ROLE_UNSAFE' USING ERRCODE='42501'; END IF;
END $role$;

GRANT USAGE ON SCHEMA public TO ozzyl_g16_pharmacy_verifier;
-- Exact event readers require table-level SELECT for xmin and/or original ev.*.
GRANT SELECT ON public.branch_transfer_events, public.g16_pharmacy_transfer_lot_receipts, public.stock_movements, public.pharmacy_batch_events, public.location_stock_events, public.g16_pharmacy_lot_location TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,mode) ON public.g16_shop_authority TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,product_id) ON public.pharmacy_product_controls TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,product_id,purchase_receipt_line_id,saleable_pieces,quarantined_pieces) ON public.pharmacy_batches TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,product_id,receipt_id,received_base_units,stock_before,stock_after) ON public.purchase_receipt_lines TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,received_by) ON public.purchase_receipts TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,name) ON public.inventory_locations TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,product_id,location_id,physical_base,reserved_base) ON public.location_stock TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,transfer_id,product_id,unit_code_snapshot,dispatched_base,accepted_base,quarantined_base,lost_base,returned_base,return_received_base) ON public.branch_transfer_lines TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,source_location_id,destination_location_id) ON public.branch_transfers TO ozzyl_g16_pharmacy_verifier;
GRANT SELECT(shop_id,id,reserved_pieces,stock_on_hand) ON public.catalog_products TO ozzyl_g16_pharmacy_verifier;

GRANT EXECUTE ON FUNCTION public.g16_pharmacy_transfer_lanes(uuid,uuid) TO ozzyl_g16_pharmacy_verifier;
ALTER FUNCTION public.g16_pharmacy_verify_product(uuid,uuid) OWNER TO ozzyl_g16_pharmacy_verifier;
ALTER FUNCTION public.g16_pharmacy_location_guard() OWNER TO ozzyl_g16_pharmacy_verifier;
ALTER FUNCTION public.g16_pharmacy_location_complete() OWNER TO ozzyl_g16_pharmacy_verifier;
ALTER FUNCTION public.g16_pharmacy_verify_transfer_event() OWNER TO ozzyl_g16_pharmacy_verifier;

-- Reject any existing role's excess relation privilege, including implicit grants.
-- Every base relation is FORCE RLS; no caller gains verifier membership.
DO $acl$
DECLARE r record; expected text[]; actual text[]; table_read boolean;
BEGIN
 FOR r IN SELECT c.oid,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
  JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN('r','p','v','m','f')
 LOOP
  IF has_table_privilege('ozzyl_g16_pharmacy_verifier',r.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege('ozzyl_g16_pharmacy_verifier',r.oid,'INSERT,UPDATE,REFERENCES')
  THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_DML_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
  table_read:=r.relname IN('branch_transfer_events','g16_pharmacy_transfer_lot_receipts','stock_movements','pharmacy_batch_events','location_stock_events','g16_pharmacy_lot_location');
  IF has_table_privilege('ozzyl_g16_pharmacy_verifier',r.oid,'SELECT') IS DISTINCT FROM table_read
  THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_TABLE_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
  IF table_read AND r.relkind IN('r','p') AND NOT(r.relrowsecurity AND r.relforcerowsecurity)
  THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_RLS_REQUIRED %',r.relname USING ERRCODE='42501'; END IF;
  IF NOT table_read THEN
   expected:=CASE r.relname
    WHEN 'g16_shop_authority' THEN ARRAY['mode','shop_id']
    WHEN 'pharmacy_product_controls' THEN ARRAY['product_id','shop_id']
    WHEN 'pharmacy_batches' THEN ARRAY['id','product_id','purchase_receipt_line_id','quarantined_pieces','saleable_pieces','shop_id']
    WHEN 'purchase_receipt_lines' THEN ARRAY['id','product_id','receipt_id','received_base_units','shop_id','stock_after','stock_before']
    WHEN 'purchase_receipts' THEN ARRAY['id','received_by','shop_id']
    WHEN 'inventory_locations' THEN ARRAY['id','name','shop_id']
    WHEN 'location_stock' THEN ARRAY['location_id','physical_base','product_id','reserved_base','shop_id']
    WHEN 'branch_transfer_lines' THEN ARRAY['accepted_base','dispatched_base','id','lost_base','product_id','quarantined_base','return_received_base','returned_base','shop_id','transfer_id','unit_code_snapshot']
    WHEN 'branch_transfers' THEN ARRAY['destination_location_id','id','shop_id','source_location_id']
    WHEN 'catalog_products' THEN ARRAY['id','reserved_pieces','shop_id','stock_on_hand']
    ELSE ARRAY[]::text[] END;
   SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),ARRAY[]::text[]) INTO actual
    FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped
     AND has_column_privilege('ozzyl_g16_pharmacy_verifier',r.oid,a.attnum,'SELECT');
   IF actual IS DISTINCT FROM expected
   THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_COLUMN_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
   IF cardinality(expected)>0 AND NOT(r.relrowsecurity AND r.relforcerowsecurity)
   THEN RAISE EXCEPTION 'G16_PHARMACY_VERIFIER_RLS_REQUIRED %',r.relname USING ERRCODE='42501'; END IF;
  END IF;
 END LOOP;
END $acl$;
