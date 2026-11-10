/**
 * Private Platform-only manual SaaS payment EVIDENCE, never verified collection.
 * No gateway, QR scan, merchant POS payment, subscription renewal or dealer payout.
 */
import {takaToMinor,minorToTaka} from './dealer-contract-draft.js';

export type ManualClaimBody={
  shopId:string;paymentChannel:'BKASH_MERCHANT'|'BANK_TRANSFER';
  externalReference:string;amountMinor:string;paidAt:string;
  subscriptionFrom:string;subscriptionTo:string;statementSha256:string;
  reason:string;requestKey:string;
};
export type ManualReviewBody={
  decision:'EVIDENCE_CHECKED'|'REJECTED';
  confirmedExternalReference:string;confirmedAmountMinor:string;
  reviewedStatementSha256:string;reason:string;requestKey:string;
};
export type ManualClaimRow={
  id:string;shop_id:string;payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
  external_reference:string;amount_minor:string;paid_at:string;
  subscription_from:string;subscription_to:string;statement_sha256:string;
  created_by:string;created_at:string;status:'PENDING'|'EVIDENCE_CHECKED'|'REJECTED';
  reviewer_id:string|null;reviewed_at:string|null;
};
export type ManualClaimsPage={
  items:ManualClaimRow[];hasNext:boolean;nextCursor:string|null;
  collectionVerified:false;commissionPosted:false
};
const root='/api/platform/manual-subscription-claims';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hex=/^[a-f0-9]{64}$/;
const money=/^[1-9]\d{0,14}$/;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:Record<string,unknown>,allow:string[])=>Object.keys(x).every(k=>allow.includes(k));
const invalid=()=>new Error('ম্যানুয়াল প্রমাণের সার্ভার উত্তর যাচাই করা যায়নি; কোনো টাকা বা কমিশন নিশ্চিত নয়।');
const str=(v:unknown):v is string=>typeof v==='string';
function validReceipt(x:unknown,kind:'claim'|'review',target:string,decision?:string){
  if(!obj(x))throw invalid();
  if(x.collectionVerified!==false||x.commissionPosted!==false)throw invalid();
  if(kind==='claim'){
    if(!keys(x,['claimId','status','collectionVerified','commissionPosted'])||
      !str(x.claimId)||!uuid.test(x.claimId)||x.status!=='PENDING')throw invalid();
  }else if(!keys(x,['claimId','reviewId','status','collectionVerified','commissionPosted'])||
    x.claimId!==target||!str(x.reviewId)||!uuid.test(x.reviewId)||x.status!==decision)throw invalid();
  return x;
}
async function request(path:string,method:'GET'|'POST',body?:unknown):Promise<unknown>{
  const match=path===root||(
    method==='GET'&&new RegExp('^'+root.replaceAll('/','\\/')+'\\?limit=20(?:&cursor=[a-f0-9-]{36})?$').test(path)
  )||(
    method==='POST'&&new RegExp('^'+root.replaceAll('/','\\/')+'\\/[a-f0-9-]{36}\\/review$').test(path)
  );
  if(!match||path.includes('..'))throw new Error('অজানা evidence API ব্যবহার করা যাবে না।');
  let response:Response;
  try{response=await fetch(path,{
    method,credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'accept':'application/json','content-type':'application/json','x-ozzyl-client':'1'},
    ...(method==='POST'?{body:JSON.stringify(body)}:{})
  });}catch{
    throw new Error('সার্ভারের ফল অনিশ্চিত। একই requestKey দিয়ে আবার চেষ্টা করুন।');
  }
  const payload:unknown=await response.json().catch(()=>null);
  if(!response.ok){
    // Never expose raw SQL, arbitrary provider messages, wallet/account secrets.
    throw new Error(response.status===503?'ম্যানুয়াল প্রমাণ সেবা এখনও চালু হয়নি।':
      response.status===401||response.status===403?'অনুমোদিত Admin অনুমতি নেই।':
      response.status===409?'একই reference/অনুরোধ অথবা review-তে বিরোধ রয়েছে।':
      'অনুরোধের ফল নিশ্চিত নয়। একই requestKey দিয়ে যাচাই করুন।');
  }
  return payload;
}
export async function loadManualClaims(cursor?:string):Promise<ManualClaimsPage>{
  if(cursor&&!uuid.test(cursor))throw new Error('অবৈধ cursor');
  const path=root+'?limit=20'+(cursor?'&cursor='+cursor:'');
  const payload=await request(path,'GET');
  if(!obj(payload)||!keys(payload,['items','hasNext','nextCursor','collectionVerified','commissionPosted'])||
    !Array.isArray(payload.items)||payload.items.length>20||typeof payload.hasNext!=='boolean'||
    payload.collectionVerified!==false||payload.commissionPosted!==false||
    !(payload.nextCursor===null||(str(payload.nextCursor)&&uuid.test(payload.nextCursor))))
    throw invalid();
  for(const item of payload.items){
    if(!obj(item)||!keys(item,['id','shop_id','payment_channel','external_reference','amount_minor',
      'paid_at','subscription_from','subscription_to','statement_sha256','created_by','created_at',
      'status','reviewer_id','reviewed_at'])||
      !str(item.id)||!uuid.test(item.id)||!str(item.shop_id)||!uuid.test(item.shop_id)||
      !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(item.payment_channel))||
      !str(item.external_reference)||!str(item.amount_minor)||!money.test(item.amount_minor)||
      !str(item.paid_at)||!str(item.subscription_from)||!str(item.subscription_to)||
      !str(item.statement_sha256)||!hex.test(item.statement_sha256)||
      !str(item.created_by)||!uuid.test(item.created_by)||!str(item.created_at)||
      !['PENDING','EVIDENCE_CHECKED','REJECTED'].includes(String(item.status))||
      !(item.reviewer_id===null||(str(item.reviewer_id)&&uuid.test(item.reviewer_id)))||
      !(item.reviewed_at===null||str(item.reviewed_at)))throw invalid();
  }
  if(payload.hasNext){
    if(payload.items.length===0||
      payload.nextCursor!==(payload.items.at(-1) as {id:string}).id)throw invalid();
  }else if(payload.nextCursor!==null)throw invalid();
  return payload as ManualClaimsPage;
}
export async function createManualClaim(body:ManualClaimBody){
  const normalized={...body,externalReference:body.externalReference.toUpperCase().trim()};
  if(!uuid.test(body.shopId)||!money.test(body.amountMinor)||!hex.test(body.statementSha256)||
    !/^[A-Z0-9_/-]{6,64}$/.test(normalized.externalReference)||
    !(body.subscriptionFrom<body.subscriptionTo))throw invalid();
  return validReceipt(await request(root,'POST',normalized),'claim','');
}
export async function reviewManualEvidence(claimId:string,body:ManualReviewBody){
  if(!uuid.test(claimId)||!money.test(body.confirmedAmountMinor)||!hex.test(body.reviewedStatementSha256))
    throw invalid();
  const normalized={...body,confirmedExternalReference:body.confirmedExternalReference.toUpperCase().trim()};
  return validReceipt(await request(root+'/'+claimId+'/review','POST',normalized),
    'review',claimId,body.decision);
}
export {takaToMinor,minorToTaka};
/** Genuine local image/PDF bytes are fingerprinted; NEVER uploaded to server. */
export async function fingerprintEvidence(file:File):Promise<string>{
  if(file.size<8||file.size>5*1024*1024)throw new Error('সর্বোচ্চ ৫ MB-এর আসল প্রমাণ ফাইল নির্বাচন করুন।');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const pdf=bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
  const png=bytes.slice(0,8).every((x,i)=>x===[137,80,78,71,13,10,26,10][i]);
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const ext=file.name.toLowerCase();
  const compatible=(pdf&&ext.endsWith('.pdf')&&(!file.type||file.type==='application/pdf'))||
    (png&&ext.endsWith('.png')&&(!file.type||file.type==='image/png'))||
    (jpeg&&(ext.endsWith('.jpg')||ext.endsWith('.jpeg'))&&
      (!file.type||file.type==='image/jpeg'));
  if(!compatible)throw new Error('সঠিক PNG, JPG বা PDF প্রমাণ ফাইল দিন।');
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
