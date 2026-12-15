/** REST09E: owner-only PREPARED acknowledgment, not a billing unlock.
 * This service is disabled until BOTH HTTP and privileged DB authorities
 * explicitly enable it. Every source and physical movement is one scoped TX.
 */
import {scopedTx} from './db.js';
import {sessionTokenHash} from './auth.js';
import {authorizeWrite,RestaurantTicketError,type Actor} from './restaurant-ticket-repository.js';
import {requireRestaurantTransactionalActivation} from './restaurant-transactional-access.js';
import {restaurantIngredientReadinessEnabled} from './restaurant-ingredient-readiness.js';
import {verifyKotEvidence} from './restaurant-kot-ingredient-evidence.js';
import {planKotPreparedPortions} from './restaurant-kot-consumption-plan.js';

export type PrepareRestaurantInput={
 sourceLocationId:string;requestKey:string;
 items:Array<{ticketItemId:string;portions:number}>;
};
export const restaurantPreparedWriterEnabled=()=>restaurantIngredientReadinessEnabled()&&
 process.env.OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED==='true';

/** A read-only Owner presentation hint; never posting authority. The SQL
 * definer rechecks this authority and every original source inside its TX.
 * This function intentionally reports false if platform release is OFF. */
export async function readRestaurantPreparedCapability(shopId:string){
 if(!restaurantPreparedWriterEnabled())return {postingAvailable:false};
 return scopedTx(shopId,async tx=>{
  const result=await tx.query<{enabled:boolean}>(`
   SELECT enabled FROM restaurant_ingredient_posting_authority WHERE shop_id=$1`,
   [shopId]);
  return {postingAvailable:result.rows[0]?.enabled===true};
 });
}

