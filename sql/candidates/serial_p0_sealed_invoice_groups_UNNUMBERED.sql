-- Agent A: restricted exact invoice-group evidence, NOT ADMITTED.
-- Apply after original G16 sale/reservation, membership, sealed GRN, pack
-- operations and Agent B loose custody. No new stock balance or serial writer.
-- Until A00/B extend custody guards, this candidate remains fail-closed.
CREATE TABLE public.electronics_serial_pack_invoice_groups (
  shop_id uuid NOT NULL,
  invoice_line_id uuid NOT NULL,
  container_id uuid NOT NULL,
  product_id uuid NOT NULL,
  location_id uuid NOT NULL,
  receipt_line_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('BOX','CARTON')),
  selling_factor integer NOT NULL CHECK(selling_factor BETWEEN 1 AND 500),
  box_ids uuid[] NOT NULL CHECK(cardinality(box_ids)>0),
  unit_ids uuid[] NOT NULL CHECK(cardinality(unit_ids)=selling_factor),
  serial_keys text[] NOT NULL CHECK(cardinality(serial_keys)=selling_factor),
  batch_key text NOT NULL,
  expiry_date date,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  source_kind text NOT NULL CHECK(source_kind IN ('SALE','RESERVE')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,invoice_line_id,container_id),
  -- Reference stable container identity, not mutable future custody location.
  FOREIGN KEY(shop_id,container_id)
    REFERENCES public.electronics_serial_pack_containers(shop_id,id),
  FOREIGN KEY(shop_id,receipt_line_id,product_id)
    REFERENCES public.purchase_receipt_lines(shop_id,id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
  FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id)
);
-- The invoice-line relationship is validated independently in the original
-- current transaction. Reuse existing tenant invoice-line key.
ALTER TABLE public.electronics_serial_pack_invoice_groups
  ADD FOREIGN KEY(shop_id,invoice_line_id) REFERENCES public.invoice_lines(shop_id,id);
ALTER TABLE public.electronics_serial_pack_invoice_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electronics_serial_pack_invoice_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY sealed_invoice_groups_tenant ON public.electronics_serial_pack_invoice_groups
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.electronics_serial_pack_invoice_groups FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.electronics_serial_pack_invoice_groups TO ozzyl_app;
GRANT SELECT,INSERT ON public.electronics_serial_pack_invoice_groups TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id,id,code,base_units_per_unit,version,active)
  ON public.product_selling_units TO ozzyl_g16_bill_poster;
CREATE TRIGGER sealed_invoice_groups_immutable BEFORE UPDATE OR DELETE
  ON public.electronics_serial_pack_invoice_groups FOR EACH ROW
  EXECUTE FUNCTION public.electronics_serial_event_immutable();

