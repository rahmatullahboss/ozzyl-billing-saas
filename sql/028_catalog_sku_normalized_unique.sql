-- 028: One nonblank SKU per shop, case/space insensitive.
-- Existing product NAME uniqueness was already enforced; SKU was not.
-- Preflight prevents silent choice or mutation of conflicting legacy products.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM catalog_products
    WHERE sku IS NOT NULL AND btrim(sku) <> ''
    GROUP BY shop_id, lower(btrim(sku))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'catalog SKU duplicates exist: resolve with owner review before migration 028'
      USING ERRCODE = '23505';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS catalog_products_shop_sku_normalized_key
ON catalog_products (shop_id, lower(btrim(sku)))
WHERE sku IS NOT NULL AND btrim(sku) <> '';
