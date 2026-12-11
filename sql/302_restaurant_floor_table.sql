-- REST-01a: additive floor/table scaffold for Restaurant/Cafe (default OFF feature).
-- No order, KOT, bill, payment, stock, or ledger authority.
CREATE TABLE IF NOT EXISTS public.restaurant_floors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80 AND name = btrim(name)),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN -32768 AND 32767),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.users(id),
  updated_by UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS restaurant_floors_shop_name_uq
  ON public.restaurant_floors(shop_id, lower(btrim(name))) WHERE active;
CREATE INDEX IF NOT EXISTS restaurant_floors_shop_active_sort
  ON public.restaurant_floors(shop_id, active, sort_order, name, id);

CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  floor_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80 AND name = btrim(name)),
  seats INTEGER NOT NULL DEFAULT 4 CHECK (seats BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'FREE' CHECK (status IN ('FREE','OCCUPIED','BILL_REQUESTED','CLOSED')),
  active BOOLEAN NOT NULL DEFAULT true,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID NOT NULL REFERENCES public.users(id),
  updated_by UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id, id),
  CONSTRAINT restaurant_tables_shop_floor_fk FOREIGN KEY (shop_id, floor_id)
    REFERENCES public.restaurant_floors(shop_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS restaurant_tables_shop_floor_name_uq
  ON public.restaurant_tables(shop_id, floor_id, lower(btrim(name))) WHERE active;
CREATE INDEX IF NOT EXISTS restaurant_tables_shop_floor_active
  ON public.restaurant_tables(shop_id, floor_id, active, status, name, id);

ALTER TABLE public.restaurant_floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_floors FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restaurant_floors_shop_scope ON public.restaurant_floors;
CREATE POLICY restaurant_floors_shop_scope ON public.restaurant_floors FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restaurant_tables_shop_scope ON public.restaurant_tables;
CREATE POLICY restaurant_tables_shop_scope ON public.restaurant_tables FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

REVOKE ALL ON public.restaurant_floors, public.restaurant_tables FROM PUBLIC;
GRANT SELECT, INSERT ON public.restaurant_floors TO ozzyl_app;
GRANT UPDATE(name, sort_order, active, updated_by, updated_at) ON public.restaurant_floors TO ozzyl_app;
GRANT SELECT, INSERT ON public.restaurant_tables TO ozzyl_app;
GRANT UPDATE(floor_id, name, seats, status, active, version, updated_by, updated_at) ON public.restaurant_tables TO ozzyl_app;
