import type {ControlTx} from './dealer-repository.js';
import {HttpError} from '../http-error.js';
import type {ManualClaimInput,ManualReviewInput} from './manual-evidence-schema.js';

/** Evidence claims are NOT verified SaaS receipts or earning allocations. */
export async function saveManualClaim(tx:ControlTx,actorId:string,input:ManualClaimInput){
  const shop=await tx.query('SELECT id FROM shops WHERE id=$1',[input.shopId]);
  if(!shop.rowCount)throw new HttpError(404,'NOT_FOUND','দোকান পাওয়া যায়নি');
  const r=await tx.query(
    'INSERT INTO manual_saas_payment_claims('+
    'shop_id,payment_channel,external_reference,amount_minor,paid_at,'+
    'subscription_from,subscription_to,statement_sha256,created_by,reason) '+
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
    [input.shopId,input.paymentChannel,input.externalReference,input.amountMinor,
      input.paidAt,input.subscriptionFrom,input.subscriptionTo,input.statementSha256,
      actorId,input.reason]);
  return {claimId:r.rows[0].id as string,status:'PENDING' as const,
    collectionVerified:false as const,commissionPosted:false as const};
}

/** Only a distinct platform admin may record a once-only manual review.
 * EVIDENCE_CHECKED means an operator attested a statement match, not revenue.
 * Confirmation fields MUST be independently entered and exactly match claim.
 */
export async function reviewManualClaim(tx:ControlTx,actorId:string,
    claimId:string,input:ManualReviewInput){
  const existing=await tx.query(
    'SELECT created_by,external_reference,amount_minor::text AS amount_minor '+
    'FROM manual_saas_payment_claims WHERE id=$1',[claimId]);
  if(!existing.rowCount)throw new HttpError(404,'NOT_FOUND','পেমেন্ট প্রমাণের দাবি পাওয়া যায়নি');
  const c=existing.rows[0];
  if(c.created_by===actorId)throw new HttpError(403,'SEPARATION_REQUIRED',
    'নিজের জমা দেওয়া প্রমাণ নিজে যাচাই করা যাবে না');
  // Rejections MUST permit a statement/reference/amount mismatch: that may
  // be the exact reason for rejecting a forged or mistaken payment claim.
  // Only an EVIDENCE_CHECKED attestation requires a precise source match.
  if(input.decision==='EVIDENCE_CHECKED'&&
      (c.external_reference!==input.confirmedExternalReference||
       c.amount_minor!==input.confirmedAmountMinor))
    throw new HttpError(409,'EVIDENCE_MISMATCH','দাবির reference বা টাকার অঙ্ক মিলছে না');
  const result=await tx.query(
    'INSERT INTO manual_saas_payment_reviews('+
    'claim_id,reviewer_id,decision,reviewed_statement_sha256,reason) '+
    'VALUES($1,$2,$3,$4,$5) RETURNING id',
    [claimId,actorId,input.decision,input.reviewedStatementSha256,input.reason]);
  return {claimId,reviewId:result.rows[0].id as string,
    status:input.decision,collectionVerified:false as const,
    commissionPosted:false as const};
}
export async function listManualClaims(tx:ControlTx,cursor:string|undefined,limit:number){
  const r=await tx.query(
    'SELECT c.id,c.shop_id,c.payment_channel,c.external_reference,'+
    'c.amount_minor::text AS amount_minor,c.paid_at,c.subscription_from::text AS subscription_from,'+
    'c.subscription_to::text AS subscription_to,c.statement_sha256,c.created_by,c.created_at,'+
    "coalesce(v.decision,'PENDING') AS status,v.reviewer_id,v.created_at AS reviewed_at "+
    'FROM manual_saas_payment_claims c '+
    'LEFT JOIN manual_saas_payment_reviews v ON v.claim_id=c.id '+
    'WHERE ($1::uuid IS NULL OR c.id>$1::uuid) ORDER BY c.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionVerified:false as const,commissionPosted:false as const};
}
