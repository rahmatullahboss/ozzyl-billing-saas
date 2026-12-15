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

/** Presentation hint only. A true result is not posting authority:
 * SQL348 rechecks original invoice/payment, session, DB switch and GL
 * under the same invoice row lock for every recorded-refund request. */
export async function readRestaurantPreparedRefundCapability(shopId:string,sessionToken:string){
 const disabled={recordingAvailable:false as boolean,recordedOnly:true as const,
  rawIngredientRestored:false as const,externalSettlementPerformed:false as const};
 if(!restaurantPreparedRefundEnabled()||!sessionToken)return disabled;
 return scopedTx(shopId,async tx=>{
  await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[sessionToken]);
  const result=await tx.query<{enabled:boolean}>(`
   SELECT public.restaurant_prepared_refund_capability($1::uuid) AS enabled`,[shopId]);
  return {...disabled,recordingAvailable:result.rows[0]?.enabled===true};
 },{readOnly:true});
}

export type RestaurantRecordedRefundInput={
 expectedTotalMinor:number;method:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE';
 reason:string;reference?:string|null
};
/** A narrowly injected transaction runner for isolated unit tests.
 * The actual HTTP implementation always binds to the real scopedTx. */
export function createRestaurantPreparedFullRefundRecorder(runTransaction:typeof scopedTx){
 return async function recordRestaurantPreparedFullRefund(
 shopId:string,invoiceId:string,actorId:string,sessionToken:string,
 requestKey:string,input:RestaurantRecordedRefundInput
){
 if(!restaurantPreparedRefundEnabled())
  throw new RestaurantTicketError(503,'RESTAURANT_PREPARED_REFUND_DISABLED',
   'Restaurant Refund বর্তমানে বন্ধ আছে');
 try{return await runTransaction(shopId,async tx=>{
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
   refundMethod:input.method,recordedRefundAmountMinor:String(input.expectedTotalMinor)
  };
 });}
 catch(error){
  if(error instanceof RestaurantTicketError)throw error;
  const code=(error as {code?:string})?.code;
  if(code==='42501')throw new RestaurantTicketError(403,
   'RESTAURANT_RECORDED_REFUND_AUTHORITY_DENIED',
   'Owner session বা Independent Refund release permission অনুমোদিত নয়');
  if(code==='23514'||code==='23505'||code==='40001')
   throw new RestaurantTicketError(409,'RESTAURANT_RECORDED_REFUND_SOURCE_CONFLICT',
    'Original Payment, Refund, GL বা Prepared Stock source পরিবর্তিত বা অসম্পূর্ণ');
  throw error;
 }
 };
}
export const recordRestaurantPreparedFullRefund=
 createRestaurantPreparedFullRefundRecorder(scopedTx);
