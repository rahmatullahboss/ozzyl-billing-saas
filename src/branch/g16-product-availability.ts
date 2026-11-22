import {g16Fail,g16PrincipalTx,type G16Principal,type G16Tx} from './g16-common.js';

/** Physical availability by authorized location, not a reservation or sale authorization.
 * Missing evidence remains unknown; no shop-wide fallback or second stock authority.
 * Caller uses REPEATABLE READ so mode, product and location data share one snapshot.
 */
export async function g16ProductAvailabilityTx(tx:G16Tx,p:G16Principal,productId:string){
  await g16PrincipalTx(tx,p);
  const shop=p.actor.shopId;
  const mode=await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shop]);
  if(mode.rows[0]?.mode!=='ACTIVE')g16Fail('G16_AUTHORITY_NOT_ACTIVE');
  const product=await tx.query<{id:string;name:string;unitCode:string;active:boolean;tracked:boolean}>(`
    SELECT id,name,unit_code AS "unitCode",active,track_stock AS tracked
    FROM catalog_products WHERE shop_id=$1 AND id=$2`,[shop,productId]);
  const sku=product.rows[0];
  if(!sku)g16Fail('G16_PRODUCT_NOT_FOUND',404);
  if(!sku.active||!sku.tracked)g16Fail('G16_TRACKED_ACTIVE_PRODUCT_REQUIRED',422);
  const rows=await tx.query(`SELECT l.id AS "locationId",l.name AS "locationName",l.kind,
    b.id AS "branchId",b.name AS "branchName",
    s.physical_base::text AS "physicalBase",s.reserved_base::text AS "reservedBase",
    CASE WHEN s.location_id IS NULL THEN NULL WHEN l.kind='QUARANTINE' THEN '0'
      ELSE (s.physical_base-s.reserved_base)::text END AS "unreservedUsableBase",
    CASE WHEN s.location_id IS NULL THEN 'NO_BALANCE'
      WHEN EXISTS(SELECT 1 FROM location_stock_events e WHERE e.shop_id=s.shop_id
        AND e.location_id=s.location_id AND e.product_id=s.product_id
        AND e.source_kind IN('CUTOVER','GRN','TRANSFER_ACCEPT','TRANSFER_RETURN'))
      THEN 'ORIGINAL_SOURCE_PRESENT' ELSE 'SOURCE_UNPROVEN' END AS evidence
    FROM inventory_locations l
    LEFT JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
    LEFT JOIN location_stock s ON s.shop_id=l.shop_id AND s.location_id=l.id AND s.product_id=$2
    WHERE l.shop_id=$1 AND l.active AND (l.branch_id IS NULL OR b.active)
      AND ($4='OWNER' OR (b.id IS NOT NULL AND EXISTS(
        SELECT 1 FROM branch_memberships m WHERE m.shop_id=l.shop_id
          AND m.branch_id=b.id AND m.user_id=$3 AND m.active)))
    ORDER BY b.code NULLS LAST,l.code,l.id`,[shop,productId,p.actor.id,p.actor.role]);
  return {product:sku,locations:rows.rows,scope:'AUTHORIZED_ACTIVE_LOCATIONS_ONLY' as const,
    reservationGuaranteed:false as const};
}
