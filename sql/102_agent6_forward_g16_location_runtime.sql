-- G16 P0 candidate, UNNUMBERED. A00 owns migration number, approval and deployment.
-- NOT part of migration-manifest.ts. Feature OFF and no automatic activation.
-- Run only on an isolated PostgreSQL 18 database for review.
DO $g16role$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_executor') THEN
    CREATE ROLE ozzyl_g16_executor NOLOGIN NOINHERIT;
  END IF;
END $g16role$;

CREATE TABLE public.branches (
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{1,23}$'),
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 120),
  active boolean NOT NULL DEFAULT true,
  revision bigint NOT NULL DEFAULT 1 CHECK(revision > 0),
  created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id), UNIQUE(shop_id,code)
);

CREATE TABLE public.branch_memberships (
  shop_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  user_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  grant_revision bigint NOT NULL DEFAULT 1 CHECK(grant_revision>0),
  granted_by uuid NOT NULL REFERENCES public.users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY(shop_id,branch_id,user_id),
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id),
  FOREIGN KEY(shop_id,user_id) REFERENCES public.memberships(shop_id,user_id),
  CHECK((active AND revoked_at IS NULL) OR NOT active)
);
CREATE INDEX g16_branch_memberships_by_user ON public.branch_memberships(shop_id,user_id,active,branch_id);

CREATE TABLE public.g16_branch_access_events (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL,
  target_user_id uuid,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  action text NOT NULL CHECK(action IN ('CREATE','RENAME','ACTIVATE','DEACTIVATE','GRANT','REVOKE')),
  prior_revision bigint NOT NULL CHECK(prior_revision>=0),
  new_revision bigint NOT NULL CHECK(new_revision=prior_revision+1),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id),
  FOREIGN KEY(shop_id,target_user_id) REFERENCES public.memberships(shop_id,user_id)
);

CREATE TABLE public.g16_shop_authority (
  shop_id uuid PRIMARY KEY REFERENCES public.shops(id),
  mode text NOT NULL DEFAULT 'LEGACY' CHECK(mode IN('LEGACY','SHADOW','ACTIVE')),
  epoch bigint NOT NULL DEFAULT 0 CHECK(epoch>=0),
  source_watermark text,
  count_digest text,
  approved_at timestamptz,
  approved_by uuid REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(mode='LEGACY' OR (epoch>0 AND source_watermark IS NOT NULL AND count_digest IS NOT NULL))
);

CREATE TABLE public.inventory_locations (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  branch_id uuid,
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 120),
  kind text NOT NULL CHECK(kind IN('SALEABLE','WAREHOUSE','QUARANTINE')),
  active boolean NOT NULL DEFAULT true,
  revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
  created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,code),
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id)
);
CREATE INDEX g16_location_branch_lookup ON public.inventory_locations(shop_id,branch_id,kind);

CREATE TABLE public.location_stock (
  shop_id uuid NOT NULL,
  location_id uuid NOT NULL,
  product_id uuid NOT NULL,
  physical_base bigint NOT NULL DEFAULT 0 CHECK(physical_base BETWEEN 0 AND 1000000000),
  reserved_base bigint NOT NULL DEFAULT 0 CHECK(reserved_base BETWEEN 0 AND physical_base),
  revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
  PRIMARY KEY(shop_id,location_id,product_id),
  FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
  FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id)
);
CREATE INDEX g16_location_stock_by_product ON public.location_stock(shop_id,product_id,location_id);

CREATE TABLE public.line_location_reservations (
  shop_id uuid NOT NULL,
  invoice_line_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  product_id uuid NOT NULL,
  source_location_id uuid NOT NULL,
  reserved_base bigint NOT NULL CHECK(reserved_base>0 AND reserved_base<=1000000000),
  provenance_digest text NOT NULL CHECK(length(provenance_digest)>=16),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,invoice_line_id),
  FOREIGN KEY(shop_id,invoice_id,invoice_line_id) REFERENCES public.invoice_lines(shop_id,invoice_id,id),
  FOREIGN KEY(shop_id,source_location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id)
);

