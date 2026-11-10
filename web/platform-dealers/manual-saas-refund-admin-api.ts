/** Manual SaaS-only refund and chargeback evidence. This does NOT send money,
 * verify provider API, change merchant POS refunds or adjust Dealer payouts.
 */
export type RefundKind='REFUND'|'CHARGEBACK';
export type RefundCertificate={
 id:string;receipt_id:string;shop_id:string;
 payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
 refund_reference:string;refund_kind:RefundKind;
 refund_minor:string;original_received_minor:string;
 receiving_account_label:string;
 verified_refunded_at:string;certified_at:string
};
export type RefundCertificatePage={
 items:RefundCertificate[];hasNext:boolean;nextCursor:string|null;
 ownerCertifiedSourceOnly:true;externalProviderApiVerified:false
};
export type ManualRefundCommand={
 certificateId:string;receiptId:string;reason:string;requestKey:string
};
export type ManualRefundResult={
 refundId:string;certificateId:string;receiptId:string;shopId:string;
 refundKind:RefundKind;refundMinor:string;
 originalReceivedMinor:string;totalRefundedMinor:string;netCollectedMinor:string;
 status:'INTERNAL_MANUAL_SAAS_REFUND';collectionAdjusted:true;
 externalProviderApiVerified:false;subscriptionChanged:false;
 commissionPosted:false;payoutAuthorized:false
};
export type PostedRefund={
 id:string;certificate_id:string;receipt_id:string;shop_id:string;
 payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
 refund_reference:string;refund_kind:RefundKind;refund_minor:string;
 verified_refunded_at:string;created_at:string
};
export type PostedRefundPage={
 items:PostedRefund[];hasNext:boolean;nextCursor:string|null;
 collectionAdjusted:true;externalProviderApiVerified:false;
 subscriptionChanged:false;commissionPosted:false;payoutAuthorized:false
};
export type NetReceipt={
 receipt_id:string;shop_id:string;payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
 external_reference:string;received_minor:string;refunded_minor:string;net_minor:string;
 refund_events:number;verified_settled_at:string;created_at:string
};
export type NetReceiptPage={
 items:NetReceipt[];hasNext:boolean;nextCursor:string|null;
 externalProviderApiVerified:false;subscriptionChanged:false;
 commissionPosted:false;payoutAuthorized:false
};
const certificateBase='/api/platform/saas-refund-certificates';
const refundBase='/api/platform/saas-manual-refunds';
const reconcileBase='/api/platform/saas-net-reconciliation';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const minor=/^(0|[1-9]\d{0,14})$/;
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==='string';
const exact=(o:Record<string,unknown>,keys:string[])=>Object.keys(o).every(k=>keys.includes(k));
const refundKind=(v:unknown):v is RefundKind=>v==='REFUND'||v==='CHARGEBACK';
const positive=(v:unknown):v is string=>str(v)&&minor.test(v)&&v!=='0';
const money=(v:unknown):v is string=>str(v)&&minor.test(v);
const channel=(v:unknown)=>v==='BKASH_MERCHANT'||v==='BANK_TRANSFER';
const fail=()=>new Error('Manual SaaS refund বা net reconciliation যাচাই হয়নি; Dealer payout বদলায়নি।');
const balanced=(original:unknown,refunded:unknown,net:unknown):boolean=>
 money(original)&&money(refunded)&&money(net)&&
 BigInt(original)===BigInt(refunded)+BigInt(net);
