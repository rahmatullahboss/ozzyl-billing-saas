import type pg from 'pg';
import {platformUnpaidPlanRow,type PlatformUnpaidPlanRow} from './platform-unpaid-plan-schema.js';
type Cursor={beforeAt?:string;beforeId?:string};
type Actor={actorId:string;tokenHash:string};
function item(v:Record<string,unknown>):PlatformUnpaidPlanRow{
 const version=Number(v.plan_version),months=Number(v.billing_months);
 const date=new Date(v.created_at as string);
 if(!Number.isFinite(date.getTime())||!Number.isSafeInteger(version)||
  !Number.isSafeInteger(months))throw Error('INVALID_ADMIN_PLAN_SOURCE');
 return platformUnpaidPlanRow.parse({
  requestId:String(v.request_id),shopId:String(v.shop_id),
  shopName:String(v.shop_name),planVersion:version,planId:String(v.plan_id),
  billingMonths:months,amountMinor:String(v.amount_minor),
  currency:'BDT',status:'REQUESTED_UNPAID',createdAt:date.toISOString()
 });
}
export async function readPlatformUnpaidPlanRequests(
 tx:pg.PoolClient,actor:Actor,page:Cursor,limit:number
){
 const query=await tx.query(
  'SELECT request_id,shop_id,shop_name,plan_version,plan_id,billing_months,amount_minor,created_at '+
  'FROM public.platform_admin_subscription_plan_requests($1::uuid,$2::text,$3::timestamptz,$4::uuid,$5::integer)',
  [actor.actorId,actor.tokenHash,page.beforeAt??null,page.beforeId??null,limit]);
 if(query.rows.length>limit+1)throw Error('INVALID_ADMIN_PLAN_SOURCE');
 const items=query.rows.slice(0,limit).map(item),hasNext=query.rows.length>limit;
 const last=items.at(-1);
 return {items,hasNext,nextCursor:hasNext&&last?
  {beforeAt:last.createdAt,beforeId:last.requestId}:null,
  paymentVerified:false as const,subscriptionChanged:false as const,
  commissionAccrued:false as const};
}
