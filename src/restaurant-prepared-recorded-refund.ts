/** REST-09M: Owner-only cooked-food full RECORDED refund.
 * Independently disabled by HTTP and PG18 authority by default.
 * No actual cash payout, bank settlement, raw ingredient return or COGS
 * reversal is performed here. SQL348 runs original GL264 source checks.
 */
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';
import {sessionTokenHash} from './auth.js';

export const restaurantPreparedRefundEnabled=()=>
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED==='true';

export type RestaurantRecordedRefundInput={
 expectedTotalMinor:number;method:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE';
 reason:string;reference?:string|null
};
export async function recordRestaurantPreparedFullRefund(
 shopId:string,invoiceId:string,actorId:string,sessionToken:string,
 requestKey:string,input:RestaurantRecordedRefundInput
){
 if(!restaurantPreparedRefundEnabled())
  throw new RestaurantTicketError(503,'RESTAURANT_PREPARED_REFUND_DISABLED',
   'Restaurant Refund বর্তমানে বন্ধ আছে');
 return scopedTx(shopId,async tx=>{
  // Original chart role authorization verifies the raw token against its
  // database SHA256. This is LOCAL to the transaction: pooled sessions cannot
  // leak the original Owner bearer to another shop.
  const signed=sessionTokenHash(sessionToken);
  await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[sessionToken]);
  const result=await tx.query<{
   refund_id:string;invoice_reversal_id:string;recorded_refund_gl_id:string;
   exact_replay:boolean;recorded_only:boolean;raw_ingredient_restored:boolean
  }>(`
   SELECT refund_id,invoice_reversal_id,recorded_refund_gl_id,
     exact_replay,recorded_only,raw_ingredient_restored
   FROM public.restaurant_record_full_prepared_refund(
     $1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,
     $6::bigint,$7::text,$8::text,$9::text)`,
   [shopId,invoiceId,actorId,signed,requestKey,input.expectedTotalMinor,
    input.method,input.reason.trim(),input.reference?.trim()??null]);
  const receipt=result.rows[0];
  if(!receipt||receipt.recorded_only!==true||receipt.raw_ingredient_restored!==false||
    !receipt.refund_id||!receipt.invoice_reversal_id||!receipt.recorded_refund_gl_id)
   throw new RestaurantTicketError(409,'RESTAURANT_REFUND_RECEIPT_UNVERIFIED',
    'Original Refund, GL বা Non-restocking Receipt পাওয়া যায়নি');
  return {
   invoiceId,refundId:receipt.refund_id,
   invoiceReversalJournalId:receipt.invoice_reversal_id,
   recordedRefundJournalId:receipt.recorded_refund_gl_id,
   exactReplay:receipt.exact_replay===true,
   recordedOnly:true as const,rawIngredientRestored:false as const,
   externalBankOrCashSettlementConfirmed:false as const,
   refundMethod:input.method,refundedAmountMinor:String(input.expectedTotalMinor)
  };
 });
}
