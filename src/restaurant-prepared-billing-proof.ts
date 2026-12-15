/** REST-09H: narrow prepared-food billing witness (default OFF).
 * Uses original KOT, committed physical source, and immutable GL source link.
 * Never reconstruct historical recipe from mutable catalog values. No cost
 * amount is returned to a Cashier.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {verifyKotEvidence} from './restaurant-kot-ingredient-evidence.js';
import {restaurantIngredientReadinessEnabled} from './restaurant-ingredient-readiness.js';

const fail=(code:string):never=>{throw new HttpError(409,code,'Restaurant Recipe Stock/COGS source যাচাই হয়নি; Bill বন্ধ আছে');};
export const restaurantPreparedBillingEnabled=()=>restaurantIngredientReadinessEnabled()&&
 process.env.OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED==='true';

export async function assertPreparedRestaurantBillingProofTx(
 tx:Pick<PoolClient,'query'>,shopId:string,ticketId:string,
 requestedMenuProductIds:readonly string[]
):Promise<void>{
 if(!restaurantPreparedBillingEnabled())fail('RESTAURANT_PREPARED_BILLING_DISABLED');
 if(!ticketId||requestedMenuProductIds.length<1||requestedMenuProductIds.length>50)
  fail('RESTAURANT_PREPARED_BILL_ITEMS_INVALID');
 const authority=await tx.query<{enabled:boolean}>(`
   SELECT enabled FROM restaurant_ingredient_posting_authority WHERE shop_id=$1`,[shopId]);
 if(authority.rows[0]?.enabled!==true)fail('RESTAURANT_PREPARED_POSTING_DISABLED');
 const kot=await tx.query<{id:string;snapshot_sha256:string;snapshot_json:unknown}>(`
   SELECT id,snapshot_sha256,snapshot_json FROM restaurant_kitchen_dispatches
   WHERE shop_id=$1 AND ticket_id=$2`,[shopId,ticketId]);
 const original=kot.rows[0];
 if(!original)fail('RESTAURANT_PREPARED_KOT_MISSING');
 const snap=original.snapshot_json as {ingredientEvidence?:unknown};
 if(!snap?.ingredientEvidence)fail('RESTAURANT_PREPARED_KOT_SOURCE_MISSING');
 let proof:ReturnType<typeof verifyKotEvidence>;
 try{proof=verifyKotEvidence(snap.ingredientEvidence);}
 catch{fail('RESTAURANT_PREPARED_KOT_DRIFT');}
 const {plan,sha256}=proof!;
 if(!plan.complete||plan.missingItems.length||plan.recipes.length<1||
    plan.recipes.length>50)fail('RESTAURANT_PREPARED_KOT_INCOMPLETE');
 const allowed=new Set(requestedMenuProductIds);
 const sourceMenu=new Set(plan.recipes.map(r=>r.menuProductId));
 if(allowed.size!==sourceMenu.size||[...sourceMenu].some(id=>!allowed.has(id)))
  fail('RESTAURANT_PREPARED_MENU_MISMATCH');
 const ids=new Set<string>();
 for(const r of plan.recipes){
  if(ids.has(r.ticketItemId)||!Number.isSafeInteger(r.portions)||r.portions<1)
    fail('RESTAURANT_PREPARED_ITEM_INCONSISTENT');
  ids.add(r.ticketItemId);
 }
 // Reads are inside original bill transaction with the ticket row FOR UPDATE
 // already held by REST05, and the prepared writer also takes that lock.
 const portions=await tx.query<{ticket_item_id:string;posted:string;missing_gl:string;drift:string}>(`
   SELECT p.ticket_item_id,
    COALESCE(sum(p.newly_prepared_portions),0)::text AS posted,
    count(*) FILTER (WHERE l.batch_id IS NULL)::text AS missing_gl,
    count(*) FILTER (WHERE b.kitchen_dispatch_id<>$3::uuid
      OR b.original_kot_sha256<>$4::text OR b.ingredient_evidence_sha256<>$5::text)::text AS drift
   FROM restaurant_preparation_portions p
   JOIN restaurant_preparation_batches b ON b.shop_id=p.shop_id AND b.id=p.batch_id
   LEFT JOIN restaurant_preparation_journal_links l ON l.shop_id=b.shop_id AND l.batch_id=b.id
   WHERE p.shop_id=$1 AND p.ticket_id=$2 GROUP BY p.ticket_item_id`,
   [shopId,ticketId,original.id,original.snapshot_sha256,sha256]);
 if(portions.rows.length!==ids.size)fail('RESTAURANT_PREPARED_ITEM_COUNT_MISMATCH');
 const prepared=new Map(portions.rows.map(r=>[r.ticket_item_id,r]));
 for(const r of plan.recipes){
  const row=prepared.get(r.ticketItemId);
  if(!row||row.posted!==String(r.portions)||row.missing_gl!=='0'||row.drift!=='0')
   fail('RESTAURANT_PREPARED_INCOMPLETE_OR_UNPOSTED');
 }
 // Every committed ingredient and its GL receipt must match the stock/cost
 // source, not just one valid line in an otherwise compromised batch.
 const batches=await tx.query<{id:string;original_kot_sha256:string;
  ingredient_evidence_sha256:string;kitchen_dispatch_id:string;
  amount_minor:string|null;receipt_digest:string|null;source_digest:string|null;
  counted:string;matched:string;source_cost:string}>(`
 SELECT b.id,b.original_kot_sha256,b.ingredient_evidence_sha256,b.kitchen_dispatch_id,
  l.amount_minor::text,l.receipt_digest,l.source_digest,
  (SELECT count(*)::text FROM restaurant_preparation_ingredients i
   WHERE i.shop_id=b.shop_id AND i.batch_id=b.id) AS counted,
  (SELECT count(*)::text FROM restaurant_preparation_ingredients i
   JOIN stock_movements m ON m.shop_id=i.shop_id AND m.id=i.stock_movement_id
   JOIN cogs_stock_events c ON c.shop_id=i.shop_id AND c.id=i.cogs_stock_event_id
   WHERE i.shop_id=b.shop_id AND i.batch_id=b.id
     AND m.product_id=i.product_id AND m.kind='OUT'
     AND m.location_id=i.source_location_id AND m.delta_pieces=-i.consumed_base_units
     AND c.stock_movement_id=m.id AND c.product_id=i.product_id
     AND c.cost_minor=i.verified_cost_minor AND c.unknown_reason IS NULL
     AND jsonb_typeof(c.source_evidence)='array'
     AND encode(sha256(convert_to(c.source_evidence::text,'UTF8')),'hex')
         =i.original_cost_source_digest) AS matched,
  (SELECT COALESCE(sum(i.verified_cost_minor::numeric),0)::text
    FROM restaurant_preparation_ingredients i
    WHERE i.shop_id=b.shop_id AND i.batch_id=b.id) AS source_cost
 FROM restaurant_preparation_batches b
 LEFT JOIN restaurant_preparation_journal_links l ON l.shop_id=b.shop_id AND l.batch_id=b.id
 WHERE b.shop_id=$1 AND b.ticket_id=$2 ORDER BY b.id LIMIT 201`,[shopId,ticketId]);
 if(batches.rows.length<1||batches.rows.length>200)
  fail('RESTAURANT_PREPARED_BATCH_BOUND');
 for(const b of batches.rows){
  if(b.original_kot_sha256!==original.snapshot_sha256||
     b.ingredient_evidence_sha256!==sha256||b.kitchen_dispatch_id!==original.id||
     b.amount_minor===null||b.amount_minor!==b.source_cost||
     b.counted==='0'||b.counted!==b.matched||
     !/^[a-f0-9]{64}$/.test(b.receipt_digest??'')||
     !/^[a-f0-9]{64}$/.test(b.source_digest??''))
   fail('RESTAURANT_PREPARED_SOURCE_OR_GL_DRIFT');
 }
}