async function request(path:string,method:'GET'|'POST',body?:unknown):Promise<unknown>{
 const allowed=method==='POST'?path===refundBase:
   new RegExp('^/api/platform/(?:saas-refund-certificates|saas-manual-refunds|saas-net-reconciliation)\\?limit=20(?:&cursor=[0-9a-f-]{36})?$').test(path);
 if(!allowed)throw fail();
 let res:Response;
 try{
   res=await fetch(path,{method,credentials:'same-origin',cache:'no-store',
     redirect:'error',headers:{Accept:'application/json',
       'content-type':'application/json','x-ozzyl-client':'1'},
     ...(method==='POST'?{body:JSON.stringify(body)}:{})});
 }catch{throw new Error('Refund posting অনিশ্চিত; একই requestKey দিয়ে Retry করুন।');}
 if(!res.ok)throw new Error(res.status===503?'SaaS refund posting বন্ধ।':
   res.status===401||res.status===403?'স্বতন্ত্র Finance অনুমতি নেই।':
   res.status===409?'Refund certificate, original receipt, remaining balance বা actor মেলেনি।':
   'Refund posting ফল অনিশ্চিত; একই requestKey দিয়ে Retry করুন।');
 return res.json() as Promise<unknown>;
}
function page(v:unknown,keys:string[],flags:Record<string,unknown>):Record<string,unknown>&{items:unknown[]}{
 if(!obj(v)||!exact(v,['items','hasNext','nextCursor',...Object.keys(flags)])||
   !Array.isArray(v.items)||v.items.length>20||
   typeof v.hasNext!=='boolean'||
   !(v.nextCursor===null||(str(v.nextCursor)&&uuid.test(v.nextCursor)))||
   !Object.entries(flags).every(([k,value])=>v[k]===value))throw fail();
 if(v.hasNext){
   if(!v.items.length||v.nextCursor!==v.items.at(-1)?.[keys[0]])throw fail();
 }else if(v.nextCursor!==null)throw fail();
 return v as Record<string,unknown>&{items:unknown[]};
}
export async function loadRefundCertificates(cursor?:string):Promise<RefundCertificatePage>{
 if(cursor&&!uuid.test(cursor))throw fail();
 const v=page(await request(certificateBase+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET'),
   ['id'],{ownerCertifiedSourceOnly:true,externalProviderApiVerified:false});
 for(const row of v.items){
   if(!obj(row)||!exact(row,['id','receipt_id','shop_id','payment_channel',
     'refund_reference','refund_kind','refund_minor','original_received_minor',
     'receiving_account_label','verified_refunded_at','certified_at'])||
     !str(row.id)||!uuid.test(row.id)||!str(row.receipt_id)||!uuid.test(row.receipt_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||
     !channel(row.payment_channel)||!str(row.refund_reference)||
     !refundKind(row.refund_kind)||!positive(row.refund_minor)||
     !positive(row.original_received_minor)||!str(row.receiving_account_label)||
     row.receiving_account_label.length<5||row.receiving_account_label.length>64||
     !str(row.verified_refunded_at)||
     !str(row.certified_at))throw fail();
 }
 return v as RefundCertificatePage;
}
export async function loadPostedRefunds(cursor?:string):Promise<PostedRefundPage>{
 if(cursor&&!uuid.test(cursor))throw fail();
 const v=page(await request(refundBase+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET'),
   ['id'],{collectionAdjusted:true,externalProviderApiVerified:false,
     subscriptionChanged:false,commissionPosted:false,payoutAuthorized:false});
 for(const row of v.items){
   if(!obj(row)||!exact(row,['id','certificate_id','receipt_id','shop_id',
     'payment_channel','refund_reference','refund_kind','refund_minor',
     'verified_refunded_at','created_at'])||
     !str(row.id)||!uuid.test(row.id)||!str(row.certificate_id)||!uuid.test(row.certificate_id)||
     !str(row.receipt_id)||!uuid.test(row.receipt_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||!channel(row.payment_channel)||
     !str(row.refund_reference)||!refundKind(row.refund_kind)||!positive(row.refund_minor)||
     !str(row.verified_refunded_at)||!str(row.created_at))throw fail();
 }
 return v as PostedRefundPage;
}
export async function loadSaasNetReconciliation(cursor?:string):Promise<NetReceiptPage>{
 if(cursor&&!uuid.test(cursor))throw fail();
 const v=page(await request(reconcileBase+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET'),
   ['receipt_id'],{externalProviderApiVerified:false,subscriptionChanged:false,
     commissionPosted:false,payoutAuthorized:false});
 for(const row of v.items){
   if(!obj(row)||!exact(row,['receipt_id','shop_id','payment_channel','external_reference',
     'received_minor','refunded_minor','net_minor','refund_events',
     'verified_settled_at','created_at'])||
     !str(row.receipt_id)||!uuid.test(row.receipt_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||!channel(row.payment_channel)||
     !str(row.external_reference)||!positive(row.received_minor)||
     !balanced(row.received_minor,row.refunded_minor,row.net_minor)||
     !Number.isSafeInteger(row.refund_events)||Number(row.refund_events)<0||
     !str(row.verified_settled_at)||!str(row.created_at))throw fail();
 }
 return v as NetReceiptPage;
}
export async function postManualSaasRefund(input:ManualRefundCommand):Promise<ManualRefundResult>{
 if(!uuid.test(input.certificateId)||!uuid.test(input.receiptId)||
   input.reason.trim().length<8||input.reason.length>500||
   !/^[A-Za-z0-9_-]{16,100}$/.test(input.requestKey))throw fail();
 const v=await request(refundBase,'POST',input);
 if(!obj(v)||!exact(v,['refundId','certificateId','receiptId','shopId',
   'refundKind','refundMinor','originalReceivedMinor','totalRefundedMinor',
   'netCollectedMinor','status','collectionAdjusted','externalProviderApiVerified',
   'subscriptionChanged','commissionPosted','payoutAuthorized'])||
   !str(v.refundId)||!uuid.test(v.refundId)||
   v.certificateId!==input.certificateId||v.receiptId!==input.receiptId||
   !str(v.shopId)||!uuid.test(v.shopId)||!refundKind(v.refundKind)||
   !positive(v.refundMinor)||!balanced(v.originalReceivedMinor,
     v.totalRefundedMinor,v.netCollectedMinor)||
   BigInt(v.refundMinor)>BigInt(v.totalRefundedMinor as string)||
   v.status!=='INTERNAL_MANUAL_SAAS_REFUND'||v.collectionAdjusted!==true||
   v.externalProviderApiVerified!==false||v.subscriptionChanged!==false||
   v.commissionPosted!==false||v.payoutAuthorized!==false)throw fail();
 return v as ManualRefundResult;
}
