import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saasEvidenceIndependentReviewInput}
 from '../src/dealer/saas-evidence-independent-review-schema.js';
import {listEvidenceIndependentReview,recordEvidenceIndependentReview}
 from '../src/dealer/saas-evidence-independent-review-repository.js';
import {loadIndependentEvidenceReviews,recordIndependentEvidenceReview}
 from '../web/platform-dealers/saas-evidence-independent-review-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const submission='11111111-1111-4111-8111-111111111111';
const proof='22222222-2222-4222-8222-222222222222';
const receipt='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const actor='55555555-5555-4555-8555-555555555555';
const reviewId='66666666-6666-4666-8666-666666666666';
const input={submissionId:submission,
 action:'HOLD_FOR_PROVIDER_AUTHENTICATION' as const,
 reason:'Independent bank authentication has not occurred',
 requestKey:'cp77_refuse_automatic_evidence_ok'};
const fields={
 evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
 providerApiVerified:false,independentProofAccepted:false,
 dealerCommissionPosted:false,payoutAuthorized:false,merchantAccessChanged:false
};
const source={
 submission_id:submission,proof_request_id:proof,receipt_id:receipt,
 shop_id:shop,submitted_at:'2026-11-09T12:00:00Z',
 source_status:'EVIDENCE_SUBMITTED_UNVERIFIED',
 amount_matches:true,channel_matches:true,
 reference_matches:true,settled_at_matches:true,
 review_status:'PENDING_REVIEW',last_reviewed_at:null
};
const page={items:[source],hasNext:false,nextCursor:null,...fields};
const posted={reviewId,submissionId:submission,proofRequestId:proof,
 receiptId:receipt,shopId:shop,status:input.action,...fields};
const response=(status:number,obj:unknown)=>new Response(JSON.stringify(obj),
 {status,headers:{'content-type':'application/json'}});
async function mockFetch<T>(fn:(url:string,init:RequestInit)=>Response,
  task:()=>Promise<T>){
 const before=globalThis.fetch;
 globalThis.fetch=async(url,init)=>fn(String(url),init??{});
 try{return await task();}finally{globalThis.fetch=before;}
}
function tx(rows:Record<string,unknown>[],
  check?:(sql:string,params:unknown[])=>void){
 return {query:async(sql:string,params:unknown[])=>{
   check?.(sql,params);return {rows,rowCount:rows.length};
 }} as unknown as ControlTx;
}

test('CP77 allows HOLD/REJECT/REVOKE only; cannot forge verified approval, suspension or payout',()=>{
 for(const action of ['HOLD_FOR_PROVIDER_AUTHENTICATION','REJECT_EVIDENCE','REVOKE_EVIDENCE'])
   assert.equal(saasEvidenceIndependentReviewInput.safeParse({...input,action}).success,true);
 for(const action of ['ACCEPT','APPROVE','VERIFY','PROVIDER_VERIFIED',
   'EARN_COMMISSION','SUSPEND_SHOP','PAYOUT'])
   assert.equal(saasEvidenceIndependentReviewInput.safeParse({...input,action}).success,false);
 for(const extra of [{shopId:shop},{receiptId:receipt},
   {providerApiVerified:true},{independentProofAccepted:true},
   {commissionPosted:true},{payoutAuthorized:true},
   {merchantAccessChanged:true},{settlementReference:'FAKE'},
   {evidenceSha256:'a'.repeat(64)},{signedBankApproval:true}])
   assert.equal(saasEvidenceIndependentReviewInput.safeParse({...input,...extra}).success,false);
});
test('CP77 list uses only metadata-reviewed SQL, no private custody or hash',async()=>{
 const v=await listEvidenceIndependentReview(tx([{
   ...source,submitted_at:new Date(source.submitted_at)
 }],(sql,p)=>{
   assert.match(sql,/saas_settlement_evidence_independent_review/);
   assert.doesNotMatch(sql,/private_custody_reference|evidence_sha256|bank_account|payment_provider/);
   assert.doesNotMatch(sql,/\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
   assert.deepEqual(p,[null,21]);
 }),undefined,20);
 assert.equal(v.items.length,1);
 assert.equal(v.providerApiVerified,false);
 assert.equal(v.payoutAuthorized,false);
});
test('CP77 write derives Shop, receipt and proof from immutable evidence source',async()=>{
 const r=await recordEvidenceIndependentReview(tx([{
   id:reviewId,submission_id:submission,proof_request_id:proof,
   receipt_id:receipt,shop_id:shop,action:input.action
 }],(sql,p)=>{
   assert.match(sql,/INSERT INTO saas_settlement_evidence_review_actions/);
   assert.match(sql,/SELECT e\.id,e\.proof_request_id,e\.receipt_id,e\.shop_id/);
   assert.doesNotMatch(sql,/UPDATE shops|payout|commission_earnings/);
   assert.deepEqual(p,[submission,input.action,actor,input.reason]);
 }),actor,input);
 assert.deepEqual(r,posted);
});
test('CP77 strict authenticated client sends only submission id, disposition and exact requestKey',async()=>{
 await mockFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-evidence-independent-review?limit=20');
   assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');
   return response(200,page);
 },async()=>assert.deepEqual(await loadIndependentEvidenceReviews(),page));
 await mockFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-evidence-independent-reviews');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   assert.deepEqual(JSON.parse(String(init.body)),input);
   return response(201,posted);
 },async()=>assert.deepEqual(await recordIndependentEvidenceReview(input),posted));
});
test('CP77 refuses forged verification, custody leak or invalid status lifecycle in read/write',async()=>{
 for(const bad of [
   {...page,providerApiVerified:true},
   {...page,independentProofAccepted:true},
   {...page,payoutAuthorized:true},
   {...page,merchantAccessChanged:true},
   {...page,items:[{...source,private_custody_reference:'private'}]},
   {...page,items:[{...source,review_status:'APPROVED'}]},
   {...page,items:[{...source,review_status:'REJECT_EVIDENCE',last_reviewed_at:null}]},
   {...page,hasNext:true,nextCursor:null}
 ])await mockFetch(()=>response(200,bad),
   async()=>assert.rejects(loadIndependentEvidenceReviews()));
 for(const bad of [
   {...posted,providerApiVerified:true},
   {...posted,payoutAuthorized:true},{...posted,independentProofAccepted:true},
   {...posted,status:'VERIFIED'},
   {...posted,submissionId:proof},
   {...posted,approvedBy:actor}
 ])await mockFetch(()=>response(201,bad),
   async()=>assert.rejects(recordIndependentEvidenceReview(input)));
});
test('CP77 revocation and rejection remain valid but never imply removal of source data',()=>{
 for(const action of ['REVOKE_EVIDENCE','REJECT_EVIDENCE']){
   const parsed=saasEvidenceIndependentReviewInput.parse({...input,action});
   assert.equal(parsed.action,action);
   assert.equal(Object.keys(parsed).length,4);
 }
});
test('CP77 fail-closed disabled endpoint and invalid cursor',async()=>{
 await assert.rejects(loadIndependentEvidenceReviews('bad'),/Invalid review cursor/);
 await mockFetch(()=>response(503,{code:'NOT_AVAILABLE'}),
   async()=>assert.rejects(loadIndependentEvidenceReviews(),/disabled/));
 await mockFetch(()=>response(409,{code:'EVIDENCE_ALREADY_REVIEWED'}),
   async()=>assert.rejects(recordIndependentEvidenceReview(input),/already held/));
});
