import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {SaasSettlementProofRequestInput}
 from './saas-settlement-proof-request-schema.js';

/** CP75 only lists owner-reviewed INTERNAL CP68 receipts awaiting proof.
 * No provider, merchant POS, earnings or payout joins.
 */
export async function listSaasSettlementProofRequestSources(
 tx:ControlTx,cursor:string|undefined,limit:number
){
 const result=await tx.query(
   'SELECT r.id AS receipt_id,r.shop_id,r.received_minor::text AS received_minor,'+
   'p.id AS request_id,p.request_status,r.created_at '+
   'FROM saas_manual_collection_receipts r '+
   'LEFT JOIN saas_settlement_proof_requests p ON p.receipt_id=r.id '+
   'WHERE ($1::uuid IS NULL OR r.id>$1::uuid) '+
   'ORDER BY r.id LIMIT $2',
   [cursor??null,limit+1]);
 const hasNext=result.rows.length>limit,items=result.rows.slice(0,limit);
 return {
   items,hasNext,nextCursor:hasNext?items.at(-1)?.receipt_id??null:null,
   sourceStatus:'OWNER_REVIEWED_INTERNAL_SOURCE_ONLY' as const,
   providerApiVerified:false as const,independentProofAccepted:false as const,
   dealerCommissionPosted:false as const,payoutAuthorized:false as const
 };
}
/** Client sends only original receipt id + reason + idempotency key.
 * The source certificate, shop, amount and SHA are derived by SQL.
 * A database trigger re-checks Finance authority and actor independence.
 */
export async function requestSaasSettlementExternalProof(
 tx:ControlTx,actorId:string,input:SaasSettlementProofRequestInput
){
 const result=await tx.query(
   'INSERT INTO saas_settlement_proof_requests('+
   'receipt_id,certificate_id,shop_id,original_received_minor,'+
   'source_statement_sha256,requested_by,reason) '+
   'SELECT r.id,r.certificate_id,r.shop_id,r.received_minor,'+
   'r.provider_statement_sha256,$2,$3 '+
   'FROM saas_manual_collection_receipts r WHERE r.id=$1 '+
   'RETURNING id,receipt_id,shop_id,original_received_minor::text AS received_minor,'+
   'request_status',
   [input.receiptId,actorId,input.reason]);
 if(!result.rowCount)throw new HttpError(409,'SETTLEMENT_SOURCE_MISSING',
   'Owner-reviewed posted SaaS receipt পাওয়া যায়নি');
 const r=result.rows[0];
 return {requestId:r.id as string,receiptId:r.receipt_id as string,
   shopId:r.shop_id as string,receivedMinor:r.received_minor as string,
   status:'AWAITING_EXTERNAL_PROOF' as const,
   providerApiVerified:false as const,independentProofAccepted:false as const,
   dealerCommissionPosted:false as const,payoutAuthorized:false as const
 };
}