CREATE TABLE public.branch_transfers (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_location_id uuid NOT NULL,
  destination_location_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.users(id),
  approved_by uuid REFERENCES public.users(id),
  status text NOT NULL DEFAULT 'REQUESTED'
    CHECK(status IN('REQUESTED','APPROVED','DISPATCHED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED','RECONCILIATION_REQUIRED')),
  revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 300),
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,source_location_id) REFERENCES public.inventory_locations(shop_id,id),
  FOREIGN KEY(shop_id,destination_location_id) REFERENCES public.inventory_locations(shop_id,id),
  CHECK(source_location_id<>destination_location_id)
);

CREATE TABLE public.branch_transfer_lines (
  shop_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  unit_code_snapshot text NOT NULL,
  requested_base bigint NOT NULL CHECK(requested_base BETWEEN 1 AND 1000000000),
  approved_base bigint NOT NULL DEFAULT 0 CHECK(approved_base>=0),
  dispatched_base bigint NOT NULL DEFAULT 0 CHECK(dispatched_base>=0),
  accepted_base bigint NOT NULL DEFAULT 0 CHECK(accepted_base>=0),
  quarantined_base bigint NOT NULL DEFAULT 0 CHECK(quarantined_base>=0),
  lost_base bigint NOT NULL DEFAULT 0 CHECK(lost_base>=0),
  returned_base bigint NOT NULL DEFAULT 0 CHECK(returned_base>=0),
  return_received_base bigint NOT NULL DEFAULT 0 CHECK(return_received_base>=0),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,transfer_id,product_id),
  FOREIGN KEY(shop_id,transfer_id) REFERENCES public.branch_transfers(shop_id,id),
  FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
  CHECK(approved_base<=requested_base AND dispatched_base<=approved_base),
  CHECK(accepted_base+quarantined_base+lost_base+returned_base<=dispatched_base),
  CHECK(return_received_base<=returned_base)
);
CREATE INDEX g16_transfer_lines_parent ON public.branch_transfer_lines(shop_id,transfer_id);

-- Each posting is an immutable event under the ONE canonical stock repository.
CREATE TABLE public.location_stock_events (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL,
  product_id uuid NOT NULL,
  source_kind text NOT NULL CHECK(source_kind IN('CUTOVER','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','SALE','GRN','RESERVE','RELEASE','HANDOVER','RETURN','ADJUST')),
  source_id uuid NOT NULL,
  before_physical_base bigint NOT NULL CHECK(before_physical_base>=0),
  delta_physical_base bigint NOT NULL CHECK(delta_physical_base BETWEEN -1000000000 AND 1000000000),
  after_physical_base bigint NOT NULL CHECK(after_physical_base BETWEEN 0 AND 1000000000),
  before_reserved_base bigint NOT NULL CHECK(before_reserved_base>=0),
  delta_reserved_base bigint NOT NULL CHECK(delta_reserved_base BETWEEN -1000000000 AND 1000000000),
  after_reserved_base bigint NOT NULL CHECK(after_reserved_base>=0),
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id),
  UNIQUE(shop_id,source_kind,source_id,location_id,product_id),
  CHECK(after_physical_base=before_physical_base+delta_physical_base),
  CHECK(after_reserved_base=before_reserved_base+delta_reserved_base),
  CHECK(after_reserved_base<=after_physical_base),
  CHECK(delta_physical_base<>0 OR delta_reserved_base<>0)
);

CREATE TABLE public.g16_command_replays (
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  action text NOT NULL CHECK(length(action) BETWEEN 2 AND 80),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 16 AND 100),
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  request_digest text NOT NULL CHECK(length(request_digest)=64),
  response_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,action,request_key)
);

