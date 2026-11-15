/**
 * MUS-03 bundle: server-authoritative recipe snapshot + sorted product locks.
 * Intentionally NO invoice/stock writer: A00 must call from canonical checkout,
 * reservation, handover and return transactions with the same scopedTx.
 * NEVER enable Smart Pack QR as a substitute for genuine component stock.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {
  snapshotAuthorizedBundle,planBundleHandover,
  type AuthorizedRecipeComponent,type BundleSaleSnapshot
} from '../../shared/mixed-bundle-fulfilment.js';

type Tx=Pick<PoolClient,'query'>;
type RecipeRow={
  id:string;version:string;active:boolean;kind:string;unit_price_minor:string;
  component_count:number;
};
type ComponentRow={
  product_id:string;selling_unit_id:string;selling_unit_version:string;
  selling_unit_code:string;quantity_per_bundle:string;
  base_units_per_selling_unit:string;allocated_price_minor_per_bundle:string;
};
export class BundleLockError extends Error{
  constructor(public readonly code:string,public readonly statusCode=409){super(code);}
}
function fail(code:string,status=409):never{throw new BundleLockError(code,status);}
export type LockedBundleQuote={
  snapshot:BundleSaleSnapshot;
  componentStockLocks:ReadonlyArray<{productId:string;physicalBaseUnits:string;reservedBaseUnits:string}>;
};
/** Requires outer transaction. Recipe row and component versions are immutable. */
export async function lockAndQuoteBundle(
  tx:Tx,actor:ShopActor,request:{
    recipeId:string;recipeVersion:string;bundleQuantity:string
  }
):Promise<LockedBundleQuote>{
  const shop=actor.shopId;
  const m=await tx.query<{active:boolean;role:string;subscription_mode:string;
    active_until:Date;subscription_disabled_at:Date|null}>(
    `SELECT m.active,m.role,s.subscription_mode,s.active_until,s.subscription_disabled_at
      FROM memberships m JOIN shops s ON s.id=m.shop_id
      WHERE m.shop_id=$1 AND m.user_id=$2 AND m.invite_revoked_at IS NULL
      FOR SHARE OF m,s`,[shop,actor.id]);
  const member=m.rows[0];
  if(!member?.active||!['OWNER','CASHIER'].includes(member.role))
    fail('BUNDLE_FORBIDDEN',403);
  if(member.subscription_disabled_at||
    (member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now()))
    fail('BUNDLE_SUBSCRIPTION_EXPIRED',403);
  const rec=await tx.query<RecipeRow>(
    `SELECT id,version::text,active,kind,unit_price_minor::text,component_count
     FROM product_bundle_recipes WHERE shop_id=$1 AND id=$2 AND version=$3 FOR SHARE`,
    [shop,request.recipeId,request.recipeVersion]);
  const recipe=rec.rows[0];
  if(!recipe?.active||!['FIXED','DYNAMIC'].includes(recipe.kind))
    fail('BUNDLE_RECIPE_NOT_PUBLISHED',422);
  const rows=await tx.query<ComponentRow>(
    `SELECT c.product_id,c.selling_unit_id,c.selling_unit_version::text,
        c.selling_unit_code,c.quantity_per_bundle::text,
        c.base_units_per_selling_unit::text,c.allocated_price_minor_per_bundle::text
     FROM product_bundle_components c
     JOIN product_selling_units u ON u.shop_id=c.shop_id AND u.id=c.selling_unit_id
       AND u.product_id=c.product_id
     WHERE c.shop_id=$1 AND c.recipe_id=$2 AND c.recipe_version=$3
       AND u.active=true AND u.version=c.selling_unit_version
       AND u.base_units_per_unit=c.base_units_per_selling_unit
     ORDER BY c.component_position,c.id FOR SHARE OF c,u`,
    [shop,recipe.id,recipe.version]);
  if(!Number.isSafeInteger(recipe.component_count)||recipe.component_count<1||
     recipe.component_count>50||rows.rows.length!==recipe.component_count)
    fail('BUNDLE_RECIPE_COMPONENT_DRIFT');
  const components:AuthorizedRecipeComponent[]=rows.rows.map(c=>({
    productId:c.product_id,sellingUnitId:c.selling_unit_id,
    sellingUnitVersion:c.selling_unit_version,sellingUnitCode:c.selling_unit_code,
    quantityPerBundle:c.quantity_per_bundle,
    baseUnitsPerSellingUnit:c.base_units_per_selling_unit,
    allocatedPriceMinorPerBundle:c.allocated_price_minor_per_bundle
  }));
  const snapshot=snapshotAuthorizedBundle({
    recipeId:recipe.id,recipeVersion:recipe.version,
    bundleQuantity:request.bundleQuantity,unitPriceMinor:recipe.unit_price_minor,
    components
  });
  // Product locks sorted by UUID, exactly once even for multiple unit profiles.
  const balances:LockedBundleQuote['componentStockLocks'][number][]=[];
  for(const need of snapshot.stockTotals){
    const p=await tx.query<{id:string;active:boolean;track_stock:boolean;
      stock_on_hand:string;reserved_pieces:string}>(
      `SELECT id,active,track_stock,stock_on_hand::text,reserved_pieces::text
       FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
      [shop,need.productId]);
    const found=p.rows[0];
    if(!found?.active||!found.track_stock)fail('BUNDLE_COMPONENT_UNTRACKED',422);
    const physical=BigInt(found.stock_on_hand),reserved=BigInt(found.reserved_pieces);
    if(physical<0n||reserved<0n||reserved>physical)fail('BUNDLE_STOCK_INTEGRITY');
    if(physical-reserved<BigInt(need.totalBaseUnits))fail('BUNDLE_COMPONENT_OUT_OF_STOCK');
    balances.push({productId:need.productId,
      physicalBaseUnits:found.stock_on_hand,reservedBaseUnits:found.reserved_pieces});
  }
  return {snapshot,componentStockLocks:Object.freeze(balances.map(x=>Object.freeze(x)))};
}
/**
 * Return a canonical-writer handover patch; NO direct stock mutation.
 * A00 must verify order-line reservation, lock invoice/idempotency evidence,
 * call planBundleHandover, and feed componentDebits to existing signed SALE
 * movement writer in SAME transaction, keyed by actual handover event.
 */
export function makeBundleHandoverPatch(input:{
  snapshot:BundleSaleSnapshot;alreadyDeliveredBundles:string;deliverBundles:string
}){
  return planBundleHandover(input);
}
