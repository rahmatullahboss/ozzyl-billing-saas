import type pg from'pg';
import{renewalEvidenceRow,renewalEvidencePage}from'./renewal-evidence-schema.js';
type Actor={actorId:string;tokenHash:string};
type Cursor={beforeAt?:string;beforeId?:string};
function count(value:unknown):number{
 const v=Number(value);
 if(!Number.isSafeInteger(v)||v<0)throw Error('INVALID_RENEWAL_EVIDENCE_COUNT');
 return v;
}
function map(v:Record<string,unknown>){
 const counts={
  matchingInternalReceiptCount:count(v.matching_internal_receipt_count),
  matchingUnrefundedReceiptCount:count(v.matching_unrefunded_receipt_count),
  matchingOwnerChargeCount:count(v.matching_owner_charge_count),
  matchingActivationCount:count(v.matching_activation_count)
 };
 if(counts.matchingUnrefundedReceiptCount>counts.matchingInternalReceiptCount||
    counts.matchingOwnerChargeCount>counts.matchingInternalReceiptCount||
    counts.matchingActivationCount>counts.matchingOwnerChargeCount)
  throw Error('INVALID_RENEWAL_SOURCE_COUNTS');
 const created=new Date(v.created_at as string);
 if(!Number.isFinite(created.getTime()))throw Error('INVALID_RENEWAL_SOURCE_DATE');
 return renewalEvidenceRow.parse({
  requestId:String(v.request_id),shopId:String(v.shop_id),
  shopName:String(v.shop_name),planVersion:count(v.plan_version),
  planId:String(v.plan_id),billingMonths:count(v.billing_months),
  amountMinor:String(v.amount_minor),createdAt:created.toISOString(),...counts,
  disposition:'UNPAID_REQUEST_NOT_LINKED',
  amountMatchIsProof:false,providerAuthenticated:false,
  activationAuthorizedByThisRequest:false,payoutAuthorized:false
 });
}
export async function readRenewalEvidence(
 tx:pg.PoolClient,actor:Actor,cursor:Cursor,limit:number
){
 const res=await tx.query(
  'SELECT request_id,shop_id,shop_name,plan_version,plan_id,billing_months,'+
  'amount_minor,created_at,matching_internal_receipt_count,'+
  'matching_unrefunded_receipt_count,matching_owner_charge_count,'+
  'matching_activation_count FROM public.platform_admin_subscription_renewal_evidence('+
  '$1::uuid,$2::text,$3::timestamptz,$4::uuid,$5::integer)',
  [actor.actorId,actor.tokenHash,cursor.beforeAt??null,cursor.beforeId??null,limit]);
 if(res.rows.length>limit+1)throw Error('INVALID_RENEWAL_PAGE_LENGTH');
 const items=res.rows.slice(0,limit).map(map);
 const hasNext=res.rows.length>limit,last=items.at(-1);
 return renewalEvidencePage.parse({items,hasNext,
  nextCursor:hasNext&&last?{beforeAt:last.createdAt,beforeId:last.requestId}:null,
  sourceStatus:'OWNER_REVIEWED_INTERNAL_CANDIDATES_ONLY',
  linkedPaymentCount:0,providerVerified:false,
  renewalApplied:false,commissionAccrued:false
 });
}
