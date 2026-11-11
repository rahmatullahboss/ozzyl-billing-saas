import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {ManualSaasReceiptInput} from './manual-saas-receipt-schema.js';

export async function ownerCertifiedSources(tx:ControlTx,cursor:string|undefined,limit:number){
  const r=await tx.query(
    'SELECT cert.id,cert.clearing_candidate_id,cl.shop_id,cert.payment_channel,'+
    'cert.external_reference,cert.received_minor::text AS received_minor,'+
    'cert.verified_settled_at,cert.certified_at,'+
    'dest.masked_label AS receiving_account_label '+
    'FROM saas_provider_settlement_certificates cert '+
    'JOIN manual_saas_settlement_clearing_candidates cl ON cl.id=cert.clearing_candidate_id '+
    'JOIN manual_saas_receiving_accounts dest ON dest.id=cert.receiving_account_id '+
    'WHERE ($1::uuid IS NULL OR cert.id>$1::uuid) ORDER BY cert.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    ownerCertifiedSourceOnly:true as const,externalProviderApiVerified:false as const};
}
/** One immutable internal SaaS receipt from owner-registered original
 * merchant/bank statement. Never use POS invoice_payments or active_until.
 */
export async function postManualSaasCollectionReceipt(
  tx:ControlTx,actorId:string,input:ManualSaasReceiptInput
){
  const row=await tx.query(
    'INSERT INTO saas_manual_collection_receipts('+
    'certificate_id,clearing_candidate_id,allocation_candidate_id,shop_id,'+
    'receiving_account_id,payment_channel,external_reference,received_minor,'+
    'verified_settled_at,subscription_from,subscription_to,'+
    'provider_statement_sha256,posted_by,reason) '+
    'SELECT cert.id,s.id,s.allocation_candidate_id,s.shop_id,'+
    'cert.receiving_account_id,cert.payment_channel,cert.external_reference,'+
    'cert.received_minor,cert.verified_settled_at,a.subscription_from,'+
    'a.subscription_to,cert.provider_statement_sha256,$3,$4 '+
    'FROM saas_provider_settlement_certificates cert '+
    'JOIN manual_saas_settlement_clearing_candidates s ON s.id=cert.clearing_candidate_id '+
    'JOIN manual_saas_subscription_allocation_candidates a ON a.id=s.allocation_candidate_id '+
    'WHERE cert.id=$1 AND s.id=$2 RETURNING id,shop_id,received_minor::text AS received_minor',
    [input.certificateId,input.clearingCandidateId,actorId,input.reason]);
  if(!row.rowCount)throw new HttpError(409,'OWNER_SOURCE_REQUIRED',
    'মূল provider statement থেকে owner-certified settlement ছাড়া receipt হবে না');
  return {receiptId:row.rows[0].id as string,
    certificateId:input.certificateId,
    clearingCandidateId:input.clearingCandidateId,
    shopId:row.rows[0].shop_id as string,
    receivedMinor:row.rows[0].received_minor as string,
    status:'INTERNAL_MANUAL_SAAS_RECEIPT' as const,
    collectionPosted:true as const,
    externalProviderApiVerified:false as const,
    subscriptionExtended:false as const,
    commissionPosted:false as const,
    payoutAuthorized:false as const};
}
export async function listManualSaasCollectionReceipts(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT id,certificate_id,clearing_candidate_id,shop_id,'+
    'payment_channel,external_reference,received_minor::text AS received_minor,'+
    'verified_settled_at,subscription_from::text AS subscription_from,'+
    'subscription_to::text AS subscription_to,created_at '+
    'FROM saas_manual_collection_receipts '+
    'WHERE ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionPosted:true as const,externalProviderApiVerified:false as const,
    subscriptionExtended:false as const,commissionPosted:false as const,
    payoutAuthorized:false as const};
}