CREATE TABLE public.branch_transfer_events (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.users(id),
  action text NOT NULL CHECK(action IN('REQUEST','APPROVE','REJECT','DISPATCH','RECEIVE','RETURN_RECEIVE','CANCEL','RECONCILE')),
  request_key text NOT NULL,
  event_detail jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  FOREIGN KEY(shop_id,transfer_id) REFERENCES public.branch_transfers(shop_id,id),
  UNIQUE(shop_id,transfer_id,action,request_key)
);

-- Additive immutable provenance slots. Existing records remain NULL=UNATTRIBUTED
-- until verified future writers explicitly attach branch/source evidence.
ALTER TABLE public.invoices ADD COLUMN issue_branch_id uuid;
ALTER TABLE public.invoices ADD CONSTRAINT g16_invoice_issue_branch_fk
  FOREIGN KEY(shop_id,issue_branch_id) REFERENCES public.branches(shop_id,id);
CREATE INDEX g16_invoices_issue_branch ON public.invoices(shop_id,issue_branch_id,created_at)
  WHERE issue_branch_id IS NOT NULL;
ALTER TABLE public.invoice_lines ADD COLUMN source_location_id uuid;
ALTER TABLE public.invoice_lines ADD CONSTRAINT g16_invoice_line_location_fk
  FOREIGN KEY(shop_id,source_location_id) REFERENCES public.inventory_locations(shop_id,id);
