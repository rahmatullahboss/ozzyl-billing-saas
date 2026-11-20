-- SERIAL-P0-S2 candidate only; depends on restricted loose GRN candidate.
-- Original transaction and exact original serial membership rechecked independently.
GRANT SELECT ON public.purchase_receipts,public.purchase_receipt_lines,
  public.stock_movements,public.location_stock_events,
  public.electronics_serial_pack_events,public.electronics_serial_pack_memberships,
  public.electronics_serial_pack_containers
  TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id,code,base_units_per_unit,active) ON public.product_selling_units TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,id,product_id,receipt_line_id,serial_key,state)
  ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.electronics_serial_pack_events,
  public.electronics_serial_pack_memberships,public.electronics_serial_pack_containers TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.electronics_pack_post_original_sealed_grn(
  p_shop uuid,p_product uuid,p_receipt_line uuid,p_location uuid,
  p_actor uuid,p_session_hash text,p_epoch bigint,
  p_event uuid,p_hash text,p_snapshot jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public
AS $serial_sealed$
DECLARE
  v_receipt record;
  v_branch uuid;
  v_units bigint;
  v_input bigint;
  v_current_xid text;
  v_snapshot jsonb;
BEGIN
  IF session_user<>'ozzyl_app'
     OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
     OR p_actor IS NULL OR p_session_hash IS NULL OR length(p_session_hash)<16
     OR p_event IS NULL OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$'
  THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_PRINCIPAL_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,'OWNER',true);
  PERFORM 1 FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_AUTHORITY_INVALID' USING ERRCODE='42501';
  END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations
    WHERE shop_id=p_shop AND id=p_location AND active=true
      AND kind IN ('SALEABLE','WAREHOUSE') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_LOCATION_INVALID' USING ERRCODE='42501';
  END IF;
  IF v_branch IS NOT NULL THEN
    PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  END IF;
  v_current_xid:=pg_current_xact_id()::text;

  -- A previous GRN row or already posted serial cannot authorize another SQL
  -- transaction to invent physical custody. These three original rows must
  -- have been created in the exact caller transaction.
  SELECT rl.received_base_units AS qty, rl.xmin::text AS line_xid,
         r.xmin::text AS receipt_xid,r.received_by
    INTO v_receipt
  FROM public.purchase_receipt_lines rl
  JOIN public.purchase_receipts r ON r.shop_id=rl.shop_id AND r.id=rl.receipt_id
  WHERE rl.shop_id=p_shop AND rl.product_id=p_product AND rl.id=p_receipt_line;
  IF NOT FOUND OR v_receipt.qty<1 OR v_receipt.qty>500
     OR v_receipt.received_by IS DISTINCT FROM p_actor
     OR v_receipt.line_xid<>v_current_xid
     OR v_receipt.receipt_xid<>v_current_xid
  THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.stock_movements m
    WHERE m.shop_id=p_shop AND m.product_id=p_product
      AND m.purchase_receipt_line_id=p_receipt_line
      AND m.kind='PURCHASE' AND m.delta_pieces=v_receipt.qty
      AND m.xmin::text=v_current_xid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_STOCK_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM public.location_stock_events e
    WHERE e.shop_id=p_shop AND e.location_id=p_location
      AND e.product_id=p_product AND e.source_kind='GRN'
      AND e.source_id=p_receipt_line AND e.delta_physical_base=v_receipt.qty
      AND e.actor_user_id=p_actor AND e.xmin::text=v_current_xid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_LOCATION_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;

  IF p_snapshot IS NULL OR jsonb_typeof(p_snapshot)<>'object'
     OR p_snapshot->>'shopId' IS DISTINCT FROM p_shop::text
     OR p_snapshot->>'productId' IS DISTINCT FROM p_product::text
     OR p_snapshot->>'locationId' IS DISTINCT FROM p_location::text
     OR jsonb_typeof(p_snapshot->'containers') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_snapshot->'containers') NOT BETWEEN 1 AND 1000
     OR jsonb_typeof(p_snapshot->'pieces') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_snapshot->'pieces')<>v_receipt.qty
  THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_ONLY' USING ERRCODE='23514';
  END IF;

  -- App-selected unit IDs are untrusted. Compare the entire set of ORIGINAL
  -- serial rows to the provided physical-piece snapshot, not merely count.
  -- Receipt FK points to a line minted in this exact transaction (checked
  -- above); an older serial cannot reference that never-before-existing ID.
  -- Avoid SERIAL xmin reads, which demand broad table-level SELECT.
  SELECT count(u.id) INTO v_units
    FROM public.electronics_serial_units u
    WHERE u.shop_id=p_shop AND u.product_id=p_product
      AND u.receipt_line_id=p_receipt_line AND u.state='AVAILABLE';
  IF v_units<>v_receipt.qty
     OR EXISTS (SELECT 1 FROM public.electronics_serial_units u
       WHERE u.shop_id=p_shop AND u.product_id=p_product
         AND u.receipt_line_id=p_receipt_line
         AND u.state<>'AVAILABLE')
  THEN RAISE EXCEPTION 'SERIAL_PACK_SEALED_SERIAL_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;
  WITH supplied AS (
    SELECT x."unitId" AS unit_id,x."serialKey" AS serial_key,
      x."shopId" AS shop_id,x."productId" AS product_id,
      x."locationId" AS location_id,x."receiptLineId" AS receipt_id,
      x."boxId" AS box_id,x.state AS unit_state,
      x."batchKey" AS batch_key,x."expiryDate" AS expiry_date
    FROM jsonb_to_recordset(p_snapshot->'pieces') AS x(
      "unitId" uuid,"serialKey" text,"shopId" uuid,"productId" uuid,
      "locationId" uuid,"receiptLineId" uuid,"boxId" uuid,
      state text,"batchKey" text,"expiryDate" date
    )
  )
  SELECT count(*) INTO v_input FROM supplied s
    JOIN public.electronics_serial_units u
      ON u.shop_id=p_shop AND u.id=s.unit_id
      AND u.product_id=p_product AND u.receipt_line_id=p_receipt_line
      AND u.serial_key=s.serial_key AND u.state='AVAILABLE'
    WHERE s.shop_id=p_shop AND s.product_id=p_product
      AND s.location_id=p_location AND s.receipt_id=p_receipt_line
      AND s.unit_state='AVAILABLE'
      AND length(COALESCE(s.batch_key,''))<=120;
  IF v_input<>v_receipt.qty
     OR (SELECT count(DISTINCT (x->>'unitId')) FROM
         jsonb_array_elements(p_snapshot->'pieces') x)<>v_receipt.qty
     OR EXISTS (SELECT 1 FROM public.electronics_serial_pack_events
       WHERE shop_id=p_shop AND receipt_line_id=p_receipt_line)
  THEN
    RAISE EXCEPTION 'SERIAL_PACK_SEALED_EXACT_MEMBERSHIP_REQUIRED' USING ERRCODE='23514';
  END IF;
  -- All container identities must be explicit, scoped, sealed and unique.
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_snapshot->'containers') AS c(
      id uuid,"shopId" uuid,"productId" uuid,"locationId" uuid,"receiptLineId" uuid,
      "batchKey" text,"expiryDate" date,kind text,state text,capacity integer,"parentCartonId" uuid)
    WHERE c.id IS NULL OR c."shopId" IS DISTINCT FROM p_shop
      OR c."productId" IS DISTINCT FROM p_product OR c."locationId" IS DISTINCT FROM p_location
      OR c."receiptLineId" IS DISTINCT FROM p_receipt_line OR c.state IS DISTINCT FROM 'SEALED'
      OR c.kind IS NULL OR c.kind NOT IN ('BOX','CARTON')
      OR c.capacity IS NULL OR c.capacity NOT BETWEEN 1 AND 500
      OR length(COALESCE(c."batchKey",''))>120
      OR (c.kind='CARTON' AND c."parentCartonId" IS NOT NULL)
  ) OR (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_snapshot->'containers') x)
       <>jsonb_array_length(p_snapshot->'containers')
  THEN RAISE EXCEPTION 'SERIAL_PACK_SEALED_CONTAINER_INVALID' USING ERRCODE='23514'; END IF;
  -- Validate parent type, exact capacities and lot matches before writing.
  IF EXISTS (
    WITH c AS (SELECT * FROM jsonb_to_recordset(p_snapshot->'containers') AS x(
      id uuid,kind text,capacity integer,"parentCartonId" uuid,"batchKey" text,"expiryDate" date)),
    m AS (SELECT * FROM jsonb_to_recordset(p_snapshot->'pieces') AS x(
      "boxId" uuid,"batchKey" text,"expiryDate" date))
    SELECT 1 FROM c WHERE
      (kind='BOX' AND capacity<>(SELECT count(*) FROM m WHERE m."boxId"=c.id))
      OR (kind='CARTON' AND capacity<>(SELECT count(*) FROM c child WHERE child."parentCartonId"=c.id))
      OR (c."parentCartonId" IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM c parent WHERE parent.id=c."parentCartonId" AND parent.kind='CARTON'
          AND parent."batchKey" IS NOT DISTINCT FROM c."batchKey"
          AND parent."expiryDate" IS NOT DISTINCT FROM c."expiryDate"))
    UNION ALL
    SELECT 1 FROM m WHERE m."boxId" IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM c WHERE c.id=m."boxId" AND c.kind='BOX'
        AND c."batchKey" IS NOT DISTINCT FROM m."batchKey"
        AND c."expiryDate" IS NOT DISTINCT FROM m."expiryDate")
  ) THEN RAISE EXCEPTION 'SERIAL_PACK_SEALED_MEMBERSHIP_INVALID' USING ERRCODE='23514'; END IF;
  -- The existing GRN request admits one explicit lot per receipt line.
  IF (SELECT count(*) FROM (
    SELECT DISTINCT COALESCE(x->>'batchKey','') batch, x->>'expiryDate' expiry
    FROM jsonb_array_elements((p_snapshot->'pieces')||(p_snapshot->'containers')) x
  ) lots)<>1 THEN RAISE EXCEPTION 'SERIAL_PACK_SEALED_LOT_MISMATCH' USING ERRCODE='23514'; END IF;
  -- When the product has configured BOX/CARTON selling units, the physical
  -- counts must match the original catalog conversion, not a shortened list.
  IF EXISTS (
    WITH c AS (SELECT * FROM jsonb_to_recordset(p_snapshot->'containers') AS x(
      id uuid,kind text,capacity integer,"parentCartonId" uuid))
    SELECT 1 FROM c JOIN public.product_selling_units u
      ON u.shop_id=p_shop AND u.product_id=p_product AND u.code=c.kind AND u.active
    WHERE u.base_units_per_unit<>CASE WHEN c.kind='BOX' THEN c.capacity::bigint
      ELSE (SELECT COALESCE(sum(b.capacity),0) FROM c b WHERE b."parentCartonId"=c.id) END
  ) THEN RAISE EXCEPTION 'SERIAL_PACK_SEALED_CONFIGURED_CAPACITY_MISMATCH' USING ERRCODE='23514'; END IF;
  -- Record only normalized typed source fields, not arbitrary client JSON extras.
  SELECT jsonb_build_object('shopId',p_shop,'productId',p_product,'locationId',p_location,
    'containers',(SELECT jsonb_agg(jsonb_build_object(
      'id',c.id,'shopId',p_shop,'productId',p_product,'locationId',p_location,
      'receiptLineId',p_receipt_line,'kind',c.kind,'state','SEALED','capacity',c.capacity,
      'parentCartonId',c."parentCartonId",'batchKey',NULLIF(c."batchKey",''),'expiryDate',c."expiryDate") ORDER BY c.id)
      FROM jsonb_to_recordset(p_snapshot->'containers') AS c(id uuid,kind text,capacity integer,
        "parentCartonId" uuid,"batchKey" text,"expiryDate" date)),
    'pieces',(SELECT jsonb_agg(jsonb_build_object(
      'unitId',u.id,'serialKey',u.serial_key,'shopId',p_shop,'productId',p_product,
      'locationId',p_location,'receiptLineId',p_receipt_line,'state',u.state,
      'boxId',m."boxId",'batchKey',NULLIF(m."batchKey",''),'expiryDate',m."expiryDate") ORDER BY u.id)
      FROM jsonb_to_recordset(p_snapshot->'pieces') AS m("unitId" uuid,"boxId" uuid,"batchKey" text,"expiryDate" date)
      JOIN public.electronics_serial_units u ON u.shop_id=p_shop AND u.product_id=p_product
        AND u.receipt_line_id=p_receipt_line AND u.id=m."unitId")
  ) INTO v_snapshot;
  INSERT INTO public.electronics_serial_pack_events(
    shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
    receipt_line_id,before_state,after_state,affected_unit_ids,affected_container_ids)
  SELECT p_shop,p_event,p_product,p_actor,'GRN','grn:'||p_receipt_line::text,
    encode(sha256(convert_to(v_snapshot::text,'UTF8')),'hex'),p_receipt_line,'{}'::jsonb,v_snapshot,
    ARRAY(SELECT (x->>'unitId')::uuid FROM
          jsonb_array_elements(p_snapshot->'pieces') x),
    ARRAY(SELECT (x->>'id')::uuid FROM jsonb_array_elements(p_snapshot->'containers') x);

  INSERT INTO public.electronics_serial_pack_containers(
    shop_id,id,product_id,receipt_line_id,location_id,batch_key,expiry_date,
    kind,state,capacity,parent_carton_id,last_event_id)
  SELECT p_shop,c.id,p_product,p_receipt_line,p_location,COALESCE(c."batchKey",''),
    c."expiryDate",c.kind,'SEALED',c.capacity,c."parentCartonId",p_event
  FROM jsonb_to_recordset(p_snapshot->'containers') AS c(
    id uuid,"batchKey" text,"expiryDate" date,kind text,capacity integer,"parentCartonId" uuid);
  INSERT INTO public.electronics_serial_pack_memberships(
    shop_id,unit_id,product_id,receipt_line_id,location_id,
    batch_key,expiry_date,box_id,last_event_id)
  SELECT p_shop,s."unitId",p_product,p_receipt_line,p_location,
    COALESCE(s."batchKey",''),s."expiryDate",s."boxId",p_event
  FROM jsonb_to_recordset(p_snapshot->'pieces') AS s(
    "unitId" uuid,"batchKey" text,"expiryDate" date,"boxId" uuid
  );
  RETURN p_event;
END $serial_sealed$;

REVOKE ALL ON FUNCTION public.electronics_pack_post_original_sealed_grn(
  uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)
  FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.electronics_pack_post_original_sealed_grn(
  uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)
  OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.electronics_pack_post_original_sealed_grn(
  uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb) TO ozzyl_app;
-- Independent security/stock review and migration admission remain required.