const fail=(code:string,message:string,status=409):never=>{
 throw new RestaurantTicketError(status,code,message);
};
export async function confirmRestaurantPreparedIngredients(
 actor:Actor,ticketId:string,input:PrepareRestaurantInput,rawSessionToken:string
){
 if(!restaurantPreparedWriterEnabled())fail('RESTAURANT_PREPARED_WRITER_DISABLED','Kitchen Stock posting এখনো সক্রিয় নয়',503);
 if(actor.role!=='OWNER')fail('RESTAURANT_PREPARED_OWNER_ONLY','শুধু Owner রান্না হওয়া Stock নিশ্চিত করতে পারবেন',403);
 if(!rawSessionToken||sessionTokenHash(rawSessionToken)!==actor.sessionHash)
  fail('RESTAURANT_PREPARED_SESSION_MISMATCH','Owner Session যাচাই হয়নি',403);
 return scopedTx(actor.shopId,async tx=>{
  await authorizeWrite(tx,actor);
  await requireRestaurantTransactionalActivation(tx,actor,true);
  // Original signed Owner bearer is transaction-local, never persisted in a
  // journal/source row. Required by existing GL257 forced owner RLS.
  await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[rawSessionToken]);
  // Hold the ticket row lock across prior-portions read, source checks and
  // restricted SQL mutation. Never trust client-provided previous counts.
  const ticket=await tx.query<{status:string}>(`
    SELECT status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,ticketId]);
  if(!ticket.rows[0])fail('RESTAURANT_PREPARED_TICKET_NOT_FOUND','Restaurant Ticket পাওয়া যায়নি',404);
  const dispatch=await tx.query<{snapshot_json:unknown}>(`
    SELECT snapshot_json FROM restaurant_kitchen_dispatches WHERE shop_id=$1 AND ticket_id=$2`,
    [actor.shopId,ticketId]);
  const saved=dispatch.rows[0]?.snapshot_json as {ingredientEvidence?:unknown}|undefined;
  if(!saved||saved.ingredientEvidence===undefined||saved.ingredientEvidence===null)
   throw new RestaurantTicketError(409,'RESTAURANT_PREPARED_KOT_SOURCE_MISSING',
    'মূল KOT Recipe evidence পাওয়া যায়নি');
  verifyKotEvidence(saved.ingredientEvidence);
  // For exact request-key replay exclude that already committed batch from
  // the planner's cumulative sum. The SQL definer still validates the
  // immutable fingerprint, every movement, cost digest and original actor.
  // Without this exclusion a fully prepared KOT falsely fails before the
  // database's exact-once receipt can be returned.
  const prior=await tx.query<{id:string}>(`
    SELECT id FROM restaurant_preparation_batches
    WHERE shop_id=$1 AND ticket_id=$2 AND request_key=$3`,
    [actor.shopId,ticketId,input.requestKey]);
  const previous=await tx.query<{ticket_item_id:string;portions:string}>(`
    SELECT p.ticket_item_id,sum(p.newly_prepared_portions)::text AS portions
    FROM restaurant_preparation_portions p
    WHERE p.shop_id=$1 AND p.ticket_id=$2
      AND ($3::uuid IS NULL OR p.batch_id<>$3::uuid)
    GROUP BY p.ticket_item_id`,
    [actor.shopId,ticketId,prior.rows[0]?.id??null]);
  const sorted=[...input.items].sort((a,b)=>a.ticketItemId.localeCompare(b.ticketItemId));
  const plan=planKotPreparedPortions(saved.ingredientEvidence,
    previous.rows.map(x=>({ticketItemId:x.ticket_item_id,portions:Number(x.portions)})),sorted);
  // The pure planner has no posting authority. The SQL definer rechecks KOT,
  // actor/session, location, epoch, cumulative count and original cost itself.
  const authority=await tx.query<{epoch:string;mode:string}>(`
    SELECT epoch::text,mode FROM g16_shop_authority WHERE shop_id=$1`,[actor.shopId]);
  const current=authority.rows[0];
  if(current?.mode!=='ACTIVE')fail('RESTAURANT_PREPARED_G16_REQUIRED','G16 Location Stock সক্রিয় নয়');
  const r=await tx.query<{batch_id:string;exact_replay:boolean;total_verified_cost_minor:string}>(`
    SELECT batch_id,exact_replay,total_verified_cost_minor::text
    FROM public.restaurant_post_prepared_ingredients(
      $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::bigint,$7::text,$8::jsonb)`,
    [actor.shopId,ticketId,input.sourceLocationId,actor.id,actor.sessionHash,
     current.epoch,input.requestKey,JSON.stringify(sorted)]);
  if(!r.rows[0])fail('RESTAURANT_PREPARED_NO_RECEIPT','Stock posting receipt পাওয়া যায়নি');
  // Force the SQL346 DEFERRABLE GL source receipt in this SAME transaction.
  // If account mapping, source or journal validation fails, stock rolls back.
  await tx.query('SET CONSTRAINTS restaurant_prepared_cogs_journal_deferred IMMEDIATE');
  const linked=await tx.query<{journal_id:string;amount_minor:string;receipt_digest:string}>(`
    SELECT journal_id,amount_minor::text,receipt_digest
    FROM restaurant_preparation_journal_links WHERE shop_id=$1 AND batch_id=$2`,
    [actor.shopId,r.rows[0].batch_id]);
  const journal=linked.rows[0];
  if(!journal||journal.amount_minor!==r.rows[0].total_verified_cost_minor)
    fail('RESTAURANT_PREPARED_GL_UNVERIFIED','মূল Stock খরচের GL Journal মেলেনি');
  return {batchId:r.rows[0].batch_id,exactReplay:r.rows[0].exact_replay,
   ingredientEvidenceSha256:plan.kotIngredientEvidenceSha256,
   consumedBaseUnits:plan.ingredients,
   verifiedStockPosted:true,verifiedPhysicalCostRecorded:true,
   verifiedCostMinor:r.rows[0].total_verified_cost_minor,
   glPosted:true,journalId:journal.journal_id,journalReceiptDigest:journal.receipt_digest,
   foodWasteClassified:false,checkoutUnlocked:false};
 });
}

/** Read-only KOT preparation progress; the original signed KOT is the
 * quantity authority. Owner UI can show remaining quantities, not guess
 * from a prior local state. SQL poster still rechecks everything under locks.
 */
export async function readRestaurantPreparationProgress(shopId:string,ticketId:string){
 return scopedTx(shopId,async tx=>{
  const kot=await tx.query<{snapshot_json:unknown}>(`
   SELECT snapshot_json FROM restaurant_kitchen_dispatches
   WHERE shop_id=$1 AND ticket_id=$2`,[shopId,ticketId]);
  const data=kot.rows[0]?.snapshot_json as {ingredientEvidence?:unknown}|undefined;
  if(!data?.ingredientEvidence)
   fail('RESTAURANT_PREPARED_KOT_SOURCE_MISSING','মূল KOT Recipe evidence পাওয়া যায়নি',404);
  const {plan,sha256}=verifyKotEvidence(data!.ingredientEvidence);
  if(!plan.complete||plan.missingItems.length||plan.recipes.length<1)
   fail('RESTAURANT_PREPARED_KOT_INCOMPLETE','KOT Recipe সম্পূর্ণ নয়');
  const previous=await tx.query<{ticket_item_id:string;prepared:string;missing_gl:string}>(`
   SELECT p.ticket_item_id,sum(p.newly_prepared_portions)::text AS prepared,
     count(*) FILTER(WHERE j.batch_id IS NULL)::text AS missing_gl
   FROM restaurant_preparation_portions p
   JOIN restaurant_preparation_batches b
    ON b.shop_id=p.shop_id AND b.id=p.batch_id
   LEFT JOIN restaurant_preparation_journal_links j
    ON j.shop_id=b.shop_id AND j.batch_id=b.id
   WHERE p.shop_id=$1 AND p.ticket_id=$2
   GROUP BY p.ticket_item_id`,[shopId,ticketId]);
  const prepared=new Map(previous.rows.map(row=>[row.ticket_item_id,row]));
  const original=new Set(plan.recipes.map(r=>r.ticketItemId));
  if(previous.rows.some(row=>!original.has(row.ticket_item_id)))
   fail('RESTAURANT_PREPARED_PORTION_HISTORY_DRIFT','KOT Portion history মূল Recipe-এর সঙ্গে মেলেনি');
  const portions=plan.recipes.map(r=>{
   const previousRow=prepared.get(r.ticketItemId);
   const n=previousRow?Number(previousRow.prepared):0;
   if(!Number.isSafeInteger(n)||n<0||n>r.portions||
      (previousRow&&previousRow.missing_gl!=='0'))
    fail('RESTAURANT_PREPARED_PORTION_HISTORY_DRIFT','KOT Portion/GL history মেলেনি');
   return {ticketItemId:r.ticketItemId,menuName:r.menuName,
    originalPortions:r.portions,preparedPortions:n,remainingPortions:r.portions-n};
  });
  return {ticketId,kotIngredientEvidenceSha256:sha256,
   portions,fullyPrepared:portions.every(r=>r.remainingPortions===0),
   glSourceReconciled:true as const,previewOnly:true as const};
 },{isolation:'REPEATABLE READ',readOnly:true});
}

export type RestaurantWasteInput={
 expectedVersion:number;requestKey:string;reason:string;
};
/** Owner-only explicit KOT disposal. Cooked ingredients remain consumed;
 * recorded Food Cost remains an expense and is classified as wastage.
 * No physical reverse/return, no customer refund is performed here.
 */
export async function cancelRestaurantPreparedFoodAsWaste(
 actor:Actor,ticketId:string,input:RestaurantWasteInput,rawSessionToken:string
){
 if(!restaurantPreparedWriterEnabled())
  fail('RESTAURANT_FOOD_WASTE_DISABLED','Kitchen food-waste disposal চালু নেই',503);
 if(actor.role!=='OWNER')
  fail('RESTAURANT_FOOD_WASTE_OWNER_ONLY','শুধু Owner খাবার নষ্টের হিসাব অনুমোদন করতে পারবেন',403);
 if(!rawSessionToken||sessionTokenHash(rawSessionToken)!==actor.sessionHash)
  fail('RESTAURANT_FOOD_WASTE_SESSION_INVALID','Owner Session যাচাই হয়নি',403);
 return scopedTx(actor.shopId,async tx=>{
  await authorizeWrite(tx,actor);
  await requireRestaurantTransactionalActivation(tx,actor,true);
  const r=await tx.query<{ticket_id:string;exact_replay:boolean;
    wasted_batches:number;wasted_cost_minor:string}>(`
    SELECT ticket_id,exact_replay,wasted_batches,wasted_cost_minor::text
    FROM public.restaurant_cancel_prepared_food_as_waste(
      $1::uuid,$2::uuid,$3::uuid,$4::text,$5::bigint,$6::text,$7::text)`,
    [actor.shopId,ticketId,actor.id,actor.sessionHash,input.expectedVersion,
      input.requestKey,input.reason.trim()]);
  if(!r.rows[0])
   fail('RESTAURANT_WASTE_RECEIPT_MISSING','নষ্ট খাবারের মূল হিসাব পাওয়া যায়নি');
  return {ticketId:r.rows[0].ticket_id,exactReplay:r.rows[0].exact_replay,
    wastedBatches:r.rows[0].wasted_batches,
    retainedFoodCostMinor:r.rows[0].wasted_cost_minor,
    returnedRawIngredients:false,refundRecorded:false,glCostReversed:false};
 });
}
