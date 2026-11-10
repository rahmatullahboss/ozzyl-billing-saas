/**
 * Finance-only SaaS allocation CANDIDATES, not paid receipts.
 * No client-supplied shop, period, reference or money is accepted.
 */
export type AllocationCommand={
  financeAttestationId:string;reason:string;requestKey:string;
};
export type AllocationReceipt={
  allocationId:string;financeAttestationId:string;shopId:string;amountMinor:string;
  status:'ALLOCATION_CANDIDATE';collectionVerified:false;
  commissionPosted:false;subscriptionExtended:false;
};
export type AllocationRow={
  id:string;finance_attestation_id:string;shop_id:string;
  payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
  external_reference:string;amount_minor:string;
  subscription_from:string;subscription_to:string;created_at:string;
};
export type AllocationPage={
  items:AllocationRow[];hasNext:boolean;nextCursor:string|null;
  collectionVerified:false;commissionPosted:false;subscriptionExtended:false;
};
const base='/api/platform/manual-subscription-allocation-candidates';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money=/^[1-9]\d{0,14}$/;
const object=(v:unknown):v is Record<string,unknown>=>
  v!==null&&typeof v==='object'&&!Array.isArray(v);
const only=(v:Record<string,unknown>,allowed:string[])=>
  Object.keys(v).every(k=>allowed.includes(k));
const invalid=()=>new Error('Subscription allocation যাচাই হয়নি; কোনো collection বা commission নিশ্চিত নয়।');
const str=(v:unknown):v is string=>typeof v==='string';
async function request(method:'GET'|'POST',path:string,body?:unknown):Promise<unknown>{
  if(method==='GET'&&!/^\/api\/platform\/manual-subscription-allocation-candidates\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(path))
    throw invalid();
  if(method==='POST'&&path!==base)throw invalid();
  let response:Response;
  try{
    response=await fetch(path,{
      method,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})
    });
  }catch{throw new Error('Allocation অনুরোধের ফল অনিশ্চিত—একই requestKey দিয়ে Retry করুন।');}
  const result:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(response.status===503?'Allocation সেবা অনুমোদিত নয়।':
    response.status===401||response.status===403?'স্বতন্ত্র Finance অনুমতি নেই।':
    response.status===409?'একই Finance attestation ইতিমধ্যে বরাদ্দ হয়েছে অথবা প্রমাণ মেলেনি।':
    'Allocation অনুরোধের ফল নিশ্চিত নয়—একই key দিয়ে Retry করুন।');
  return result;
}
export async function loadManualAllocationCandidates(cursor?:string):Promise<AllocationPage>{
  if(cursor&&!uuid.test(cursor))throw invalid();
  const result=await request('GET',base+'?limit=20'+(cursor?'&cursor='+cursor:''));
  if(!object(result)||!only(result,['items','hasNext','nextCursor','collectionVerified',
    'commissionPosted','subscriptionExtended'])||!Array.isArray(result.items)||
    result.items.length>20||typeof result.hasNext!=='boolean'||
    result.collectionVerified!==false||result.commissionPosted!==false||
    result.subscriptionExtended!==false||
    !(result.nextCursor===null||(str(result.nextCursor)&&uuid.test(result.nextCursor))))
    throw invalid();
  for(const row of result.items){
    if(!object(row)||!only(row,['id','finance_attestation_id','shop_id','payment_channel',
      'external_reference','amount_minor','subscription_from','subscription_to','created_at'])||
      !str(row.id)||!uuid.test(row.id)||!str(row.finance_attestation_id)||
      !uuid.test(row.finance_attestation_id)||!str(row.shop_id)||!uuid.test(row.shop_id)||
      !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(row.payment_channel))||
      !str(row.external_reference)||!str(row.amount_minor)||!money.test(row.amount_minor)||
      !str(row.subscription_from)||!str(row.subscription_to)||!str(row.created_at))
      throw invalid();
  }
  if(result.hasNext){
    if(!result.items.length||result.nextCursor!==result.items.at(-1)?.id)throw invalid();
  }else if(result.nextCursor!==null)throw invalid();
  return result as AllocationPage;
}
export async function submitManualAllocationCandidate(command:AllocationCommand):Promise<AllocationReceipt>{
  if(!uuid.test(command.financeAttestationId)||command.reason.trim().length<8||
    command.reason.length>500||!/^[A-Za-z0-9_-]{16,100}$/.test(command.requestKey))throw invalid();
  const result=await request('POST',base,command);
  if(!object(result)||!only(result,['allocationId','financeAttestationId',
    'shopId','amountMinor','status','collectionVerified','commissionPosted','subscriptionExtended'])||
    !str(result.allocationId)||!uuid.test(result.allocationId)||
    result.financeAttestationId!==command.financeAttestationId||
    !str(result.shopId)||!uuid.test(result.shopId)||
    !str(result.amountMinor)||!money.test(result.amountMinor)||
    result.status!=='ALLOCATION_CANDIDATE'||result.collectionVerified!==false||
    result.commissionPosted!==false||result.subscriptionExtended!==false)
    throw invalid();
  return result as AllocationReceipt;
}
