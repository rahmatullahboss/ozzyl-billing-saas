import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manualSaasReceiptInput} from '../src/dealer/manual-saas-receipt-schema.js';
import {
  loadOwnerCertificates,loadManualSaasReceipts,postManualSaasReceipt
} from '../web/platform-dealers/manual-saas-receipt-admin-api.js';
const cert='11111111-1111-4111-8111-111111111111';
const clearing='22222222-2222-4222-8222-222222222222';
const shop='33333333-3333-4333-8333-333333333333';
const receipt='44444444-4444-4444-8444-444444444444';
const body={certificateId:cert,clearingCandidateId:clearing,
  reason:'Independent original provider statement checked',requestKey:'cp68_receipt_request_123456'};
const good={receiptId:receipt,certificateId:cert,clearingCandidateId:clearing,
  shopId:shop,receivedMinor:'12345',status:'INTERNAL_MANUAL_SAAS_RECEIPT',
  collectionPosted:true,externalProviderApiVerified:false,
  subscriptionExtended:false,commissionPosted:false,payoutAuthorized:false};
const response=(status:number,data:unknown)=>new Response(JSON.stringify(data),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(f:(url:string,init:RequestInit)=>Promise<Response>,run:()=>Promise<T>){
 const old=globalThis.fetch;globalThis.fetch=async(url,init)=>f(String(url),init??{});
 try{return await run();}finally{globalThis.fetch=old;}
}
test('internal manual SaaS receipt input rejects client amount, Shop, subscriptions and commissions',()=>{
 assert.equal(manualSaasReceiptInput.parse(body).certificateId,cert);
 for(const addition of [
  {shopId:shop},{receivedMinor:'12345'},{subscriptionExtended:true},
  {paidAt:'2026-11-09'},{commissionAmount:'999'},{payoutAuthorized:true},
  {paymentApiVerified:true}
 ])assert.equal(manualSaasReceiptInput.safeParse({...body,...addition}).success,false);
});
test('owner-certified source list is masked and forbids provider API verification claim',async()=>{
 const row={id:cert,clearing_candidate_id:clearing,shop_id:shop,
  payment_channel:'BKASH_MERCHANT',external_reference:'CP68BANK0001',
  received_minor:'12345',verified_settled_at:'2026-11-09T12:30:00Z',
  certified_at:'2026-11-09T13:00:00Z',receiving_account_label:'bKash ***1234'};
 const page={items:[row],hasNext:false,nextCursor:null,ownerCertifiedSourceOnly:true,
  externalProviderApiVerified:false};
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-provider-certificates?limit=20');
   assert.equal(init.credentials,'same-origin');return response(200,page);
 },async()=>assert.equal((await loadOwnerCertificates()).items.length,1));
 for(const v of [
  {...page,externalProviderApiVerified:true},
  {...page,items:[{...row,evidence_custody_reference:'private'}]},
  {...page,items:[{...row,account_fingerprint:'f'.repeat(64)}]}
 ])await mocked(async()=>response(200,v),
   async()=>assert.rejects(loadOwnerCertificates(),/যাচাই হয়নি/));
});
test('internal manual receipt POST accepts only source IDs, reason and exact replay key',async()=>{
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-manual-collection-receipts');
   assert.equal(init.method,'POST');assert.equal(init.cache,'no-store');
   assert.equal(init.credentials,'same-origin');
   assert.deepEqual(JSON.parse(String(init.body)),body);
   return response(201,good);
 },async()=>assert.equal((await postManualSaasReceipt(body)).status,'INTERNAL_MANUAL_SAAS_RECEIPT'));
});
test('forged provider API verification, renewal, commission, payout or extra receipt fields are denied',async()=>{
 for(const invalid of [
  {...good,status:'PAID_API_VERIFIED'},
  {...good,collectionPosted:false},
  {...good,externalProviderApiVerified:true},
  {...good,subscriptionExtended:true},
  {...good,commissionPosted:true},
  {...good,payoutAuthorized:true},
  {...good,receivedMinor:'0'},
  {...good,certificateId:clearing},
  {...good,merchantPOSPayment:'hidden'}
 ])await mocked(async()=>response(201,invalid),
   async()=>assert.rejects(postManualSaasReceipt(body),/যাচাই হয়নি/));
});
test('receipt history is bounded and excludes private original-statement evidence and ledger claims',async()=>{
 const row={id:receipt,certificate_id:cert,clearing_candidate_id:clearing,shop_id:shop,
  payment_channel:'BKASH_MERCHANT',external_reference:'CP68BANK0001',
  received_minor:'12345',verified_settled_at:'2026-11-09T12:30:00Z',
  subscription_from:'2026-11-01',subscription_to:'2026-12-01',
  created_at:'2026-11-09T13:00:00Z'};
 const page={items:[row],hasNext:false,nextCursor:null,collectionPosted:true,
   externalProviderApiVerified:false,subscriptionExtended:false,commissionPosted:false,
   payoutAuthorized:false};
 await mocked(async()=>response(200,page),
   async()=>assert.equal((await loadManualSaasReceipts()).items.length,1));
 for(const invalid of [
  {...page,commissionPosted:true},
  {...page,items:[{...row,rawStatement:'private'}]},
  {...page,hasNext:true,nextCursor:null}
 ])await mocked(async()=>response(200,invalid),
   async()=>assert.rejects(loadManualSaasReceipts(),/যাচাই হয়নি/));
});
