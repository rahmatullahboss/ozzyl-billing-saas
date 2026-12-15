/** REST-08 safety boundary: no canonical invoice may post a recipe-linked
 * menu item without a verified ingredient Stock/COGS writer + reversal.
 * Invoked from ORIGINAL /bills transaction, regardless of whether the
 * caller supplies Restaurant ticket linkage. No secondary money writer.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {assertPreparedRestaurantBillingProofTx} from './restaurant-prepared-billing-proof.js';
type Tx=Pick<PoolClient,'query'>;

export async function assertRestaurantRecipeSaleSafeTx(
 tx:Tx,shopId:string,productIds:readonly (string|null|undefined)[],sourceTicketId?:string|null
):Promise<boolean>{
 // Safety must apply to every stored published Recipe even if the Owner
 // temporarily disables Recipe editing or the Restaurant UI feature flag.
 // A feature toggle is NOT permission to sell already Recipe-mapped stock
 // without its original prepared-ingredient physical and GL evidence.
 const ids=[...new Set(productIds.filter((x):x is string=>typeof x==='string'&&!!x))].sort();
 if(!ids.length)return false;
 // All checkouts take a SHARED shop fence; an Owner recipe publication
 // requires EXCLUSIVE. This is linearizable even on the first recipe row
 // (no row exists to lock), and allows independent cashiers in parallel.
 await tx.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('restaurant-recipe-shop:'||$1::text,0))",[shopId]);
 const mapped=await tx.query<{menu_product_id:string}>(`
  SELECT menu_product_id FROM restaurant_recipe_current
  WHERE shop_id=$1 AND menu_product_id=ANY($2::uuid[]) ORDER BY menu_product_id LIMIT 51`,[shopId,ids]);
 if(!mapped.rowCount)return false;
 // Normal Retail/POS checkout is still NEVER allowed to claim KOT physical
 // ingredient stock without a trusted Restaurant ticket.
 if(!sourceTicketId)throw new HttpError(409,'RESTAURANT_INGREDIENT_POSTING_NOT_READY',
  'Recipe দেওয়া খাবারের জন্য নিরাপদ Restaurant Ticket ও Stock/GL receipt প্রয়োজন');
 // Non-recipe ticket items are not ingredient-backed and must not be
 // confused with the immutable Recipe KOT scope.
 await assertPreparedRestaurantBillingProofTx(tx,shopId,sourceTicketId,
   mapped.rows.map(row=>row.menu_product_id));
 return true;
}
