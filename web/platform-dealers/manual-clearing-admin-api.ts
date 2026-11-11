/** Manual statement clearing CANDIDATES are not verified provider receipts. */
export type AccountRow={id:string;payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';masked_label:string};
export type AccountPage={
  items:AccountRow[];sourceApprovedOnly:true;collectionPosted:false
};
export type ClearingInput={
  allocationCandidateId:string;receivingAccountId:string;
  statementSha256:string;observedSettledAt:string;
  reason:string;requestKey:string
};
export type ClearingReceipt={
  candidateId:string;allocationCandidateId:string;shopId:string;grossMinor:string;
  status:'MANUAL_CLEARING_CANDIDATE';collectionPosted:false;
  externalProviderVerified:false;earningPosted:false;payoutAuthorized:false
};
export type ClearingRow={
  id:string;allocation_candidate_id:string;shop_id:string;receiving_account_id:string;
  payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';external_reference:string;
  gross_minor:string;observed_settled_at:string;created_at:string
};
export type ClearingPage={
  items:ClearingRow[];hasNext:boolean;nextCursor:string|null;
  collectionPosted:false;externalProviderVerified:false;
  earningPosted:false;payoutAuthorized:false
};
const accountUrl='/api/platform/manual-saas-receiving-accounts';
const clearingUrl='/api/platform/manual-saas-clearing-candidates';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money=/^[1-9]\d{0,14}$/;
const hex=/^[a-f0-9]{64}$/;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const str=(v:unknown):v is string=>typeof v==='string';
const invalid=()=>new Error('Clearing প্রমাণ যাচাই হয়নি; paid collection, commission বা payout নয়।');
async function request(url:string,method:'GET'|'POST',body?:unknown):Promise<unknown>{
  const valid=method==='POST'?url===clearingUrl:
    url===accountUrl||
    /^\/api\/platform\/manual-saas-clearing-candidates\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(url);
  if(!valid)throw invalid();
  let res:Response;
  try{
    res=await fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})});
  }catch{throw new Error('Clearing request অনিশ্চিত; একই requestKey দিয়ে Retry করুন।');}
  const parsed:unknown=await res.json().catch(()=>null);
  if(!res.ok)throw new Error(res.status===503?'Clearing সেবা অনুমোদিত নয়।':
    res.status===401||res.status===403?'স্বতন্ত্র Finance অনুমতি নেই।':
    res.status===409?'Account, actor, statement, amount বা source মেলেনি/duplicate।':
    'Clearing request অনিশ্চিত; একই requestKey দিয়ে Retry করুন।');
  return parsed;
}
export async function loadApprovedReceivingAccounts():Promise<AccountPage>{
  const value=await request(accountUrl,'GET');
  if(!object(value)||!only(value,['items','sourceApprovedOnly','collectionPosted'])||
    !Array.isArray(value.items)||value.items.length>100||
    value.sourceApprovedOnly!==true||value.collectionPosted!==false)throw invalid();
  for(const v of value.items){
    if(!object(v)||!only(v,['id','payment_channel','masked_label'])||
      !str(v.id)||!uuid.test(v.id)||
      !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(v.payment_channel))||
      !str(v.masked_label)||v.masked_label.length<5||v.masked_label.length>64)
      throw invalid();
  }
  return value as AccountPage;
}
export async function loadManualClearingCandidates(cursor?:string):Promise<ClearingPage>{
  if(cursor&&!uuid.test(cursor))throw invalid();
  const value=await request(clearingUrl+'?limit=20'+(cursor?'&cursor='+cursor:''),'GET');
  if(!object(value)||!only(value,['items','hasNext','nextCursor',
    'collectionPosted','externalProviderVerified','earningPosted','payoutAuthorized'])||
    !Array.isArray(value.items)||value.items.length>20||typeof value.hasNext!=='boolean'||
    value.collectionPosted!==false||value.externalProviderVerified!==false||
    value.earningPosted!==false||value.payoutAuthorized!==false||
    !(value.nextCursor===null||(str(value.nextCursor)&&uuid.test(value.nextCursor))))
    throw invalid();
  for(const row of value.items){
    if(!object(row)||!only(row,['id','allocation_candidate_id','shop_id',
      'receiving_account_id','payment_channel','external_reference','gross_minor',
      'observed_settled_at','created_at'])||
      !str(row.id)||!uuid.test(row.id)||!str(row.allocation_candidate_id)||
      !uuid.test(row.allocation_candidate_id)||!str(row.shop_id)||!uuid.test(row.shop_id)||
      !str(row.receiving_account_id)||!uuid.test(row.receiving_account_id)||
      !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(row.payment_channel))||
      !str(row.external_reference)||!str(row.gross_minor)||!money.test(row.gross_minor)||
      !str(row.observed_settled_at)||!str(row.created_at))throw invalid();
  }
  if(value.hasNext){
    if(!value.items.length||value.nextCursor!==value.items.at(-1)?.id)throw invalid();
  }else if(value.nextCursor!==null)throw invalid();
  return value as ClearingPage;
}
export async function submitManualClearingCandidate(body:ClearingInput):Promise<ClearingReceipt>{
  if(!uuid.test(body.allocationCandidateId)||!uuid.test(body.receivingAccountId)||
    !hex.test(body.statementSha256)||!Number.isFinite(Date.parse(body.observedSettledAt))||
    body.reason.trim().length<8||body.reason.length>500||
    !/^[A-Za-z0-9_-]{16,100}$/.test(body.requestKey))throw invalid();
  const response=await request(clearingUrl,'POST',body);
  if(!object(response)||!only(response,['candidateId','allocationCandidateId','shopId',
    'grossMinor','status','collectionPosted','externalProviderVerified','earningPosted',
    'payoutAuthorized'])||!str(response.candidateId)||!uuid.test(response.candidateId)||
    response.allocationCandidateId!==body.allocationCandidateId||
    !str(response.shopId)||!uuid.test(response.shopId)||!str(response.grossMinor)||
    !money.test(response.grossMinor)||response.status!=='MANUAL_CLEARING_CANDIDATE'||
    response.collectionPosted!==false||response.externalProviderVerified!==false||
    response.earningPosted!==false||response.payoutAuthorized!==false)throw invalid();
  return response as ClearingReceipt;
}
