/** Internal SaaS-only manual receipt. Human owner-reviewed provider statement,
 * NOT payment-gateway verified, NOT a VAT/EFD invoice or commission source.
 */
export type OwnerCertificate={
  id:string;clearing_candidate_id:string;shop_id:string;
  payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
  external_reference:string;received_minor:string;
  verified_settled_at:string;certified_at:string;receiving_account_label:string
};
export type OwnerCertificatePage={
  items:OwnerCertificate[];hasNext:boolean;nextCursor:string|null;
  ownerCertifiedSourceOnly:true;externalProviderApiVerified:false
};
export type ManualReceiptInput={
  certificateId:string;clearingCandidateId:string;reason:string;requestKey:string
};
export type ManualReceiptResult={
  receiptId:string;certificateId:string;clearingCandidateId:string;shopId:string;
  receivedMinor:string;status:'INTERNAL_MANUAL_SAAS_RECEIPT';
  collectionPosted:true;externalProviderApiVerified:false;
  subscriptionExtended:false;commissionPosted:false;payoutAuthorized:false
};
export type ManualReceiptRow={
  id:string;certificate_id:string;clearing_candidate_id:string;shop_id:string;
  payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';external_reference:string;
  received_minor:string;verified_settled_at:string;
  subscription_from:string;subscription_to:string;created_at:string
};
export type ManualReceiptPage={
  items:ManualReceiptRow[];hasNext:boolean;nextCursor:string|null;
  collectionPosted:true;externalProviderApiVerified:false;
  subscriptionExtended:false;commissionPosted:false;payoutAuthorized:false
};
const source='/api/platform/saas-provider-certificates';
const receipt='/api/platform/saas-manual-collection-receipts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money=/^[1-9]\d{0,14}$/;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const str=(v:unknown):v is string=>typeof v==='string';
const invalid=()=>new Error('Owner-certified SaaS receipt যাচাই হয়নি; কোনো subscription বা commission পরিবর্তন হয়নি।');
async function get(path:string){
 if(!/^(?:\/api\/platform\/saas-provider-certificates|\/api\/platform\/saas-manual-collection-receipts)\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(path))throw invalid();
 let res:Response;
 try{res=await fetch(path,{method:'GET',cache:'no-store',credentials:'same-origin',redirect:'error',
   headers:{Accept:'application/json','x-ozzyl-client':'1'}});}
 catch{throw new Error('Receipt source অনুরোধ নিশ্চিত নয়');}
 if(!res.ok)throw new Error(res.status===403?'Finance অনুমতি নেই':res.status===503?
   'Owner-certified receipt সেবা বন্ধ':'Source/receipt অনুরোধ ব্যর্থ');
 return res.json() as Promise<unknown>;
}
export async function loadOwnerCertificates(cursor?:string):Promise<OwnerCertificatePage>{
 if(cursor&&!uuid.test(cursor))throw invalid();
 const v=await get(source+'?limit=20'+(cursor?'&cursor='+cursor:''));
 if(!object(v)||!only(v,['items','hasNext','nextCursor','ownerCertifiedSourceOnly',
   'externalProviderApiVerified'])||!Array.isArray(v.items)||v.items.length>20||
   typeof v.hasNext!=='boolean'||v.ownerCertifiedSourceOnly!==true||
   v.externalProviderApiVerified!==false||
   !(v.nextCursor===null||(str(v.nextCursor)&&uuid.test(v.nextCursor))))throw invalid();
 for(const row of v.items){
   if(!object(row)||!only(row,['id','clearing_candidate_id','shop_id','payment_channel',
     'external_reference','received_minor','verified_settled_at','certified_at',
     'receiving_account_label'])||!str(row.id)||!uuid.test(row.id)||
     !str(row.clearing_candidate_id)||!uuid.test(row.clearing_candidate_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||
     !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(row.payment_channel))||
     !str(row.external_reference)||!str(row.received_minor)||!money.test(row.received_minor)||
     !str(row.verified_settled_at)||!str(row.certified_at)||
     !str(row.receiving_account_label))throw invalid();
 }
 if(v.hasNext){
   if(!v.items.length||v.nextCursor!==v.items.at(-1)?.id)throw invalid();
 }else if(v.nextCursor!==null)throw invalid();
 return v as OwnerCertificatePage;
}
export async function loadManualSaasReceipts(cursor?:string):Promise<ManualReceiptPage>{
 if(cursor&&!uuid.test(cursor))throw invalid();
 const v=await get(receipt+'?limit=20'+(cursor?'&cursor='+cursor:''));
 if(!object(v)||!only(v,['items','hasNext','nextCursor','collectionPosted',
   'externalProviderApiVerified','subscriptionExtended','commissionPosted',
   'payoutAuthorized'])||!Array.isArray(v.items)||v.items.length>20||
   typeof v.hasNext!=='boolean'||v.collectionPosted!==true||
   v.externalProviderApiVerified!==false||v.subscriptionExtended!==false||
   v.commissionPosted!==false||v.payoutAuthorized!==false||
   !(v.nextCursor===null||(str(v.nextCursor)&&uuid.test(v.nextCursor))))throw invalid();
 for(const row of v.items){
   if(!object(row)||!only(row,['id','certificate_id','clearing_candidate_id',
     'shop_id','payment_channel','external_reference','received_minor','verified_settled_at',
     'subscription_from','subscription_to','created_at'])||
     !str(row.id)||!uuid.test(row.id)||!str(row.certificate_id)||!uuid.test(row.certificate_id)||
     !str(row.clearing_candidate_id)||!uuid.test(row.clearing_candidate_id)||
     !str(row.shop_id)||!uuid.test(row.shop_id)||
     !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(row.payment_channel))||
     !str(row.external_reference)||!str(row.received_minor)||!money.test(row.received_minor)||
     !str(row.subscription_from)||!str(row.subscription_to)||
     !str(row.verified_settled_at)||!str(row.created_at))throw invalid();
 }
 if(v.hasNext){
   if(!v.items.length||v.nextCursor!==v.items.at(-1)?.id)throw invalid();
 }else if(v.nextCursor!==null)throw invalid();
 return v as ManualReceiptPage;
}
export async function postManualSaasReceipt(input:ManualReceiptInput):Promise<ManualReceiptResult>{
 if(!uuid.test(input.certificateId)||!uuid.test(input.clearingCandidateId)||
   input.reason.trim().length<8||input.reason.length>500||
   !/^[A-Za-z0-9_-]{16,100}$/.test(input.requestKey))throw invalid();
 let res:Response;
 try{res=await fetch(receipt,{method:'POST',cache:'no-store',credentials:'same-origin',
   redirect:'error',headers:{Accept:'application/json','content-type':'application/json',
   'x-ozzyl-client':'1'},body:JSON.stringify(input)});}
 catch{throw new Error('Receipt posting অনিশ্চিত—একই requestKey দিয়ে Retry করুন');}
 if(!res.ok)throw new Error(res.status===409?'Owner-approved certificate বা স্বাধীন অনুমোদন মেলেনি/duplicate':
   res.status===403?'স্বতন্ত্র Finance permission নেই':
   res.status===503?'Receipt posting বন্ধ':'Posting অনিশ্চিত—একই key দিয়ে Retry করুন');
 const result:unknown=await res.json().catch(()=>null);
 if(!object(result)||!only(result,['receiptId','certificateId','clearingCandidateId',
   'shopId','receivedMinor','status','collectionPosted','externalProviderApiVerified',
   'subscriptionExtended','commissionPosted','payoutAuthorized'])||
   !str(result.receiptId)||!uuid.test(result.receiptId)||
   result.certificateId!==input.certificateId||
   result.clearingCandidateId!==input.clearingCandidateId||
   !str(result.shopId)||!uuid.test(result.shopId)||
   !str(result.receivedMinor)||!money.test(result.receivedMinor)||
   result.status!=='INTERNAL_MANUAL_SAAS_RECEIPT'||
   result.collectionPosted!==true||result.externalProviderApiVerified!==false||
   result.subscriptionExtended!==false||result.commissionPosted!==false||
   result.payoutAuthorized!==false)throw invalid();
 return result as ManualReceiptResult;
}
