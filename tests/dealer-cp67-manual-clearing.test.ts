import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadApprovedReceivingAccounts,loadManualClearingCandidates,
  submitManualClearingCandidate
} from '../web/platform-dealers/manual-clearing-admin-api.js';
import {manualClearingInput} from '../src/dealer/manual-clearing-schema.js';

const source='11111111-1111-4111-8111-111111111111';
const account='22222222-2222-4222-8222-222222222222';
const id='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const input={
  allocationCandidateId:source,receivingAccountId:account,
  statementSha256:'f'.repeat(64),observedSettledAt:'2026-11-09T12:30:00Z',
  reason:'Synthetic independent Finance checked official statement',
  requestKey:'cp67_manual_clearing_123456'
};
const receipt={candidateId:id,allocationCandidateId:source,shopId:shop,
  grossMinor:'12345',status:'MANUAL_CLEARING_CANDIDATE',
  collectionPosted:false,externalProviderVerified:false,earningPosted:false,
  payoutAuthorized:false
};
const response=(code:number,data:unknown)=>new Response(JSON.stringify(data),{
  status:code,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(url:string,opts:RequestInit)=>Promise<Response>,
  fn:()=>Promise<T>):Promise<T>{
  const old=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>handler(String(url),opts??{});
  try{return await fn();}finally{globalThis.fetch=old;}
}
test('strict manual clearing input rejects fake shop/amount/account activation and gateway token',()=>{
 assert.equal(manualClearingInput.parse(input).allocationCandidateId,source);
 for(const value of [
  {...input,shopId:shop},{...input,grossMinor:'99999'},
  {...input,collectionPosted:true},{...input,accountFingerprint:'0'.repeat(64)},
  {...input,statementSha256:'wrong'},{...input,observedSettledAt:'wrong'},
  {...input,bankApiSecret:'secret'}
 ])assert.equal(manualClearingInput.safeParse(value).success,false);
});
test('only masked, owner-approved receiving account metadata may reach browser',async()=>{
 await mocked(async(url,options)=>{
   assert.equal(url,'/api/platform/manual-saas-receiving-accounts');
   assert.equal(options.credentials,'same-origin');
   return response(200,{items:[{
     id:account,payment_channel:'BKASH_MERCHANT',masked_label:'Synthetic bKash ***2026'
   }],sourceApprovedOnly:true,collectionPosted:false});
 },async()=>assert.equal((await loadApprovedReceivingAccounts()).items.length,1));
 for(const v of [
   {items:[{id:account,payment_channel:'BKASH_MERCHANT',masked_label:'Synthetic bKash ***2026',
     account_fingerprint:'0'.repeat(64)}],sourceApprovedOnly:true,collectionPosted:false},
   {items:[],sourceApprovedOnly:true,collectionPosted:true},
   {items:[],sourceApprovedOnly:false,collectionPosted:false}
 ])await mocked(async()=>response(200,v),
   async()=>assert.rejects(loadApprovedReceivingAccounts(),/যাচাই হয়নি/));
});
test('clearing submission uses only two IDs, evidence digest, time, reason and retry key',async()=>{
 await mocked(async(url,options)=>{
   assert.equal(url,'/api/platform/manual-saas-clearing-candidates');
   assert.equal(options.method,'POST');
   assert.equal(options.credentials,'same-origin');
   assert.equal(options.cache,'no-store');
   assert.deepEqual(JSON.parse(String(options.body)),input);
   assert.equal(String(options.body).includes('fileBytes'),false);
   return response(201,receipt);
 },async()=>assert.equal((await submitManualClearingCandidate(input)).status,
   'MANUAL_CLEARING_CANDIDATE'));
});
test('forged paid revenue, provider verified, dealer earning, payout and unexpected fields refused',async()=>{
 for(const v of [
   {...receipt,status:'CLEARED'},
   {...receipt,collectionPosted:true},
   {...receipt,externalProviderVerified:true},
   {...receipt,earningPosted:true},
   {...receipt,payoutAuthorized:true},
   {...receipt,grossMinor:'0'},
   {...receipt,bankBalance:'99999'},
   {...receipt,allocationCandidateId:shop},
   {...receipt,shopId:'fake'}
 ])await mocked(async()=>response(201,v),
  async()=>assert.rejects(submitManualClearingCandidate(input),/যাচাই হয়নি/));
});
test('immutable clearing history is bounded, no false collected-total projection',async()=>{
 const row={
   id,allocation_candidate_id:source,shop_id:shop,receiving_account_id:account,
   payment_channel:'BKASH_MERCHANT',external_reference:'CP67TXN00001',
   gross_minor:'12345',observed_settled_at:'2026-11-09T12:30:00Z',
   created_at:'2026-11-09T12:31:00Z'
 };
 await mocked(async(url)=>{
   assert.equal(url,'/api/platform/manual-saas-clearing-candidates?limit=20');
   return response(200,{items:[row],hasNext:false,nextCursor:null,
     collectionPosted:false,externalProviderVerified:false,
     earningPosted:false,payoutAuthorized:false});
 },async()=>assert.equal((await loadManualClearingCandidates()).items.length,1));
 for(const v of [
   {items:[{...row,merchantPOSBill:'private'}],hasNext:false,nextCursor:null,
     collectionPosted:false,externalProviderVerified:false,
     earningPosted:false,payoutAuthorized:false},
   {items:[row],hasNext:false,nextCursor:null,
     collectionPosted:true,externalProviderVerified:false,
     earningPosted:false,payoutAuthorized:false},
   {items:[],hasNext:true,nextCursor:null,
     collectionPosted:false,externalProviderVerified:false,
     earningPosted:false,payoutAuthorized:false}
 ])await mocked(async()=>response(200,v),
   async()=>assert.rejects(loadManualClearingCandidates(),/যাচাই হয়নি/));
});
