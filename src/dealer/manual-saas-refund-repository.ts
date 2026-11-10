import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {ManualSaasRefundInput} from './manual-saas-refund-schema.js';

/** Owner-provisioned original refund/chargeback statement sources only.
 * Raw evidence custody, account fingerprints and secrets never reach clients.
 */
export async function listCertifiedSaasRefundSources(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT c.id,c.receipt_id,c.payment_channel,c.refund_reference,c.refund_kind,'+
    'c.refund_minor::text AS refund_minor,c.verified_refunded_at,c.certified_at,'+
    'r.shop_id,r.received_minor::text AS original_received_minor,'+
    'dest.masked_label AS receiving_account_label '+
    'FROM saas_provider_refund_certificates c '+
    'JOIN saas_manual_collection_receipts r ON r.id=c.receipt_id '+
    'JOIN manual_saas_receiving_accounts dest ON dest.id=c.receiving_account_id '+
    'WHERE ($1::uuid IS NULL OR c.id>$1::uuid) ORDER BY c.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    ownerCertifiedSourceOnly:true as const,externalProviderApiVerified:false as const};
}
/** Immutable compensating negative collection, not a POS customer refund.
 * Database trigger locks the parent receipt for all concurrent partial claims.
 */
export async function postCertifiedSaasRefund(
  tx:ControlTx,actorId:string,input:ManualSaasRefundInput
){
  const r=await tx.query(
    'INSERT INTO saas_manual_receipt_refunds('+
    'certificate_id,receipt_id,shop_id,payment_channel,refund_reference,'+
    'refund_kind,refund_minor,provider_refund_statement_sha256,'+
    'verified_refunded_at,posted_by,reason) '+
    'SELECT c.id,r.id,r.shop_id,c.payment_channel,c.refund_reference,'+
    'c.refund_kind,c.refund_minor,c.provider_refund_statement_sha256,'+
    'c.verified_refunded_at,$3,$4 '+
    'FROM saas_provider_refund_certificates c '+
    'JOIN saas_manual_collection_receipts r ON r.id=c.receipt_id '+
    'WHERE c.id=$1 AND r.id=$2 RETURNING id,receipt_id,shop_id,'+
    'refund_kind,refund_minor::text AS refund_minor',
    [input.certificateId,input.receiptId,actorId,input.reason]);
  if(!r.rowCount)throw new HttpError(409,'OWNER_REFUND_SOURCE_REQUIRED',
    'আসল refund/chargeback statement-এর owner-certified source পাওয়া যায়নি');
  const amount=await tx.query(
    'SELECT r.received_minor::text AS gross_minor,'+
    'COALESCE(SUM(e.refund_minor),0)::text AS refunded_minor,'+
    '(r.received_minor-COALESCE(SUM(e.refund_minor),0))::text AS net_minor '+
    'FROM saas_manual_collection_receipts r '+
    'LEFT JOIN saas_manual_receipt_refunds e ON e.receipt_id=r.id '+
    'WHERE r.id=$1 GROUP BY r.id,r.received_minor',
    [input.receiptId]);
  if(!amount.rowCount)throw new HttpError(409,'RECEIPT_NOT_FOUND','SaaS receipt পাওয়া যায়নি');
  return {
    refundId:r.rows[0].id as string,certificateId:input.certificateId,
    receiptId:input.receiptId,shopId:r.rows[0].shop_id as string,
    refundKind:r.rows[0].refund_kind as 'REFUND'|'CHARGEBACK',
    refundMinor:r.rows[0].refund_minor as string,
    originalReceivedMinor:amount.rows[0].gross_minor as string,
    totalRefundedMinor:amount.rows[0].refunded_minor as string,
    netCollectedMinor:amount.rows[0].net_minor as string,
    status:'INTERNAL_MANUAL_SAAS_REFUND' as const,
    collectionAdjusted:true as const,
    externalProviderApiVerified:false as const,
    subscriptionChanged:false as const,
    commissionPosted:false as const,payoutAuthorized:false as const
  };
}
export async function listCertifiedSaasRefunds(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT e.id,e.certificate_id,e.receipt_id,e.shop_id,e.payment_channel,'+
    'e.refund_reference,e.refund_kind,e.refund_minor::text AS refund_minor,'+
    'e.verified_refunded_at,e.created_at '+
    'FROM saas_manual_receipt_refunds e '+
    'WHERE ($1::uuid IS NULL OR e.id>$1::uuid) ORDER BY e.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionAdjusted:true as const,externalProviderApiVerified:false as const,
    subscriptionChanged:false as const,commissionPosted:false as const,
    payoutAuthorized:false as const};
}
/** One SQL statement aggregates refund events per receipt, not a JS float.
 * Admin Finance-only; no merchant POS, bank balance or dealer payout data.
 */
export async function listSaasNetReconciliation(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT r.id AS receipt_id,r.shop_id,r.payment_channel,r.external_reference,'+
    'r.received_minor::text AS received_minor,'+
    'COALESCE(SUM(e.refund_minor),0)::text AS refunded_minor,'+
    '(r.received_minor-COALESCE(SUM(e.refund_minor),0))::text AS net_minor,'+
    'COUNT(e.id)::int AS refund_events,'+
    'r.verified_settled_at,r.created_at '+
    'FROM saas_manual_collection_receipts r '+
    'LEFT JOIN saas_manual_receipt_refunds e ON e.receipt_id=r.id '+
    'WHERE ($1::uuid IS NULL OR r.id>$1::uuid) '+
    'GROUP BY r.id,r.shop_id,r.payment_channel,r.external_reference,'+
    'r.received_minor,r.verified_settled_at,r.created_at '+
    'ORDER BY r.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.receipt_id??null:null,
    externalProviderApiVerified:false as const,subscriptionChanged:false as const,
    commissionPosted:false as const,payoutAuthorized:false as const};
}
