import type pg from'pg';
import{manualPlanLinkItem,manualPlanLinkPage,
 type ManualPlanLinkItem}from'./manual-plan-receipt-binding-schema.js';
type Auth={actorId:string;tokenHash:string};
type Input={requestKey:string;planRequestId:string;receiptId:string;
 priceCertificateId:string;reason:string};
const base={sourceMode:'OWNER_REVIEWED_PROVIDER_STATEMENT' as const,
 providerAuthenticated:false as const,commissionPosted:false as const};
function item(row:Record<string,unknown>,listing:boolean):ManualPlanLinkItem{
 const timestamp=new Date(row.created_at as string);
 if(!Number.isFinite(timestamp.getTime()))throw Error('INVALID_BINDING_TIMESTAMP');
 return manualPlanLinkItem.parse({
  linkId:String(row.link_id),planRequestId:String(row.request_id),
  receiptId:String(row.receipt_id),priceCertificateId:String(row.price_certificate_id),
  shopId:String(row.shop_id),
  planVersion:Number(row.plan_version),planId:String(row.plan_id),
  amountMinor:String(row.matched_amount_minor),createdAt:timestamp.toISOString(),
  hasRefund:listing?row.has_refund:false,
  hasActivation:listing?row.has_activation:false,
  linkChangesSubscription:false,payoutAuthorized:false,...base
 });
}
export async function bindManualReceiptToPlan(
 tx:pg.PoolClient,actor:Auth,input:Input
){
 const result=await tx.query(
  'SELECT link_id,request_id,receipt_id,price_certificate_id,shop_id,'+
  'plan_version,plan_id,matched_amount_minor,created_at,has_refund,has_activation FROM '+
  'public.platform_bind_manual_receipt_to_plan($1::uuid,$2::text,$3::uuid,'+
  '$4::uuid,$5::uuid,$6::text,$7::text)',
  [actor.actorId,actor.tokenHash,input.planRequestId,input.receiptId,
   input.priceCertificateId,input.requestKey,input.reason]);
 if(result.rows.length!==1)throw Error('INVALID_BINDING_RESULT');
 return item(result.rows[0],true);
}
export async function listManualReceiptPlanLinks(
 tx:pg.PoolClient,actor:Auth,beforeId:string|undefined,limit:number
){
 const result=await tx.query(
  'SELECT link_id,request_id,receipt_id,price_certificate_id,shop_id,'+
  'plan_version,plan_id,matched_amount_minor,created_at,has_refund,has_activation '+
  'FROM public.platform_list_manual_plan_receipt_links($1::uuid,$2::text,$3::uuid,$4::integer)',
  [actor.actorId,actor.tokenHash,beforeId??null,limit]);
 if(result.rows.length>limit+1)throw Error('INVALID_LINKS_PAGE_LENGTH');
 const items=result.rows.slice(0,limit).map(row=>item(row,true));
 const hasNext=result.rows.length>limit;
 return manualPlanLinkPage.parse({items,hasNext,nextCursor:hasNext?items.at(-1)?.linkId:null,
  bindingEnabled:process.env.COM01_MANUAL_SOURCE_BINDING_ENABLED==='true',
  sourceMode:base.sourceMode,providerAuthenticated:false,
  autoRenewalApplied:false,commissionPosted:false});
}
