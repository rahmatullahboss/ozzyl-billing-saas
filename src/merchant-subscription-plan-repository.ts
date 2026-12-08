import type pg from 'pg';
import {shopPlanHistoryItem,type ShopPlanHistoryItem} from './merchant-subscription-plan-schema.js';
export type PlanRequestIdentity={actorId:string;tokenHash:string;shopId:string};
const invalid=():never=>{throw Error('INVALID_SUBSCRIPTION_PLAN_REQUEST_READBACK');};
function readRow(r:Record<string,unknown>):ShopPlanHistoryItem{
 const version=Number(r.plan_version),months=Number(r.billing_months);
 if(!Number.isSafeInteger(version)||version<1||!Number.isSafeInteger(months)||months<1||months>36)invalid();
 const date=new Date(r.created_at as string);
 if(!Number.isFinite(date.getTime()))invalid();
 return shopPlanHistoryItem.parse({
  requestId:String(r.request_id),planVersion:version,planId:String(r.plan_id),
  billingMonths:months,amountMinor:String(r.amount_minor),currency:'BDT' as const,
  status:'REQUESTED_UNPAID' as const,createdAt:date.toISOString()
 });
}
export async function submitMerchantPlanRequest(
 tx:pg.PoolClient,identity:PlanRequestIdentity,
 input:{requestKey:string;expectedVersion:number;planId:string;billingMonths:number}
){
 const r=await tx.query(
  'SELECT request_id,plan_version,plan_id,billing_months,amount_minor,created_at '+
  'FROM public.platform_submit_subscription_plan_request($1::uuid,$2::text,$3::uuid,$4::text,$5::bigint,$6::text,$7::integer)',
  [identity.actorId,identity.tokenHash,identity.shopId,input.requestKey,
   input.expectedVersion,input.planId,input.billingMonths]);
 if(r.rows.length!==1)invalid();
 return {request:readRow(r.rows[0]),paymentVerified:false as const,
  subscriptionChanged:false as const,commissionAccrued:false as const};
}
export async function listMerchantPlanRequests(tx:pg.PoolClient,identity:PlanRequestIdentity){
 const r=await tx.query(
  'SELECT request_id,plan_version,plan_id,billing_months,amount_minor,created_at '+
  'FROM public.platform_list_subscription_plan_requests($1::uuid,$2::text,$3::uuid)',
  [identity.actorId,identity.tokenHash,identity.shopId]);
 if(r.rows.length>20)invalid();
 return {requests:r.rows.map(readRow),paymentVerified:false as const,
  subscriptionChanged:false as const,commissionAccrued:false as const};
}