-- Only actual selected top-level physical IDs, never client-provided serial
-- contents, price, quantity, factor or stock snapshots. Original invoice/stock
-- transaction must already exist. Replays belong to original request writer.
CREATE FUNCTION public.electronics_pack_pin_original_invoice(
 p_shop uuid,p_line uuid,p_actor uuid,p_session text,p_role text,p_epoch bigint,p_containers uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $pin$
DECLARE
 l record; e record; c public.electronics_serial_pack_containers%ROWTYPE;
 v_id uuid; v_boxes uuid[]; v_units uuid[]; v_keys text[];
 v_factor integer; v_kind text; v_source text; v_count bigint; v_total bigint;
 v_seen uuid[]:='{}'; v_xid text:=pg_current_xact_id()::text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR p_shop IS DISTINCT FROM
    NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR p_line IS NULL OR p_actor IS NULL OR p_session IS NULL OR p_role IS NULL
    OR p_epoch IS NULL OR p_containers IS NULL
    OR cardinality(p_containers) NOT BETWEEN 1 AND 500
    OR (SELECT count(DISTINCT x) FROM unnest(p_containers) x)<>cardinality(p_containers)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_COMMAND_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 SELECT il.*,i.cashier_user_id,i.issue_branch_id,i.tracked_order,i.status,
   il.xmin::text AS line_xid,i.xmin::text AS invoice_xid
 INTO l FROM public.invoice_lines il JOIN public.invoices i ON i.shop_id=il.shop_id AND i.id=il.invoice_id
 WHERE il.shop_id=p_shop AND il.id=p_line FOR SHARE OF il,i;
 IF NOT FOUND OR l.cashier_user_id IS DISTINCT FROM p_actor OR l.status<>'POSTED'
    OR l.line_xid<>v_xid OR l.invoice_xid<>v_xid OR l.source_location_id IS NULL
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_ORIGINAL_REQUIRED' USING ERRCODE='42501'; END IF;
 IF l.product_id IS NULL OR l.unit_code<>'PCS' OR l.selling_unit_id IS NULL
    OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
    OR l.quantity IS NULL OR l.quantity<>trunc(l.quantity) OR l.quantity<>cardinality(p_containers)
    OR l.selling_factor IS NULL OR l.selling_factor<>trunc(l.selling_factor)
    OR l.selling_factor NOT BETWEEN 1 AND 500
    OR l.base_stock_units IS DISTINCT FROM l.quantity*l.selling_factor
    OR l.base_stock_units>500 OR upper(l.selling_unit_code) NOT IN ('BOX','CARTON')
    OR upper(l.selling_unit_code) IS NULL
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
 v_factor:=l.selling_factor::int; v_kind:=upper(l.selling_unit_code);
 v_source:=CASE WHEN l.tracked_order THEN 'RESERVE' ELSE 'SALE' END;
 IF l.tracked_order AND l.requires_delivery IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'SERIAL_PACK_INVOICE_DELIVERY_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id
   AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles
   WHERE shop_id=p_shop AND product_id=l.product_id AND serial_tracking_enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.product_selling_units su WHERE su.shop_id=p_shop
    AND su.product_id=l.product_id AND su.id=l.selling_unit_id AND su.active
    AND su.code=v_kind AND su.base_units_per_unit=v_factor AND su.version=l.selling_unit_version)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_SELLING_UNIT_MISMATCH' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_EPOCH_STALE' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id
   AND branch_id=l.issue_branch_id AND kind='SALEABLE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,l.issue_branch_id,p_actor,p_role);
 SELECT * INTO e FROM public.location_stock_events WHERE shop_id=p_shop AND product_id=l.product_id
    AND location_id=l.source_location_id AND source_kind=v_source AND source_id=p_line
    AND actor_user_id=p_actor AND xmin::text=v_xid;
 IF NOT FOUND OR (v_source='SALE' AND (e.delta_physical_base<>-l.base_stock_units OR e.delta_reserved_base<>0))
    OR (v_source='RESERVE' AND (e.delta_physical_base<>0 OR e.delta_reserved_base<>l.base_stock_units))
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_STOCK_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_source='SALE' AND NOT EXISTS(SELECT 1 FROM public.stock_movements s WHERE
    s.shop_id=p_shop AND s.product_id=l.product_id AND s.location_id=l.source_location_id
    AND s.invoice_line_id=p_line AND s.kind='SALE' AND s.actor_user_id=p_actor
    AND s.delta_pieces=e.delta_physical_base AND s.xmin::text=v_xid)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_STOCK_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups
    WHERE shop_id=p_shop AND invoice_line_id=p_line)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_GROUPS_ALREADY_PINNED' USING ERRCODE='23505'; END IF;
 -- Existing aggregate pack allocations cannot silently conflict with serial
 -- membership. Do not infer physical pack identities from old aggregate rows.
 IF EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=l.product_id AND enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_LEGACY_ALLOCATION_REQUIRES_RECONCILIATION' USING ERRCODE='23514'; END IF;
 FOR v_id IN SELECT x FROM unnest(p_containers) x ORDER BY x LOOP
   SELECT * INTO c FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop
     AND id=v_id AND product_id=l.product_id AND location_id=l.source_location_id
     AND kind=v_kind AND state='SEALED' AND parent_carton_id IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_CONTAINER_UNAVAILABLE' USING ERRCODE='23514'; END IF;
   IF c.kind='BOX' THEN v_boxes:=ARRAY[c.id];
   ELSE
     SELECT coalesce(array_agg(b.id ORDER BY b.id),'{}') INTO v_boxes
     FROM public.electronics_serial_pack_containers b WHERE b.shop_id=p_shop
       AND b.product_id=c.product_id AND b.location_id=c.location_id
       AND b.parent_carton_id=c.id AND b.kind='BOX' AND b.state='SEALED'
       AND b.receipt_line_id=c.receipt_line_id AND b.batch_key=c.batch_key
       AND b.expiry_date IS NOT DISTINCT FROM c.expiry_date;
     IF cardinality(v_boxes)<>c.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_CARTON_CONTENTS' USING ERRCODE='23514'; END IF;
   END IF;
   PERFORM 1 FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=ANY(v_boxes) ORDER BY id FOR SHARE;
   SELECT coalesce(array_agg(m.unit_id ORDER BY m.unit_id),'{}'),
          coalesce(array_agg(u.serial_key ORDER BY m.unit_id),'{}')
     INTO v_units,v_keys FROM public.electronics_serial_pack_memberships m
     JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
       AND u.product_id=m.product_id AND u.receipt_line_id=m.receipt_line_id
     WHERE m.shop_id=p_shop AND m.product_id=c.product_id AND m.location_id=c.location_id
       AND m.box_id=ANY(v_boxes) AND m.receipt_line_id=c.receipt_line_id AND m.batch_key=c.batch_key
       AND m.expiry_date IS NOT DISTINCT FROM c.expiry_date AND u.state='AVAILABLE'
       AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL;
   IF cardinality(v_units)<>v_factor OR v_units&&v_seen OR EXISTS(
       SELECT 1 FROM public.electronics_serial_pack_containers b WHERE b.shop_id=p_shop AND b.id=ANY(v_boxes)
       AND b.capacity<>(SELECT count(*) FROM public.electronics_serial_pack_memberships m
         WHERE m.shop_id=p_shop AND m.box_id=b.id AND m.unit_id=ANY(v_units)))
   THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_EXACT_CONTENTS_REQUIRED' USING ERRCODE='23514'; END IF;
   PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=c.product_id
     AND id=ANY(v_units) AND state='AVAILABLE' ORDER BY id FOR SHARE;
   GET DIAGNOSTICS v_count=ROW_COUNT;
   IF v_count<>v_factor THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_SERIAL_UNAVAILABLE' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups prior
     WHERE prior.shop_id=p_shop AND prior.xmin::text=v_xid AND prior.unit_ids&&v_units)
   THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_DUPLICATE_UNIT' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_pack_invoice_groups
     (shop_id,invoice_line_id,container_id,product_id,location_id,receipt_line_id,kind,selling_factor,
      box_ids,unit_ids,serial_keys,batch_key,expiry_date,actor_user_id,source_kind)
   VALUES(p_shop,p_line,c.id,c.product_id,c.location_id,c.receipt_line_id,c.kind,v_factor,
      v_boxes,v_units,v_keys,c.batch_key,c.expiry_date,p_actor,v_source);
   v_seen:=v_seen||v_units;
 END LOOP;
 SELECT count(*) INTO v_total FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line;
 IF v_total<>cardinality(p_containers) OR cardinality(v_seen)<>l.base_stock_units
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_GROUP_COUNT_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN (SELECT jsonb_agg(jsonb_build_object('physicalId',container_id,'boxIds',box_ids,
    'unitIds',unit_ids,'serialKeys',serial_keys,'kind',kind,'factor',selling_factor,
    'receiptLineId',receipt_line_id,'locationId',location_id) ORDER BY container_id)
   FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line);
