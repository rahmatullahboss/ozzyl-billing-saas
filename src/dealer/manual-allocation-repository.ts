import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {ManualAllocationInput} from './manual-allocation-schema.js';

/** 1:1 immutable CANDIDATE from previously checked Finance statement.
 * Shop, amount, reference and period MUST NOT be read from the caller.
 */
export async function createManualAllocationCandidate(
  tx:ControlTx,actorId:string,input:ManualAllocationInput
){
  const r=await tx.query(
    'INSERT INTO manual_saas_subscription_allocation_candidates('+
    'finance_attestation_id,claim_id,shop_id,payment_channel,external_reference,'+
    'amount_minor,subscription_from,subscription_to,finance_statement_sha256,'+
    'allocated_by,reason) '+
    'SELECT f.id,c.id,c.shop_id,c.payment_channel,c.external_reference,'+
    'c.amount_minor,c.subscription_from,c.subscription_to,'+
    'f.settlement_statement_sha256,$2,$3 '+
    'FROM manual_saas_finance_attestations f '+
    'JOIN manual_saas_payment_claims c ON c.id=f.claim_id '+
    'JOIN manual_saas_payment_reviews v ON v.id=f.review_id '+
    "WHERE f.id=$1 AND v.decision='EVIDENCE_CHECKED' "+
    'RETURNING id,shop_id,amount_minor::text AS amount_minor',
    [input.financeAttestationId,actorId,input.reason]);
  if(!r.rowCount)throw new HttpError(409,'ATTESTATION_NOT_READY',
    'স্বাধীন Finance attestation ও evidence review ছাড়া allocation হয় না');
  return {
    allocationId:r.rows[0].id as string,
    financeAttestationId:input.financeAttestationId,
    shopId:r.rows[0].shop_id as string,
    amountMinor:r.rows[0].amount_minor as string,
    status:'ALLOCATION_CANDIDATE' as const,
    collectionVerified:false as const,
    commissionPosted:false as const,
    subscriptionExtended:false as const
  };
}
export async function listManualAllocationCandidates(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT id,finance_attestation_id,shop_id,payment_channel,external_reference,'+
    'amount_minor::text AS amount_minor,subscription_from::text AS subscription_from,'+
    'subscription_to::text AS subscription_to,created_at '+
    'FROM manual_saas_subscription_allocation_candidates '+
    'WHERE ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionVerified:false as const,commissionPosted:false as const,
    subscriptionExtended:false as const};
}
