import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {SaasEntitlementInput} from './saas-entitlement-schema.js';

/** Only owner-enrolled price certificates; raw quote/custody never exposed. */
export async function listApprovedEntitlementCharges(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const q=await tx.query(
    'SELECT p.id,p.receipt_id,p.shop_id,p.price_minor::text AS price_minor,'+
    'p.subscription_from::text AS subscription_from,'+
    'p.subscription_to::text AS subscription_to,p.approved_at '+
    'FROM saas_entitlement_charge_certificates p '+
    'WHERE ($1::uuid IS NULL OR p.id>$1::uuid) ORDER BY p.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=q.rows.length>limit,items=q.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    ownerApprovedPriceOnly:true as const,
    externalProviderApiVerified:false as const};
}

/** Atomic activation: DB trigger locks original receipt and shop, checks
 * positive full net collection and owner-approved exact price/period. Receipt
 * uniqueness protects against multiple entitlement extensions. Caller has
 * no Shop/expiry/money input. Never touches dealer commission or payouts.
 */
export async function activateSaasEntitlement(
  tx:ControlTx,actorId:string,input:SaasEntitlementInput
){
  const r=await tx.query(
    'INSERT INTO saas_subscription_entitlement_activations('+
    'receipt_id,price_certificate_id,shop_id,subscription_from,'+
    'subscription_to,approved_price_minor,old_until,new_until,activated_by,reason) '+
    'SELECT r.id,p.id,r.shop_id,r.subscription_from,r.subscription_to,'+
    'p.price_minor,s.active_until,'+
    "(r.subscription_to::timestamp AT TIME ZONE 'Asia/Dhaka'),$3,$4 "+
    'FROM saas_manual_collection_receipts r '+
    'JOIN saas_entitlement_charge_certificates p ON p.receipt_id=r.id '+
    'JOIN shops s ON s.id=r.shop_id '+
    'WHERE r.id=$1 AND p.id=$2 '+
    'RETURNING id,shop_id,approved_price_minor::text AS price_minor,'+
    'old_until,new_until,subscription_from::text AS subscription_from,'+
    'subscription_to::text AS subscription_to',
    [input.receiptId,input.priceCertificateId,actorId,input.reason]);
  if(!r.rowCount)throw new HttpError(409,'APPROVED_PRICE_REQUIRED',
    'Owner-approved original SaaS charge বা receipt পাওয়া যায়নি');
  const row=r.rows[0];
  return {
    activationId:row.id as string,receiptId:input.receiptId,
    priceCertificateId:input.priceCertificateId,
    shopId:row.shop_id as string,
    paidPriceMinor:row.price_minor as string,
    oldUntil:row.old_until as string,newUntil:row.new_until as string,
    subscriptionFrom:row.subscription_from as string,
    subscriptionTo:row.subscription_to as string,
    status:'OWNER_APPROVED_SAAS_ENTITLEMENT' as const,
    subscriptionExtended:true as const,
    externalProviderApiVerified:false as const,
    dealerCommissionPosted:false as const,payoutAuthorized:false as const
  };
}
export async function listSaasEntitlements(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const r=await tx.query(
    'SELECT a.id,a.receipt_id,a.price_certificate_id,a.shop_id,'+
    'a.approved_price_minor::text AS paid_price_minor,'+
    'a.subscription_from::text AS subscription_from,'+
    'a.subscription_to::text AS subscription_to,a.old_until,a.new_until,'+
    'v.refunded_minor::text AS refunded_minor,v.review_status,a.created_at '+
    'FROM saas_subscription_entitlement_activations a '+
    'JOIN saas_entitlement_refund_review v ON v.activation_id=a.id '+
    'WHERE ($1::uuid IS NULL OR a.id>$1::uuid) ORDER BY a.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    externalProviderApiVerified:false as const,
    dealerCommissionPosted:false as const,payoutAuthorized:false as const,
    refundPolicyRequiresSeparateApproval:true as const};
}