END $pin$;
ALTER FUNCTION public.electronics_pack_pin_original_invoice(uuid,uuid,uuid,text,text,bigint,uuid[]) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.electronics_pack_pin_original_invoice(uuid,uuid,uuid,text,text,bigint,uuid[]) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.electronics_pack_pin_original_invoice(uuid,uuid,uuid,text,text,bigint,uuid[]) TO ozzyl_app;

-- No orphan snapshot: require complete original serial transition evidence
-- from this exact transaction (TAKE_NOW may additionally deliver in the Tx).
CREATE FUNCTION public.electronics_pack_verify_pinned_invoice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE n bigint; v_xid text:=pg_current_xact_id()::text;
BEGIN
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT count(DISTINCT ev.unit_id) INTO n FROM public.electronics_serial_events ev
   JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
 WHERE ev.shop_id=NEW.shop_id AND ev.invoice_line_id=NEW.invoice_line_id
   AND ev.unit_id=ANY(NEW.unit_ids) AND ev.actor_user_id=NEW.actor_user_id
   AND ev.xmin::text=v_xid AND u.product_id=NEW.product_id
   AND u.invoice_line_id=NEW.invoice_line_id
   AND ((NEW.source_kind='RESERVE' AND ev.event_type='ALLOCATED' AND u.state IN ('ALLOCATED','DELIVERED'))
     OR (NEW.source_kind='SALE' AND ev.event_type='DELIVERED' AND u.state='DELIVERED' AND u.handover_line_id IS NULL));
 IF n<>NEW.selling_factor THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_CUSTODY_INCOMPLETE' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
ALTER FUNCTION public.electronics_pack_verify_pinned_invoice() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.electronics_pack_verify_pinned_invoice() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER sealed_invoice_group_original_custody AFTER INSERT
 ON public.electronics_serial_pack_invoice_groups DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION public.electronics_pack_verify_pinned_invoice();
