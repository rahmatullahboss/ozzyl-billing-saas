/**
 * G10 cashier -> owner request-only handoff.
 * Extends the existing shop audit + idempotency contract; no new schema,
 * payment writer, approval delegation, or exchange posting capability.
 * This is an immutable request envelope, NEVER an approved refund/stock act.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {recheckOrderActor,orderIdempotent} from '../order-delivery-repository.js';
import {
  g10QuoteInput,readG10ExchangeQuoteTx,G10QuoteError
} from './exchange-quote-repository.js';
const idempotency=/^[A-Za-z0-9_-]{16,100}$/;
export async function writeG10CashierHandoffTx(
  tx:PoolClient,actor:ShopActor,raw:unknown,key:string
){
  const input=g10QuoteInput.parse(raw);
  if(!idempotency.test(key))throw new G10QuoteError('G10_HANDOFF_IDEMPOTENCY_REQUIRED',422);
  const role=await recheckOrderActor(tx,actor,true,false);
  if(role!=='CASHIER')throw new G10QuoteError('G10_CASHIER_REQUEST_ONLY',403);
  return orderIdempotent(tx,actor.shopId,actor.id,key,
    'g10_cashier_handoff:'+input.originalInvoiceId,input,async()=>{
      const advisory=await readG10ExchangeQuoteTx(tx,actor,input);
      if(advisory.postingAllowed)
        throw new G10QuoteError('G10_HANDOFF_NOT_REQUEST_ONLY');
      const saved=await tx.query<{id:string;created_at:string}>(`
        INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
        VALUES($1,$2,'G10_CASHIER_HANDOFF_REQUESTED',$3,$4::jsonb)
        RETURNING id,created_at`,[
          actor.shopId,actor.id,input.originalInvoiceId,JSON.stringify({
            originalInvoiceId:input.originalInvoiceId,
            originalInvoiceLineId:input.originalInvoiceLineId,
            returnedQuantity:input.returnedQuantity,
            replacementProductId:input.replacementProductId,
            replacementSellingUnitId:input.replacementSellingUnitId??null,
            replacementQuantity:input.replacementQuantity,
            reason:input.reason,
            originalReturnInspected:true,
            returnRestockable:input.returnRestockable,
            quoteAtRequest:{
              returnedCreditMinor:advisory.returnedCreditMinor,
              replacementTotalMinor:advisory.replacementTotalMinor,
              manualRefundDueMinor:advisory.manualRefundDueMinor,
              replacementUnitVersion:advisory.replacementUnitVersion
            },
            approval:'NONE',
            requiresFreshOwnerQuote:true
          })
        ]);
      return {
        requestId:saved.rows[0].id,
        originalInvoiceId:input.originalInvoiceId,
        reviewState:'AWAITING_OWNER_REQUOTE' as const,
        approvalGranted:false as const,
        exchangePosted:false as const
      };
    });
}
export async function listG10OwnerHandoffsTx(
  tx:PoolClient,actor:ShopActor
){
  await recheckOrderActor(tx,actor,false,true);
  const rows=await tx.query<{
    id:string;user_id:string;target_id:string;detail:unknown;created_at:string
  }>(`SELECT id,user_id,target_id,detail,created_at
    FROM audit_events
    WHERE shop_id=$1 AND action='G10_CASHIER_HANDOFF_REQUESTED'
    ORDER BY created_at DESC,id DESC LIMIT 50`,[actor.shopId]);
  return {requests:rows.rows.map(r=>({
    requestId:r.id,cashierUserId:r.user_id,
    originalInvoiceId:r.target_id,submittedAt:r.created_at,
    payload:r.detail,
    approvalGranted:false as const,
    requiresFreshOwnerQuote:true as const
  }))};
}
