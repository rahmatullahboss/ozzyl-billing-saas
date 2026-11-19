-- SERIAL-P0 additive review candidate. UNNUMBERED / UNREGISTERED / NOT FOR PRODUCTION.
-- Requires installed POS-ELEC-05, G16 location + active-immediate-sale
-- NOLOGIN poster role (ozzyl_g16_bill_poster); no historical backfill.
-- The existing electronics_serial_units is the ONE original physical IMEI authority.
-- These tables hold only explicit pack membership and immutable handling evidence.
CREATE TABLE public.electronics_serial_pack_events (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  kind text NOT NULL CHECK (kind IN ('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 120),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  receipt_line_id uuid,
  before_state jsonb NOT NULL,
  after_state jsonb NOT NULL,
  affected_container_ids uuid[] NOT NULL DEFAULT '{}',
  affected_unit_ids uuid[] NOT NULL DEFAULT '{}',
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id,id),
  UNIQUE (shop_id,idempotency_key),
  FOREIGN KEY (shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
  FOREIGN KEY (shop_id,receipt_line_id,product_id)
    REFERENCES public.purchase_receipt_lines(shop_id,id,product_id),
  CHECK (kind <> 'GRN' OR receipt_line_id IS NOT NULL)
);

-- Immutable provenance: a carton/box cannot be reidentified as a new receipt.
CREATE TABLE public.electronics_serial_pack_containers (
  shop_id uuid NOT NULL,
  id uuid NOT NULL,
  product_id uuid NOT NULL,
  receipt_line_id uuid NOT NULL,
  location_id uuid NOT NULL,
  batch_key text NOT NULL DEFAULT '' CHECK (length(batch_key) <= 120),
  expiry_date date,
  kind text NOT NULL CHECK (kind IN ('CARTON','BOX')),
  state text NOT NULL DEFAULT 'SEALED' CHECK (state IN ('SEALED','OPEN')),
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 500),
  parent_carton_id uuid,
  last_event_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id,id),
  UNIQUE (shop_id,id,product_id,receipt_line_id,location_id),
  FOREIGN KEY (shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
  FOREIGN KEY (shop_id,receipt_line_id,product_id)
    REFERENCES public.purchase_receipt_lines(shop_id,id,product_id),
  FOREIGN KEY (shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
  FOREIGN KEY (shop_id,parent_carton_id,product_id,receipt_line_id,location_id)
    REFERENCES public.electronics_serial_pack_containers
      (shop_id,id,product_id,receipt_line_id,location_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (shop_id,last_event_id)
    REFERENCES public.electronics_serial_pack_events(shop_id,id),
  CHECK (kind <> 'CARTON' OR parent_carton_id IS NULL)
);
CREATE INDEX serial_pack_containers_by_source ON public.electronics_serial_pack_containers
  (shop_id,product_id,location_id,receipt_line_id,kind,state);

-- Exactly ONE metadata row per original serial unit; never duplicates a unit or quantity.
ALTER TABLE public.electronics_serial_units
  ADD CONSTRAINT electronics_serial_exact_receipt_identity
  UNIQUE (shop_id,id,product_id,receipt_line_id);
CREATE TABLE public.electronics_serial_pack_memberships (
  shop_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  product_id uuid NOT NULL,
  receipt_line_id uuid NOT NULL,
  location_id uuid NOT NULL,
  batch_key text NOT NULL DEFAULT '' CHECK(length(batch_key) <= 120),
  expiry_date date,
  box_id uuid,
  last_event_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id,unit_id),
  FOREIGN KEY (shop_id,unit_id,product_id,receipt_line_id)
    REFERENCES public.electronics_serial_units(shop_id,id,product_id,receipt_line_id),
  FOREIGN KEY (shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
  FOREIGN KEY (shop_id,box_id,product_id,receipt_line_id,location_id)
    REFERENCES public.electronics_serial_pack_containers
      (shop_id,id,product_id,receipt_line_id,location_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (shop_id,last_event_id)
    REFERENCES public.electronics_serial_pack_events(shop_id,id)
);
CREATE INDEX serial_pack_units_location ON public.electronics_serial_pack_memberships
  (shop_id,product_id,location_id,box_id);

-- Prevent changing original source identity or deleting historical provenance.
CREATE FUNCTION public.electronics_pack_metadata_guard() RETURNS trigger
LANGUAGE plpgsql AS $guard$
DECLARE ev record;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'SERIAL_PACK_DELETE_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  SELECT e.kind,e.product_id,e.receipt_line_id INTO ev
    FROM public.electronics_serial_pack_events e
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.last_event_id;
  IF NOT FOUND OR ev.product_id IS DISTINCT FROM NEW.product_id THEN
    RAISE EXCEPTION 'SERIAL_PACK_EVENT_SCOPE_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' THEN
    IF ev.kind <> 'GRN' OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id THEN
      RAISE EXCEPTION 'SERIAL_PACK_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF (
    NEW.shop_id,NEW.product_id,NEW.receipt_line_id,
    NEW.location_id,NEW.batch_key,NEW.expiry_date,NEW.created_at
  ) IS DISTINCT FROM (
    OLD.shop_id,OLD.product_id,OLD.receipt_line_id,
    OLD.location_id,OLD.batch_key,OLD.expiry_date,OLD.created_at
  ) THEN
    -- Original location custody cannot be moved until original G16 transfer
    -- source can atomically authorize a location change.
    RAISE EXCEPTION 'SERIAL_PACK_PROVENANCE_IMMUTABLE' USING ERRCODE='23514';
  ELSIF NEW.last_event_id IS NOT DISTINCT FROM OLD.last_event_id OR ev.kind='GRN' THEN
    RAISE EXCEPTION 'SERIAL_PACK_NEW_EVENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='electronics_serial_pack_containers' THEN
    IF TG_OP='UPDATE' AND (
      NEW.id,NEW.kind,NEW.capacity
    ) IS DISTINCT FROM (
      OLD.id,OLD.kind,OLD.capacity
    ) THEN
      RAISE EXCEPTION 'SERIAL_PACK_CONTAINER_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  ELSE
    IF TG_OP='UPDATE' AND NEW.unit_id IS DISTINCT FROM OLD.unit_id THEN
      RAISE EXCEPTION 'SERIAL_PACK_UNIT_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.electronics_pack_metadata_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER serial_pack_containers_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.electronics_serial_pack_containers
  FOR EACH ROW EXECUTE FUNCTION public.electronics_pack_metadata_guard();
CREATE TRIGGER serial_pack_memberships_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.electronics_serial_pack_memberships
  FOR EACH ROW EXECUTE FUNCTION public.electronics_pack_metadata_guard();

-- A narrow SECURITY DEFINER lock is required because the original G16 location
-- and activation tables intentionally give ozzyl_app SELECT but NO UPDATE.
-- Plain SELECT would permit activation/deactivation to race the pack COMMIT;
-- granting blanket UPDATE merely for FOR SHARE would violate original authority.
-- This guard holds source rows locked until the ORIGINAL scopedTx commits.
CREATE FUNCTION public.electronics_pack_lock_source(
  p_shop uuid,p_location uuid,p_is_grn boolean
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,public
AS $authority$
DECLARE
  v_active boolean;
  v_mode text;
BEGIN
  IF p_shop IS NULL OR p_location IS NULL OR
     p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN
    RAISE EXCEPTION 'SERIAL_PACK_TENANT_DENIED' USING ERRCODE='42501';
  END IF;
  SELECT l.active INTO v_active
    FROM public.inventory_locations l
   WHERE l.shop_id=p_shop AND l.id=p_location FOR SHARE;
  IF v_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'SERIAL_PACK_LOCATION_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  SELECT a.mode INTO v_mode
    FROM public.g16_shop_authority a
   WHERE a.shop_id=p_shop FOR SHARE;
  IF p_is_grn AND v_mode IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'SERIAL_PACK_ORIGINAL_G16_GRN_REQUIRED' USING ERRCODE='23514';
  ELSIF NOT p_is_grn AND v_mode='ACTIVE' THEN
    RAISE EXCEPTION 'PACK_G16_LOCATION_WRITER_REQUIRED' USING ERRCODE='23514';
  END IF;
END $authority$;
-- Reuse the original narrowly privileged G16 NOLOGIN poster role, not a
-- superuser or a new inventory/serial writer.
ALTER FUNCTION public.electronics_pack_lock_source(uuid,uuid,boolean)
  OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.electronics_pack_lock_source(uuid,uuid,boolean)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.electronics_pack_lock_source(uuid,uuid,boolean)
  TO ozzyl_app;

-- Events are append-only. They are metadata, not a stock or serial quantity ledger.
CREATE TRIGGER serial_pack_events_immutable
  BEFORE UPDATE OR DELETE ON public.electronics_serial_pack_events
  FOR EACH ROW EXECUTE FUNCTION public.electronics_serial_event_immutable();

-- At COMMIT a sealed box must contain precisely its originally admitted
-- AVAILABLE pieces; an OPEN box has no member pieces. A sealed carton must
-- contain its original number of sealed boxes; an OPEN carton has none.
CREATE FUNCTION public.electronics_pack_capacity_check() RETURNS trigger
LANGUAGE plpgsql AS $check$
DECLARE x record; n bigint;
BEGIN
  -- No membership may point to a CARTON, an OPEN box, an unrelated physical
  -- source or a missing box. Deferred validation covers whole repack Tx.
  IF EXISTS (
    SELECT 1 FROM public.electronics_serial_pack_memberships m
    LEFT JOIN public.electronics_serial_pack_containers b
      ON b.shop_id=m.shop_id AND b.id=m.box_id
     AND b.product_id=m.product_id AND b.receipt_line_id=m.receipt_line_id
     AND b.location_id=m.location_id AND b.batch_key=m.batch_key
     AND b.expiry_date IS NOT DISTINCT FROM m.expiry_date
     AND b.kind='BOX' AND b.state='SEALED'
    WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
      AND m.box_id IS NOT NULL AND b.id IS NULL
  ) THEN
    RAISE EXCEPTION 'SERIAL_PACK_ORPHAN_OR_OPEN_BOX' USING ERRCODE='23514';
  END IF;
  FOR x IN SELECT * FROM public.electronics_serial_pack_containers
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
     ORDER BY id LOOP
    IF x.kind='BOX' THEN
      SELECT COUNT(*) INTO n FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_units u
        ON u.shop_id=m.shop_id AND u.id=m.unit_id
      WHERE m.shop_id=x.shop_id AND m.box_id=x.id
        AND m.product_id=x.product_id AND m.receipt_line_id=x.receipt_line_id
        AND m.location_id=x.location_id AND m.batch_key=x.batch_key
        AND m.expiry_date IS NOT DISTINCT FROM x.expiry_date
        AND u.state='AVAILABLE';
      IF (x.state='SEALED' AND n<>x.capacity)
        OR (x.state='OPEN' AND EXISTS(
          SELECT 1 FROM public.electronics_serial_pack_memberships m
          WHERE m.shop_id=x.shop_id AND m.box_id=x.id)) THEN
        RAISE EXCEPTION 'SERIAL_PACK_BOX_CONTENTS_MISMATCH' USING ERRCODE='23514';
      END IF;
    ELSE
      SELECT COUNT(*) INTO n FROM public.electronics_serial_pack_containers c
      WHERE c.shop_id=x.shop_id AND c.parent_carton_id=x.id
        AND c.state='SEALED' AND c.kind='BOX'
        AND c.receipt_line_id=x.receipt_line_id
        AND c.location_id=x.location_id AND c.batch_key=x.batch_key
        AND c.expiry_date IS NOT DISTINCT FROM x.expiry_date;
      IF (x.state='SEALED' AND n<>x.capacity)
        OR (x.state='OPEN' AND EXISTS(
          SELECT 1 FROM public.electronics_serial_pack_containers c
          WHERE c.shop_id=x.shop_id AND c.parent_carton_id=x.id)) THEN
        RAISE EXCEPTION 'SERIAL_PACK_CARTON_CONTENTS_MISMATCH' USING ERRCODE='23514';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END $check$;
REVOKE ALL ON FUNCTION public.electronics_pack_capacity_check() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER serial_pack_container_capacity
  AFTER INSERT OR UPDATE ON public.electronics_serial_pack_containers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION public.electronics_pack_capacity_check();
CREATE CONSTRAINT TRIGGER serial_pack_member_capacity
  AFTER INSERT OR UPDATE ON public.electronics_serial_pack_memberships
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION public.electronics_pack_capacity_check();

-- Sealed membership may never be sold or reserved through direct SQL.
CREATE FUNCTION public.electronics_pack_sale_guard() RETURNS trigger
LANGUAGE plpgsql AS $sale$
BEGIN
  -- A sealed unit cannot leave AVAILABLE through *any* original serial
  -- custody writer. Supplier return, quarantine and replacement must first
  -- prove physical unsealing in the original transaction, not just sales.
  IF OLD.state IS DISTINCT FROM NEW.state AND EXISTS (
    SELECT 1 FROM public.electronics_serial_pack_memberships m
    WHERE m.shop_id=OLD.shop_id AND m.unit_id=OLD.id AND m.box_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $sale$;
REVOKE ALL ON FUNCTION public.electronics_pack_sale_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER serial_pack_sealed_sale_guard
  BEFORE UPDATE OF state ON public.electronics_serial_units
  FOR EACH ROW EXECUTE FUNCTION public.electronics_pack_sale_guard();

DO $rls$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['electronics_serial_pack_events',
    'electronics_serial_pack_containers','electronics_serial_pack_memberships'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING
      (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)
      WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      t||'_tenant',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,ozzyl_app',t);
  END LOOP;
END $rls$;
-- SEC-P0 P0 HOLD: RLS enforces tenant scope but NOT business provenance.
-- No application login may create, transition, or forge immutable physical-pack
-- events, container membership or custody. The original app-role GRN and
-- OPEN/REPACK adapters must fail closed until a separately authenticated
-- least-privilege canonical executor performs source/session/GRN validation
-- inside the one original transaction. No new stock or serial writer here.
GRANT SELECT ON public.electronics_serial_pack_events,
  public.electronics_serial_pack_containers,
  public.electronics_serial_pack_memberships TO ozzyl_app;
-- REVOKE ALL is applied to these three tables in the RLS loop above.
-- Deliberately do not grant app INSERT, UPDATE or DELETE.
-- Do not add this file to migration-manifest.ts; MIG-P0 and A00 approval required.
