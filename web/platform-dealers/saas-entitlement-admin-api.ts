/** Owner-priced subscription entitlement. Never a gateway charge,
 * Dealer commission, or silent refund-based merchant suspension.
 */
export type PriceCertificate={
 id:string;receipt_id:string;shop_id:string;price_minor:string;
 subscription_from:string;subscription_to:string;approved_at:string
};
export type PricePage={
 items:PriceCertificate[];hasNext:boolean;nextCursor:string|null;
 ownerApprovedPriceOnly:true;externalProviderApiVerified:false
};
export type EntitlementCommand={
 receiptId:string;priceCertificateId:string;reason:string;requestKey:string
};
export type EntitlementResult={
 activationId:string;receiptId:string;priceCertificateId:string;shopId:string;
 paidPriceMinor:string;oldUntil:string;newUntil:string;
 subscriptionFrom:string;subscriptionTo:string;
 status:'OWNER_APPROVED_SAAS_ENTITLEMENT';subscriptionExtended:true;
 externalProviderApiVerified:false;dealerCommissionPosted:false;payoutAuthorized:false
};
export type EntitlementRow={
 id:string;receipt_id:string;price_certificate_id:string;shop_id:string;
 paid_price_minor:string;subscription_from:string;subscription_to:string;
 old_until:string;new_until:string;refunded_minor:string;
 review_status:'UNREFUNDED'|'REFUND_REVIEW_REQUIRED';created_at:string
};
export type EntitlementPage={
 items:EntitlementRow[];hasNext:boolean;nextCursor:string|null;
 externalProviderApiVerified:false;dealerCommissionPosted:false;
 payoutAuthorized:false;refundPolicyRequiresSeparateApproval:true
};
const certBase='/api/platform/saas-entitlement-charge-certificates';
const entitlementBase='/api/platform/saas-entitlements';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const minor=/^[1-9]\d{0,14}$/;
const zeroMinor=/^(0|[1-9]\d{0,14})$/;
const day=/^\d{4}-\d{2}-\d{2}$/;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown):x is string=>typeof x==='string';
const only=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).every(k=>keys.includes(k));
const dateOk=(x:unknown):x is string=>str(x)&&Number.isFinite(Date.parse(x));
const invalid=()=>new Error('Paid SaaS entitlement যাচাই হয়নি; কমিশন বা payout হয়নি।');
async function request(path:string,method:'GET'|'POST',body?:unknown):Promise<unknown>{
 const valid=method==='POST'?path===entitlementBase:
   /^\/api\/platform\/saas-(?:entitlement-charge-certificates|entitlements)\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(path);
 if(!valid)throw invalid();
 let response:Response;
 try{response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',
   redirect:'error',headers:{Accept:'application/json',
     'content-type':'application/json','x-ozzyl-client':'1'},
   ...(method==='POST'?{body:JSON.stringify(body)}:{})});}
 catch{throw new Error('Entitlement posting অনিশ্চিত—একই requestKey দিয়ে Retry করুন।');}
 if(!response.ok)throw new Error(response.status===503?'Entitlement activation বন্ধ।':
   response.status===401||response.status===403?'Finance approval permission নেই।':
   response.status===409?'Paid period, price, refund, actor বা মেয়াদ মেলেনি/duplicate।':
   'Entitlement status অনিশ্চিত—একই requestKey দিয়ে Retry করুন।');
 return response.json() as Promise<unknown>;
}
function page(v:unknown,flags:Record<string,unknown>,cursorField:string){
 if(!obj(v)||!only(v,['items','hasNext','nextCursor',...Object.keys(flags)])||
   !Array.isArray(v.items)||v.items.length>20||
   typeof v.hasNext!=='boolean'||!Object.entries(flags).every(([k,f])=>v[k]===f)||
   !(v.nextCursor===null||(str(v.nextCursor)&&uuid.test(v.nextCursor))))throw invalid();
 if(v.hasNext){
   if(!v.items.length||!obj(v.items.at(-1))||
     v.items.at(-1)?.[cursorField]!==v.nextCursor)throw invalid();
 }else if(v.nextCursor!==null)throw invalid();
 return v as Record<string,unknown>&{items:unknown[]};
}
export async function loadEntitlementPrices(cursor?:string):Promise<PricePage>{
 if(cursor&&!uuid.test(cursor))throw invalid();
 const v=page(await request(certBase+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET'),
   {ownerApprovedPriceOnly:true,externalProviderApiVerified:false},'id');
 for(const row of v.items){
   if(!obj(row)||!only(row,['id','receipt_id','shop_id','price_minor','subscription_from',
      'subscription_to','approved_at'])||!str(row.id)||!uuid.test(row.id)||
     !str(row.receipt_id)||!uuid.test(row.receipt_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||
     !str(row.price_minor)||!minor.test(row.price_minor)||
     !str(row.subscription_from)||!day.test(row.subscription_from)||
     !str(row.subscription_to)||!day.test(row.subscription_to)||
     row.subscription_from>=row.subscription_to||!dateOk(row.approved_at))throw invalid();
 }
 return v as PricePage;
}
export async function loadPostedEntitlements(cursor?:string):Promise<EntitlementPage>{
 if(cursor&&!uuid.test(cursor))throw invalid();
 const v=page(await request(entitlementBase+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET'),
   {externalProviderApiVerified:false,dealerCommissionPosted:false,
     payoutAuthorized:false,refundPolicyRequiresSeparateApproval:true},'id');
 for(const row of v.items){
   if(!obj(row)||!only(row,['id','receipt_id','price_certificate_id','shop_id',
     'paid_price_minor','subscription_from','subscription_to','old_until','new_until',
     'refunded_minor','review_status','created_at'])||
     !str(row.id)||!uuid.test(row.id)||!str(row.receipt_id)||!uuid.test(row.receipt_id)||
     !str(row.price_certificate_id)||!uuid.test(row.price_certificate_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||
     !str(row.paid_price_minor)||!minor.test(row.paid_price_minor)||
     !str(row.refunded_minor)||!zeroMinor.test(row.refunded_minor)||
     BigInt(row.refunded_minor)>BigInt(row.paid_price_minor)||
     row.review_status!==(row.refunded_minor==='0'?'UNREFUNDED':'REFUND_REVIEW_REQUIRED')||
     !str(row.subscription_from)||!day.test(row.subscription_from)||
     !str(row.subscription_to)||!day.test(row.subscription_to)||
     row.subscription_from>=row.subscription_to||
     !dateOk(row.old_until)||!dateOk(row.new_until)||
     Date.parse(row.new_until)<=Date.parse(row.old_until)||!dateOk(row.created_at))throw invalid();
 }
 return v as EntitlementPage;
}
export async function activateEntitlement(input:EntitlementCommand):Promise<EntitlementResult>{
 if(!uuid.test(input.receiptId)||!uuid.test(input.priceCertificateId)||
   input.reason.trim().length<8||input.reason.length>500||
   !/^[A-Za-z0-9_-]{16,100}$/.test(input.requestKey))throw invalid();
 const v=await request(entitlementBase,'POST',input);
 if(!obj(v)||!only(v,['activationId','receiptId','priceCertificateId','shopId',
   'paidPriceMinor','oldUntil','newUntil','subscriptionFrom','subscriptionTo',
   'status','subscriptionExtended','externalProviderApiVerified',
   'dealerCommissionPosted','payoutAuthorized'])||
   !str(v.activationId)||!uuid.test(v.activationId)||
   v.receiptId!==input.receiptId||v.priceCertificateId!==input.priceCertificateId||
   !str(v.shopId)||!uuid.test(v.shopId)||
   !str(v.paidPriceMinor)||!minor.test(v.paidPriceMinor)||
   !dateOk(v.oldUntil)||!dateOk(v.newUntil)||
   Date.parse(v.newUntil)<=Date.parse(v.oldUntil)||
   !str(v.subscriptionFrom)||!day.test(v.subscriptionFrom)||
   !str(v.subscriptionTo)||!day.test(v.subscriptionTo)||
   v.subscriptionFrom>=v.subscriptionTo||
   v.status!=='OWNER_APPROVED_SAAS_ENTITLEMENT'||
   v.subscriptionExtended!==true||v.externalProviderApiVerified!==false||
   v.dealerCommissionPosted!==false||v.payoutAuthorized!==false)throw invalid();
 return v as EntitlementResult;
}
