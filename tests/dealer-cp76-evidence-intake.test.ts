import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {saasSettlementEvidenceInput} from '../src/dealer/saas-settlement-evidence-schema.js';
import {listSaasSettlementEvidenceQueue,submitSaasSettlementEvidence}
  from '../src/dealer/saas-settlement-evidence-repository.js';
import {digestLocalStatement,loadEvidenceQueue,submitEvidence}
  from '../web/platform-dealers/saas-settlement-evidence-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const request='11111111-1111-4111-8111-111111111111';
const receipt='22222222-2222-4222-8222-222222222222';
const shop='33333333-3333-4333-8333-333333333333';
const submission='44444444-4444-4444-8444-444444444444';
const actor='55555555-5555-4555-8555-555555555555';
const pdf='%PDF-1.7\nsynthetic QA only\n%%EOF';
const digest=createHash('sha256').update(pdf).digest('hex');
const input={proofRequestId:request,observedAmountMinor:'12345',
  observedPaymentChannel:'BANK_TRANSFER' as const,
  observedExternalReference:'CP75_QA_PAY_01',
  observedSettledAt:'2026-11-09T12:00:00.000Z',
  evidenceSha256:digest,privateCustodyReference:'QA_PRIVATE_STORE_2026',
  reason:'Source integrity quarantine only',requestKey:'cp76_independent_evidence_2026'};
const flags={
 evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
 providerApiVerified:false,independentProofAccepted:false,
 dealerCommissionPosted:false,payoutAuthorized:false
};
const row={request_id:request,receipt_id:receipt,shop_id:shop,
  original_received_minor:'12345',request_status:'AWAITING_EXTERNAL_PROOF',
  requested_at:'2026-11-09T12:12:00Z',submission_count:0,
  metadata_matches_count:0};
const page={items:[row],hasNext:false,nextCursor:null,...flags};
const posted={submissionId:submission,proofRequestId:request,
 receiptId:receipt,shopId:shop,status:'EVIDENCE_SUBMITTED_UNVERIFIED',
 amountMatches:true,channelMatches:true,referenceMatches:true,
 settledAtMatches:true,...flags};
const json=(status:number,x:unknown)=>new Response(JSON.stringify(x),
 {status,headers:{'content-type':'application/json'}});
async function withFetch<T>(
 fn:(url:string,init:RequestInit)=>Response|Promise<Response>,
 task:()=>Promise<T>
){const prior=globalThis.fetch;
 globalThis.fetch=async(url,init)=>fn(String(url),init??{});
 try{return await task();}finally{globalThis.fetch=prior;}
}
const fakeTx=(rows:Record<string,unknown>[],observe?:(sql:string,p:unknown[])=>void)=>
 ({query:async(sql:string,p:unknown[])=>{observe?.(sql,p);
 return {rows,rowCount:rows.length};}} as unknown as ControlTx);

test('CP76 only allows observed metadata, no authenticated/certified/commission fields',()=>{
 assert.equal(saasSettlementEvidenceInput.safeParse(input).success,true);
 for(const forged of [
  {shopId:shop},{receiptId:receipt},{sourceMinor:'12345'},
  {providerApiVerified:true},{independentProofAccepted:true},
  {dealerCommissionPosted:true},{payoutAuthorized:true},
  {proofApproved:true},{refundDecision:'SUSPEND'},
  {privateCustodyReference:'https://bad.example/statement'},
  {evidenceSha256:'not-sha256'},{observedAmountMinor:'-1'},
  {observedExternalReference:'bank ref'},
  {observedPaymentChannel:'POS_CASH'}
 ])assert.equal(saasSettlementEvidenceInput.safeParse({...input,...forged}).success,false);
});

test('CP76 local PDF digest is real SHA256 but never uploads bytes',async()=>{
 const file=new File([pdf],'statement.pdf',{type:'application/pdf'});
 assert.equal(await digestLocalStatement(file),digest);
 await assert.rejects(digestLocalStatement(
   new File(['%TXT-','not pdf'],'forged.pdf',{type:'application/pdf'})),/PDF signature/);
 await assert.rejects(digestLocalStatement(
   new File(['A'.repeat(9*1024*1024)],'large.csv',{type:'text/csv'})),/8MB/);
 const csv=new File(['a,b,c\n1,2,3\n'],'report.csv',{type:'text/csv'});
 assert.equal((await digestLocalStatement(csv)).length,64);
});

