import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {SaasEvidenceIndependentReviewInput}
 from './saas-evidence-independent-review-schema.js';

const neverVerified={
 evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED' as const,
 providerApiVerified:false as const,independentProofAccepted:false as const,
 dealerCommissionPosted:false as const,payoutAuthorized:false as const,
 merchantAccessChanged:false as const
};

/** Independent Finance triage queue: source claim comparison and review
 * status only. Never expose private fingerprint/custody or bank credentials.
 */
export async function listEvidenceIndependentReview(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const r=await tx.query(
   'SELECT submission_id,proof_request_id,receipt_id,shop_id,'+
   'submitted_at,source_status,amount_matches,channel_matches,'+
   'reference_matches,settled_at_matches,review_status,last_reviewed_at '+
   'FROM saas_settlement_evidence_independent_review '+
   'WHERE ($1::uuid IS NULL OR submission_id>$1::uuid) '+
   'ORDER BY submission_id LIMIT $2',[cursor??null,limit+1]
 );
 const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
 return {items,hasNext,nextCursor:hasNext?items.at(-1)?.submission_id??null:null,
   ...neverVerified};
}

/** Strict action, one append-only outcome.
 * The PostgreSQL trigger locks the submitted source, enforces independent
 * reviewer and rejects duplicate terminal decisions or reopened evidence.
 */
export async function recordEvidenceIndependentReview(
 tx:ControlTx,reviewerId:string,input:SaasEvidenceIndependentReviewInput
){
 const r=await tx.query(
   'INSERT INTO saas_settlement_evidence_review_actions('+
   'submission_id,proof_request_id,receipt_id,shop_id,action,reviewed_by,reason) '+
   'SELECT e.id,e.proof_request_id,e.receipt_id,e.shop_id,$2,$3,$4 '+
   'FROM saas_settlement_evidence_submissions e WHERE e.id=$1 '+
   'RETURNING id,submission_id,proof_request_id,receipt_id,shop_id,action',
   [input.submissionId,input.action,reviewerId,input.reason]
 );
 if(!r.rowCount)throw new HttpError(409,'EVIDENCE_SOURCE_MISSING',
   'জমা দেওয়া unverified evidence পাওয়া যায়নি');
 const v=r.rows[0];
 return {reviewId:String(v.id),submissionId:String(v.submission_id),
   proofRequestId:String(v.proof_request_id),receiptId:String(v.receipt_id),
   shopId:String(v.shop_id),status:v.action as SaasEvidenceIndependentReviewInput['action'],
   ...neverVerified};
}
