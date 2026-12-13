-- REST-07: versioned, immutable Restaurant recipe -> ingredient mapping.
-- This creates NO stock posting authority. All figures are exact integer
-- canonical base units (PCS or gram/ml/mm), not floating-point quantities.
CREATE TABLE public.restaurant_recipe_versions(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 menu_product_id uuid NOT NULL,
 version integer NOT NULL CHECK(version BETWEEN 1 AND 2147483647),
 component_count integer NOT NULL CHECK(component_count BETWEEN 1 AND 30),
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 published_by uuid NOT NULL REFERENCES public.users(id),
 published_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(shop_id,menu_product_id,version),
 FOREIGN KEY(shop_id,menu_product_id) REFERENCES public.catalog_products(shop_id,id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE public.restaurant_recipe_components(
 shop_id uuid NOT NULL,
 menu_product_id uuid NOT NULL,
 recipe_version integer NOT NULL,
 position integer NOT NULL CHECK(position BETWEEN 0 AND 29),
 ingredient_product_id uuid NOT NULL,
 unit_code text NOT NULL CHECK(unit_code IN ('PCS','KG','G','L','ML','M','CM')),
 base_units_per_portion bigint NOT NULL CHECK(base_units_per_portion BETWEEN 1 AND 1000000000),
 PRIMARY KEY(shop_id,menu_product_id,recipe_version,position),
 UNIQUE(shop_id,menu_product_id,recipe_version,ingredient_product_id),
 FOREIGN KEY(shop_id,menu_product_id,recipe_version)
  REFERENCES public.restaurant_recipe_versions(shop_id,menu_product_id,version)
  ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,ingredient_product_id)
  REFERENCES public.catalog_products(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(menu_product_id<>ingredient_product_id)
);
CREATE TABLE public.restaurant_recipe_current(
 shop_id uuid NOT NULL,
 menu_product_id uuid NOT NULL,
 recipe_version integer NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483647),
 published_by uuid NOT NULL REFERENCES public.users(id),
 updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(shop_id,menu_product_id),
 FOREIGN KEY(shop_id,menu_product_id,recipe_version)
  REFERENCES public.restaurant_recipe_versions(shop_id,menu_product_id,version)
  ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX restaurant_recipe_ingredients_by_product
 ON public.restaurant_recipe_components(shop_id,ingredient_product_id);

-- Protect publication/ingredients even from accidental app-level DML.
CREATE FUNCTION public.restaurant_recipe_immutable_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'RESTAURANT_RECIPE_IMMUTABLE' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER restaurant_recipe_version_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_recipe_versions FOR EACH ROW EXECUTE FUNCTION public.restaurant_recipe_immutable_guard();
CREATE TRIGGER restaurant_recipe_component_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_recipe_components FOR EACH ROW EXECUTE FUNCTION public.restaurant_recipe_immutable_guard();

ALTER TABLE public.restaurant_recipe_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_recipe_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_recipe_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_recipe_components FORCE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_recipe_current ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_recipe_current FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_recipe_versions_shop ON public.restaurant_recipe_versions FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_recipe_components_shop ON public.restaurant_recipe_components FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_recipe_current_shop ON public.restaurant_recipe_current FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_recipe_versions,public.restaurant_recipe_components,
 public.restaurant_recipe_current FROM PUBLIC;
GRANT SELECT,INSERT ON public.restaurant_recipe_versions,public.restaurant_recipe_components,
 public.restaurant_recipe_current TO ozzyl_app;
GRANT UPDATE(recipe_version,revision,published_by,updated_at)
 ON public.restaurant_recipe_current TO ozzyl_app;
