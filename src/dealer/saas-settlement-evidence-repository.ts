import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {SaasSettlementEvidenceInput} from './saas-settlement-evidence-schema.js';

const unverified={
  evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED' as const,
  providerApiVerified:false as const,independentProofAccepted:false as const,
  dealerCommissionPosted:false as const,payoutAuthorized:false as const
};

/** Finance queue shows only aggregate metadata. NEVER sends private
 * statement SHA256, custody identifiers or actual document bytes in lists.
 */
export async function listSaasSettlementEvidenceQueue(
  tx:ControlTx,cursor:string|undefined,limit:number
){
 const result=await tx.query(
   'SELECT p.id AS request_id,p.receipt_id,p.shop_id,'+
   'p.original_received_minor::text AS original_received_minor,'+
   'p.request_status,p.requested_at,'+
   'COALESCE(submissions.submission_count,0)::integer AS submission_count,'+
   'COALESCE(submissions.metadata_matches_count,0)::integer AS metadata_matches_count '+
   'FROM saas_settlement_proof_requests p '+
   'LEFT JOIN LATERAL ('+
   ' SELECT count(*)::integer AS submission_count,'+
   ' count(*) FILTER (WHERE v.amount_matches AND v.channel_matches '+
   ' AND v.reference_matches AND v.settled_at_matches)::integer '+
   ' AS metadata_matches_count '+
   ' FROM saas_settlement_evidence_metadata_review v '+
   ' WHERE v.proof_request_id=p.id'+
   ') submissions ON true '+
   'WHERE ($1::uuid IS NULL OR p.id>$1::uuid) '+
   'ORDER BY p.id LIMIT $2',
   [cursor??null,limit+1]
 );
 const hasNext=result.rows.length>limit;
 const items=result.rows.slice(0,limit);
 return {items,hasNext,nextCursor:hasNext?items.at(-1)?.request_id??null:null,
   ...unverified};
}

/** App-role insert is guarded by SECURITY DEFINER trigger.
 * Input observed fields may NOT match sources: mismatches remain visible for
 * human investigation, but cannot trigger any bank-verification state.
 */
export async function submitSaasSettlementEvidence(
 tx:ControlTx,actorId:string,input:SaasSettlementEvidenceInput
){
 const result=await tx.query(
   'INSERT INTO saas_settlement_evidence_submissions('+
   'proof_request_id,receipt_id,shop_id,original_received_minor,'+
   'observed_received_minor,observed_payment_channel,'+
   'observed_external_reference,observed_settled_at,evidence_sha256,'+
   'private_custody_reference,submitted_by,reason) '+
   'SELECT p.id,p.receipt_id,p.shop_id,p.original_received_minor,'+
   '$2::bigint,$3,$4,$5::timestamptz,$6,$7,$8,$9 '+
   'FROM saas_settlement_proof_requests p WHERE p.id=$1 '+
   'RETURNING id,proof_request_id,receipt_id,shop_id,status',
   [input.proofRequestId,input.observedAmountMinor,
    input.observedPaymentChannel,input.observedExternalReference,
    input.observedSettledAt,input.evidenceSha256,input.privateCustodyReference,
    actorId,input.reason]
 );
 if(!result.rowCount)throw new HttpError(409,'SETTLEMENT_PROOF_REQUEST_MISSING',
   'Proof request পাওয়া যায়নি');
 const row=result.rows[0];
 const check=await tx.query(
   'SELECT amount_matches,channel_matches,reference_matches,settled_at_matches '+
   'FROM saas_settlement_evidence_metadata_review WHERE id=$1',
   [row.id]
 );
 if(!check.rowCount ||
   ['amount_matches','channel_matches','reference_matches','settled_at_matches']
     .some(k=>typeof check.rows[0][k]!=='boolean'))
   throw new Error('CP76 source metadata review missing; transaction must rollback');
 return {
   submissionId:String(row.id),proofRequestId:String(row.proof_request_id),
   receiptId:String(row.receipt_id),shopId:String(row.shop_id),
   status:'EVIDENCE_SUBMITTED_UNVERIFIED' as const,
   amountMatches:check.rows[0].amount_matches as boolean,
   channelMatches:check.rows[0].channel_matches as boolean,
   referenceMatches:check.rows[0].reference_matches as boolean,
   settledAtMatches:check.rows[0].settled_at_matches as boolean,
   ...unverified
 };
}