ALTER TABLE public.invoice_payments ADD COLUMN collected_branch_id uuid;
ALTER TABLE public.invoice_payments ADD CONSTRAINT g16_payment_collect_branch_fk
  FOREIGN KEY(shop_id,collected_branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.invoice_handovers ADD COLUMN handover_branch_id uuid;
ALTER TABLE public.invoice_handovers ADD CONSTRAINT g16_handover_branch_fk
  FOREIGN KEY(shop_id,handover_branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.refund_records ADD COLUMN refund_branch_id uuid;
ALTER TABLE public.refund_records ADD CONSTRAINT g16_refund_branch_fk
  FOREIGN KEY(shop_id,refund_branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.invoice_order_partial_returns ADD COLUMN return_branch_id uuid;
ALTER TABLE public.invoice_order_partial_returns ADD CONSTRAINT g16_partial_return_branch_fk
  FOREIGN KEY(shop_id,return_branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.cash_shifts ADD COLUMN branch_id uuid;
ALTER TABLE public.cash_shifts ADD CONSTRAINT g16_cash_shift_branch_fk
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.cash_drawer_events ADD COLUMN branch_id uuid;
ALTER TABLE public.cash_drawer_events ADD CONSTRAINT g16_cash_drawer_branch_fk
  FOREIGN KEY(shop_id,branch_id) REFERENCES public.branches(shop_id,id);
ALTER TABLE public.stock_movements ADD COLUMN location_id uuid;
ALTER TABLE public.stock_movements ADD CONSTRAINT g16_stock_location_fk
  FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id);

-- No arbitrary catalog writer may continue after an approved ACTIVE authority
-- switch. Until every existing writer is routed through the canonical location
-- repository, ACTIVE means checkout/receipt legacy stock writes FAIL CLOSED.
CREATE FUNCTION public.g16_fence_legacy_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.stock_on_hand,NEW.reserved_pieces) IS DISTINCT FROM (OLD.stock_on_hand,OLD.reserved_pieces)
     AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=OLD.shop_id AND a.mode='ACTIVE')
     AND NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  THEN RAISE EXCEPTION 'G16_LEGACY_STOCK_WRITER_FENCED' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g16_legacy_stock_fence BEFORE UPDATE OF stock_on_hand,reserved_pieces
  ON public.catalog_products FOR EACH ROW EXECUTE FUNCTION public.g16_fence_legacy_stock();

-- Narrow SECURITY DEFINER boundaries hold the session/shop membership locks
-- through the caller's transaction. The G16 SQL login never receives access to
-- the sensitive sessions table or membership UPDATE privileges.
CREATE FUNCTION public.g16_assert_actor(
  p_shop uuid,p_user uuid,p_session_hash text,p_role text,p_owner_only boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=pg_catalog,public AS $g16_actor$
DECLARE
  v_role text; v_active boolean; v_revoked timestamptz;
  v_mode text; v_disabled timestamptz; v_until timestamptz;
BEGIN
  IF NOT (session_user='ozzyl_app' OR pg_has_role(session_user,'ozzyl_g16_executor','USAGE'))
     OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR p_session_hash IS NULL OR length(p_session_hash)<16
  THEN RAISE EXCEPTION 'G16_EXECUTOR_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.sessions s
   WHERE s.token_hash=p_session_hash AND s.user_id=p_user AND s.expires_at>clock_timestamp()
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_SESSION_REVOKED' USING ERRCODE='42501'; END IF;
  SELECT m.role,m.active,m.invite_revoked_at,s.subscription_mode,
         s.subscription_disabled_at,s.active_until
    INTO v_role,v_active,v_revoked,v_mode,v_disabled,v_until
  FROM public.memberships m JOIN public.shops s ON s.id=m.shop_id
  WHERE m.shop_id=p_shop AND m.user_id=p_user FOR SHARE OF m,s;
  IF NOT FOUND OR v_active IS DISTINCT FROM true OR v_revoked IS NOT NULL
      OR v_role IS DISTINCT FROM p_role OR (p_owner_only AND v_role<>'OWNER')
  THEN RAISE EXCEPTION 'G16_MEMBERSHIP_REVOKED' USING ERRCODE='42501'; END IF;
  IF v_disabled IS NOT NULL OR (v_mode<>'ONGOING' AND v_until<=clock_timestamp())
  THEN RAISE EXCEPTION 'G16_SUBSCRIPTION_INACTIVE' USING ERRCODE='42501'; END IF;
  RETURN true;
END $g16_actor$;
CREATE FUNCTION public.g16_assert_target_cashier(p_shop uuid,p_target uuid)
  RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=pg_catalog,public AS $g16_target$
BEGIN
  IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  THEN RAISE EXCEPTION 'G16_EXECUTOR_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.memberships m WHERE m.shop_id=p_shop AND m.user_id=p_target
    AND m.role='CASHIER' AND m.active=true AND m.invite_revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_TARGET_NOT_ACTIVE_CASHIER' USING ERRCODE='42501'; END IF;
  RETURN true;
END $g16_target$;
REVOKE ALL ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) FROM PUBLIC,ozzyl_app;
REVOKE ALL ON FUNCTION public.g16_assert_target_cashier(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean)
  TO ozzyl_g16_executor,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_assert_target_cashier(uuid,uuid)
  TO ozzyl_g16_executor;

-- Read-side branch authorization must lock the grant row in the SAME
-- database transaction; an ordinary SELECT is vulnerable to revoke races.
-- This helper is read-only and does not disclose grant/session contents.
CREATE FUNCTION public.g16_lock_active_branch(
  p_shop uuid,p_branch uuid,p_user uuid,p_role text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=pg_catalog,public AS $g16_lock_branch$
BEGIN
  IF NOT (session_user='ozzyl_app' OR
      pg_has_role(session_user,'ozzyl_g16_executor','USAGE'))
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  THEN RAISE EXCEPTION 'G16_EXECUTOR_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.branches
    WHERE shop_id=p_shop AND id=p_branch AND active=true FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'G16_BRANCH_INACTIVE' USING ERRCODE='42501';
  END IF;
  IF p_role='CASHIER' THEN
    PERFORM 1 FROM public.branch_memberships
      WHERE shop_id=p_shop AND branch_id=p_branch AND user_id=p_user
        AND active=true AND revoked_at IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'G16_BRANCH_GRANT_REQUIRED' USING ERRCODE='42501';
    END IF;
  ELSIF p_role<>'OWNER' THEN
    RAISE EXCEPTION 'G16_ROLE_REJECTED' USING ERRCODE='42501';
  END IF;
  RETURN true;
END $g16_lock_branch$;
REVOKE ALL ON FUNCTION public.g16_lock_active_branch(uuid,uuid,uuid,text)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_lock_active_branch(uuid,uuid,uuid,text)
  TO ozzyl_app,ozzyl_g16_executor;

-- All new tenant tables have FORCE-RLS and one shop-id policy; branch ID never
-- replaces the tenant boundary.
DO $g16rls$
DECLARE n text;
BEGIN
  FOREACH n IN ARRAY ARRAY['branches','branch_memberships','g16_branch_access_events',
    'g16_shop_authority','inventory_locations','location_stock','line_location_reservations',
    'branch_transfers','branch_transfer_lines','location_stock_events',
    'g16_command_replays','branch_transfer_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',n);
    EXECUTE format('CREATE POLICY g16_shop_scope ON public.%I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',n);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,ozzyl_app',n);
    EXECUTE format('GRANT SELECT ON public.%I TO ozzyl_app',n);
    EXECUTE format('GRANT SELECT ON public.%I TO ozzyl_g16_executor',n);
  END LOOP;
END $g16rls$;

-- Writes are deliberately restricted to a separate, non-owner executor login
-- with role membership provisioned independently by A00; not generic ozzyl_app.
GRANT INSERT,UPDATE ON public.branches,public.branch_memberships,
  public.g16_shop_authority,public.inventory_locations,public.location_stock,
  public.line_location_reservations,public.branch_transfers,
  public.branch_transfer_lines,public.g16_command_replays
  TO ozzyl_g16_executor;
GRANT INSERT ON public.g16_branch_access_events,public.location_stock_events,
  public.branch_transfer_events TO ozzyl_g16_executor;
GRANT SELECT ON public.memberships,public.shops,public.catalog_products,
  public.invoices,public.invoice_lines,public.cash_shifts,public.stock_movements
  TO ozzyl_g16_executor;
-- Existing MUS variant trigger inspects related variant rows on any product
-- stock update. A read-only trigger dependency, never variant mutation rights.
GRANT SELECT ON public.catalog_product_variants TO ozzyl_g16_executor;
-- Newer A00 Electronics migrations attach a stock-count trigger to catalog_products.
-- It reads only the tracking state and non-sensitive unit state. Do not grant
-- serial/IMEI fields, and never bypass FORCE RLS or broaden app-role rights.
-- Both tables are optional in older 72-migration G16 review baselines.
DO $g16serial$
DECLARE profiles regclass:=to_regclass('public.electronics_product_profiles');
        units regclass:=to_regclass('public.electronics_serial_units');
BEGIN
  IF (profiles IS NULL)<>(units IS NULL) THEN
    RAISE EXCEPTION 'G16_ELECTRONICS_TRIGGER_SCHEMA_INCOMPLETE';
  END IF;
  IF profiles IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM pg_class
      WHERE oid IN(profiles,units) AND NOT (relrowsecurity AND relforcerowsecurity)) THEN
      RAISE EXCEPTION 'G16_ELECTRONICS_TRIGGER_FORCE_RLS_REQUIRED';
    END IF;
    GRANT SELECT(shop_id,product_id,serial_tracking_enabled)
      ON public.electronics_product_profiles TO ozzyl_g16_executor;
    GRANT SELECT(shop_id,product_id,state)
      ON public.electronics_serial_units TO ozzyl_g16_executor;
  END IF;
END $g16serial$;
GRANT INSERT ON public.audit_events TO ozzyl_g16_executor;
-- LOSS recognition uses the existing canonical stock writer, never an
-- independent transfer-only catalog adjustment. No invoice/payment mutation.
GRANT UPDATE(stock_on_hand,updated_at) ON public.catalog_products TO ozzyl_g16_executor;
GRANT INSERT ON public.stock_movements TO ozzyl_g16_executor;
-- No INSERT/UPDATE/DELETE of invoice money, payments or refunds.
-- A00: verify no membership in ozzyl_g16_executor for ozzyl_app.