test('CP76 Finance queue SQL summarizes metadata-only matching, not custody docs',async()=>{
 const result=await listSaasSettlementEvidenceQueue(fakeTx([{
   ...row,requested_at:new Date(row.requested_at)
 }],(sql,p)=>{
   assert.match(sql,/saas_settlement_evidence_metadata_review/);
   assert.match(sql,/saas_settlement_proof_requests/);
   assert.doesNotMatch(sql,/private_custody_reference|evidence_sha256|invoice_payments/);
   assert.doesNotMatch(sql,/\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
   assert.deepEqual(p,[null,21]);
 }),undefined,20);
 assert.equal(result.items.length,1);
 assert.equal(result.providerApiVerified,false);
 assert.equal(result.independentProofAccepted,false);
});

test('CP76 receipt and Shop derived server-side; response is always UNVERIFIED',async()=>{
 let calls=0;
 const tx={query:async(sql:string,p:unknown[])=>{
   calls++;
   if(calls===1){
     assert.match(sql,/INSERT INTO saas_settlement_evidence_submissions/);
     assert.match(sql,/SELECT p.id,p.receipt_id,p.shop_id,p.original_received_minor/);
     assert.doesNotMatch(sql,/UPDATE shops|commission_earnings|payouts/);
     assert.deepEqual(p,[request,'12345','BANK_TRANSFER','CP75_QA_PAY_01',
       input.observedSettledAt,digest,'QA_PRIVATE_STORE_2026',actor,
       input.reason]);
     return {rows:[{id:submission,proof_request_id:request,receipt_id:receipt,
       shop_id:shop,status:'EVIDENCE_SUBMITTED_UNVERIFIED'}],rowCount:1};
   }
   assert.match(sql,/saas_settlement_evidence_metadata_review WHERE id=\$1/);
   assert.deepEqual(p,[submission]);
   return {rows:[{amount_matches:true,channel_matches:true,
     reference_matches:true,settled_at_matches:true}],rowCount:1};
 }} as unknown as ControlTx;
 const result=await submitSaasSettlementEvidence(tx,actor,input);
 assert.deepEqual(result,posted);assert.equal(calls,2);
});

test('CP76 source mismatch remains unverified and cannot become earnings',async()=>{
 let calls=0;
 const tx={query:async()=>{
   calls++;
   if(calls===1)return {rows:[{id:submission,proof_request_id:request,
     receipt_id:receipt,shop_id:shop}],rowCount:1};
   return {rows:[{amount_matches:false,channel_matches:false,
     reference_matches:false,settled_at_matches:false}],rowCount:1};
 }} as unknown as ControlTx;
 const result=await submitSaasSettlementEvidence(tx,actor,input);
 assert.equal(result.amountMatches,false);
 assert.equal(result.providerApiVerified,false);
 assert.equal(result.payoutAuthorized,false);
});

test('CP76 strict read and POST reject forged verified response or extra custody disclosure',async()=>{
 await withFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-settlement-evidence-review?limit=20');
   assert.equal(init.method,'GET');assert.equal(init.cache,'no-store');
   return json(200,page);
 },async()=>assert.deepEqual(await loadEvidenceQueue(),page));
 await withFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-settlement-evidence-submissions');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   const body=JSON.parse(String(init.body));
   assert.deepEqual(body,input);
   assert.equal(JSON.stringify(body).includes(pdf),false);
   assert.equal(JSON.stringify(body).includes('statement.pdf'),false);
   return json(201,posted);
 },async()=>assert.deepEqual(await submitEvidence(input),posted));
 for(const bad of [
   {...page,providerApiVerified:true},{...page,independentProofAccepted:true},
   {...page,payoutAuthorized:true},
   {...page,items:[{...row,metadata_matches_count:2}]},
   {...page,items:[{...row,private_custody_reference:'secret'}]},
   {...page,hasNext:true,nextCursor:null}
 ])await withFetch(()=>json(200,bad),
   async()=>assert.rejects(loadEvidenceQueue()));
 for(const bad of [
   {...posted,providerApiVerified:true},{...posted,payoutAuthorized:true},
   {...posted,status:'VERIFIED'},{...posted,proofRequestId:receipt},
   {...posted,privateCustodyReference:'secret'}
 ])await withFetch(()=>json(201,bad),
   async()=>assert.rejects(submitEvidence(input)));
});

test('CP76 default-OFF and forged cursor never claim private evidence accepted',async()=>{
 await assert.rejects(loadEvidenceQueue('wrong'),/Invalid cursor/);
 await withFetch(()=>json(503,{code:'NOT_AVAILABLE'}),
   async()=>assert.rejects(loadEvidenceQueue(),/বন্ধ/));
 await withFetch(()=>json(409,{code:'EXISTS'}),
   async()=>assert.rejects(submitEvidence(input),/আগে জমা/));
});
