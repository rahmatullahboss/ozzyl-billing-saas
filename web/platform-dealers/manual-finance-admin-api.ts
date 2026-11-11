/**
 * Private, finance-authority-only evidence attestation client. This DOES NOT
 * confirm money collected in accounting, renew SaaS, or post commissions.
 */
import {takaToMinor} from './dealer-contract-draft.js';
import {fingerprintEvidence,loadManualClaims,type ManualClaimRow}
  from './manual-evidence-admin-api.js';
export {takaToMinor,fingerprintEvidence,loadManualClaims};
export type {ManualClaimRow};

export type FinanceAttestationBody={
  settlementReference:string;grossReceivedMinor:string;
  statementSha256:string;statementCheckedAt:string;
  reason:string;requestKey:string;
};
export type FinanceStatus={
  eligible:boolean;attestationOnly:true;collectionVerified:false;commissionPosted:false;
};
export type FinanceQueueItem={
  id:string;shop_id:string;payment_channel:'BKASH_MERCHANT'|'BANK_TRANSFER';
  external_reference:string;amount_minor:string;reviewed_statement_sha256:string;
  evidence_reviewed_at:string;
};
export type FinanceQueue={
  items:FinanceQueueItem[];hasNext:boolean;nextCursor:string|null;
  collectionVerified:false;commissionPosted:false;
};
export type FinanceRecord={
  id:string;claim_id:string;shop_id:string;
  settlement_reference:string;gross_received_minor:string;
  statement_checked_at:string;created_at:string;
};
export type FinancePage={
  items:FinanceRecord[];hasNext:boolean;nextCursor:string|null;
  collectionVerified:false;commissionPosted:false;
};
const base='/api/platform/';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hex=/^[a-f0-9]{64}$/;
const amount=/^[1-9]\d{0,14}$/;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const invalid=()=>new Error('Finance statement-এর ফল যাচাই হয়নি; আয় বা কমিশন নিশ্চিত নয়।');
const str=(v:unknown):v is string=>typeof v==='string';
async function request(path:string,method:'GET'|'POST',body?:unknown):Promise<unknown>{
  // Nothing here can change payout, SaaS entitlement, POS invoices or account roles.
  if(!path.startsWith(base)||path.includes('..'))throw invalid();
  let ok=false;
  if(method==='GET'){
    ok=path===base+'manual-finance-capability'||
      /^\/api\/platform\/manual-finance-(?:attestations|queue)\?limit=20(?:&cursor=[0-9a-f-]{36})?$/.test(path);
  }else{
    ok=/^\/api\/platform\/manual-subscription-claims\/[0-9a-f-]{36}\/finance-attest$/.test(path);
  }
  if(!ok)throw invalid();
  let response:Response;
  try{
    response=await fetch(path,{
      method,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},
      ...(method==='POST'?{body:JSON.stringify(body)}:{})
    });
  }catch{throw new Error('Finance অনুরোধের ফল অনিশ্চিত—একই requestKey দিয়ে আবার চেষ্টা করুন।');}
  const value:unknown=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(response.status===403?'Finance Approver অনুমতি নেই।':
    response.status===503?'Finance attestation সেবা এখনো অনুমোদিত নয়।':
    response.status===409?'Statement/claim মিলছে না অথবা আগেই attestation হয়েছে।':
    response.status===401?'সেশন শেষ—আবার লগইন করুন।':
    'Finance অনুরোধের ফল নিশ্চিত নয়—একই key দিয়ে Retry করুন।');
  return value;
}
export async function loadFinanceCapability():Promise<FinanceStatus>{
  const value=await request(base+'manual-finance-capability','GET');
  if(!object(value)||!only(value,['eligible','attestationOnly','collectionVerified','commissionPosted'])||
    typeof value.eligible!=='boolean'||value.attestationOnly!==true||
    value.collectionVerified!==false||value.commissionPosted!==false)throw invalid();
  return value as FinanceStatus;
}
export async function loadFinanceAttestations(cursor?:string):Promise<FinancePage>{
  if(cursor&&!uuid.test(cursor))throw invalid();
  const path=base+'manual-finance-attestations?limit=20'+(cursor?'&cursor='+cursor:'');
  const data=await request(path,'GET');
  if(!object(data)||!only(data,['items','hasNext','nextCursor','collectionVerified','commissionPosted'])||
    !Array.isArray(data.items)||data.items.length>20||typeof data.hasNext!=='boolean'||
    data.collectionVerified!==false||data.commissionPosted!==false||
    !(data.nextCursor===null||(str(data.nextCursor)&&uuid.test(data.nextCursor))))throw invalid();
  for(const row of data.items){
    if(!object(row)||!only(row,['id','claim_id','shop_id','settlement_reference',
      'gross_received_minor','statement_checked_at','created_at'])||
      !str(row.id)||!uuid.test(row.id)||!str(row.claim_id)||!uuid.test(row.claim_id)||
      !str(row.shop_id)||!uuid.test(row.shop_id)||
      !str(row.settlement_reference)||!str(row.gross_received_minor)||!amount.test(row.gross_received_minor)||
      !str(row.statement_checked_at)||!str(row.created_at))throw invalid();
  }
  if(data.hasNext){
    if(!data.items.length||data.nextCursor!==data.items.at(-1)?.id)throw invalid();
  }else if(data.nextCursor!==null)throw invalid();
  return data as FinancePage;
}
export async function loadFinanceQueue(cursor?:string):Promise<FinanceQueue>{
  if(cursor&&!uuid.test(cursor))throw invalid();
  const path=base+'manual-finance-queue?limit=20'+(cursor?'&cursor='+cursor:'');
  const data=await request(path,'GET');
  if(!object(data)||!only(data,['items','hasNext','nextCursor','collectionVerified','commissionPosted'])||
    !Array.isArray(data.items)||data.items.length>20||typeof data.hasNext!=='boolean'||
    data.collectionVerified!==false||data.commissionPosted!==false||
    !(data.nextCursor===null||(str(data.nextCursor)&&uuid.test(data.nextCursor))))throw invalid();
  for(const row of data.items){
    if(!object(row)||!only(row,['id','shop_id','payment_channel','external_reference',
      'amount_minor','reviewed_statement_sha256','evidence_reviewed_at'])||
      !str(row.id)||!uuid.test(row.id)||!str(row.shop_id)||!uuid.test(row.shop_id)||
      !['BKASH_MERCHANT','BANK_TRANSFER'].includes(String(row.payment_channel))||
      !str(row.external_reference)||!str(row.amount_minor)||!amount.test(row.amount_minor)||
      !str(row.reviewed_statement_sha256)||!hex.test(row.reviewed_statement_sha256)||
      !str(row.evidence_reviewed_at))throw invalid();
  }
  if(data.hasNext){
    if(!data.items.length||data.nextCursor!==data.items.at(-1)?.id)throw invalid();
  }else if(data.nextCursor!==null)throw invalid();
  return data as FinanceQueue;
}
export async function submitFinanceAttestation(claimId:string,body:FinanceAttestationBody){
  const normalized={...body,settlementReference:body.settlementReference.trim().toUpperCase()};
  if(!uuid.test(claimId)||!amount.test(body.grossReceivedMinor)||
    !/^[A-Z0-9_/-]{6,64}$/.test(normalized.settlementReference)||
    !hex.test(body.statementSha256)||!/^[A-Za-z0-9_-]{16,100}$/.test(body.requestKey))
    throw invalid();
  const value=await request(base+'manual-subscription-claims/'+claimId+'/finance-attest','POST',normalized);
  if(!object(value)||!only(value,['claimId','attestationId','status','collectionVerified','commissionPosted'])||
    value.claimId!==claimId||!str(value.attestationId)||!uuid.test(value.attestationId)||
    value.status!=='MANUAL_STATEMENT_ATTESTED'||
    value.collectionVerified!==false||value.commissionPosted!==false)throw invalid();
  return value as {claimId:string;attestationId:string;status:'MANUAL_STATEMENT_ATTESTED';
    collectionVerified:false;commissionPosted:false};
}
