import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {SaasRefundReviewCaseInput} from './saas-refund-review-case-schema.js';

/** Finance-only immutable case INTENT, never a refund policy decision.
 * A case opener cannot set merchant expiry, Dealer commission or money.
 */
export async function listSaasRefundReviewCaseSources(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const r=await tx.query(
   'SELECT e.id AS refund_id,e.receipt_id,a.id AS activation_id,e.shop_id,'+
   'e.refund_minor::text AS refund_minor,casefile.id AS case_id,'+
   'casefile.case_status,e.created_at '+
   'FROM saas_manual_receipt_refunds e '+
   'JOIN saas_subscription_entitlement_activations a ON a.receipt_id=e.receipt_id '+
   'AND a.shop_id=e.shop_id '+
   'LEFT JOIN saas_refund_review_cases casefile ON casefile.refund_id=e.id '+
   'WHERE ($1::uuid IS NULL OR e.id>$1::uuid) ORDER BY e.id LIMIT $2',
   [cursor??null,limit+1]);
 const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
 return {items,hasNext,nextCursor:hasNext?items.at(-1)?.refund_id??null:null,
   sourceStatus:'OWNER_REVIEWED_REFUND_STATEMENT_ONLY' as const,
   providerApiVerified:false as const,
   refundDecisionApproved:false as const,merchantAccessChanged:false as const,
   dealerCommissionPosted:false as const,payoutAuthorized:false as const};
}
/** The database guard derives/refuses source records and independent actors.
 * One refund event can open only one case, regardless of request key.
 * adminCommand prevents same-key replay from duplicating case/audit.
 */
export async function openSaasRefundReviewCase(
 tx:ControlTx,actorId:string,input:SaasRefundReviewCaseInput
){
 const r=await tx.query(
   'INSERT INTO saas_refund_review_cases('+
   'refund_id,activation_id,receipt_id,shop_id,source_refund_minor,opened_by,reason) '+
   'SELECT e.id,a.id,r.id,r.shop_id,e.refund_minor,$2,$3 '+
   'FROM saas_manual_receipt_refunds e '+
   'JOIN saas_manual_collection_receipts r ON r.id=e.receipt_id '+
   'JOIN saas_subscription_entitlement_activations a '+
   'ON a.receipt_id=r.id AND a.shop_id=r.shop_id '+
   'WHERE e.id=$1 '+
   'RETURNING id,refund_id,activation_id,receipt_id,shop_id,'+
   'source_refund_minor::text AS refund_minor,case_status',
   [input.refundId,actorId,input.reason]);
 if(!r.rowCount)throw new HttpError(409,'REFUND_CASE_SOURCE_MISSING',
   'Posted SaaS refund এবং activated subscription মেলেনি');
 const row=r.rows[0];
 return {
   caseId:row.id as string,refundId:row.refund_id as string,
   receiptId:row.receipt_id as string,activationId:row.activation_id as string,
   shopId:row.shop_id as string,refundMinor:row.refund_minor as string,
   status:'AWAITING_POLICY' as const,decisionAvailable:false as const,
   providerApiVerified:false as const,refundDecisionApproved:false as const,
   merchantAccessChanged:false as const,dealerCommissionPosted:false as const,
   payoutAuthorized:false as const
 };
}
