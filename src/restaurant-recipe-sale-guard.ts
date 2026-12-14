/** REST-08 safety boundary: no canonical invoice may post a recipe-linked
 * menu item without a verified ingredient Stock/COGS writer + reversal.
 * Invoked from ORIGINAL /bills transaction, regardless of whether the
 * caller supplies Restaurant ticket linkage. No secondary money writer.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {restaurantRecipeEnabled} from './restaurant-recipe-repository.js';
type Tx=Pick<PoolClient,'query'>;

export async function assertRestaurantRecipeSaleSafeTx(
 tx:Tx,shopId:string,productIds:readonly (string|null|undefined)[]
):Promise<void>{
 if(!restaurantRecipeEnabled())return;
 const ids=[...new Set(productIds.filter((x):x is string=>typeof x==='string'&&!!x))].sort();
 if(!ids.length)return;
 // All checkouts take a SHARED shop fence; an Owner recipe publication
 // requires EXCLUSIVE. This is linearizable even on the first recipe row
 // (no row exists to lock), and allows independent cashiers in parallel.
 await tx.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('restaurant-recipe-shop:'||$1::text,0))",[shopId]);
 const mapped=await tx.query<{menu_product_id:string}>(`
  SELECT menu_product_id FROM restaurant_recipe_current
  WHERE shop_id=$1 AND menu_product_id=ANY($2::uuid[]) LIMIT 1`,[shopId,ids]);
 if(mapped.rowCount)throw new HttpError(409,'RESTAURANT_INGREDIENT_POSTING_NOT_READY',
  'Recipe দেওয়া খাবারের Ingredient Stock/COGS posting চালু হয়নি। নিরাপদ Stock writer ছাড়া Bill করা যাবে না');
}
