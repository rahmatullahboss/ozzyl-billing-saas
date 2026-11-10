import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manualSaasRefundInput} from '../src/dealer/manual-saas-refund-schema.js';
import {
 loadRefundCertificates,loadPostedRefunds,loadSaasNetReconciliation,
 postManualSaasRefund
} from '../web/platform-dealers/manual-saas-refund-admin-api.js';

const receipt='11111111-1111-4111-8111-111111111111';
const certificate='22222222-2222-4222-8222-222222222222';
const event='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const payload={certificateId:certificate,receiptId:receipt,
 reason:'Independent provider statement compensation confirmed',
 requestKey:'cp69_original_refund_key_1234'};
const result={
 refundId:event,certificateId:certificate,receiptId:receipt,shopId:shop,
 refundKind:'REFUND',refundMinor:'8000',originalReceivedMinor:'12345',
 totalRefundedMinor:'8000',netCollectedMinor:'4345',
 status:'INTERNAL_MANUAL_SAAS_REFUND',collectionAdjusted:true,
 externalProviderApiVerified:false,subscriptionChanged:false,
 commissionPosted:false,payoutAuthorized:false
};
const reply=(code:number,value:unknown)=>new Response(JSON.stringify(value),
 {status:code,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(url:string,init:RequestInit)=>Promise<Response>,
 run:()=>Promise<T>):Promise<T>{
 const before=globalThis.fetch;
 globalThis.fetch=async(url,init)=>handler(String(url),init??{});
 try{return await run();}finally{globalThis.fetch=before;}
}
test('strict refund request contains no amount, Shop, provider reference, payout or dates',()=>{
 assert.equal(manualSaasRefundInput.parse(payload).certificateId,certificate);
 for(const forbidden of [
  {refundMinor:'99999'},{shopId:shop},{refundReference:'FAKE'},
  {verifiedRefundedAt:'2026-11-09T11:00:00Z'},
  {payoutAuthorized:true},{commissionPosted:true},
  {originalReceivedMinor:'9999999'}
 ])assert.equal(manualSaasRefundInput.safeParse({...payload,...forbidden}).success,false);
});
test('private owner refund certificate listing exposes minimal source and no false gateway verification',async()=>{
 const source={id:certificate,receipt_id:receipt,shop_id:shop,
  payment_channel:'BKASH_MERCHANT',refund_reference:'CP69REFUND0001',
  refund_kind:'REFUND',refund_minor:'8000',original_received_minor:'12345',
  receiving_account_label:'Synthetic bKash ***2026',
  verified_refunded_at:'2026-11-09T13:00:00Z',certified_at:'2026-11-09T13:01:00Z'};
 const page={items:[source],hasNext:false,nextCursor:null,
  ownerCertifiedSourceOnly:true,externalProviderApiVerified:false};
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-refund-certificates?limit=20');
   assert.equal(init.credentials,'same-origin');return reply(200,page);
 },async()=>assert.equal((await loadRefundCertificates()).items.length,1));
 for(const invalid of [
   {...page,externalProviderApiVerified:true},
   {...page,items:[{...source,evidence_custody_reference:'secret'}]},
   {...page,items:[{...source,receiving_account_id:shop}]},
   {...page,items:[{...source,refund_minor:'0'}]},
   {...page,hasNext:true,nextCursor:null}
 ])await mocked(async()=>reply(200,invalid),
   async()=>assert.rejects(loadRefundCertificates(),/যাচাই হয়নি/));
});
test('refund POST accepts only certificate, receipt, audit reason, original retry key',async()=>{
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-manual-refunds');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   assert.equal(init.cache,'no-store');
   assert.deepEqual(JSON.parse(String(init.body)),payload);
   return reply(201,result);
 },async()=>{
   const r=await postManualSaasRefund(payload);
   assert.equal(r.netCollectedMinor,'4345');
   assert.equal(r.commissionPosted,false);
 });
});
test('client refuses forged payout, provider API verification, negative or unbalanced net',async()=>{
 for(const fake of [
   {...result,status:'BANK_REFUND_SENT'},
   {...result,collectionAdjusted:false},
   {...result,externalProviderApiVerified:true},
   {...result,subscriptionChanged:true},
   {...result,commissionPosted:true},
   {...result,payoutAuthorized:true},
   {...result,netCollectedMinor:'4344'},
   {...result,totalRefundedMinor:'99999'},
   {...result,refundMinor:'9000'},
   {...result,receiptId:shop},
   {...result,bankBalance:'secret'}
 ])await mocked(async()=>reply(201,fake),
   async()=>assert.rejects(postManualSaasRefund(payload),/যাচাই হয়নি/));
});
test('refund history is immutable only and never exposes merchant POS or payout metadata',async()=>{
 const row={id:event,certificate_id:certificate,receipt_id:receipt,shop_id:shop,
  payment_channel:'BKASH_MERCHANT',refund_reference:'CP69REFUND0001',
  refund_kind:'REFUND',refund_minor:'8000',
  verified_refunded_at:'2026-11-09T13:00:00Z',created_at:'2026-11-09T13:01:00Z'};
 const page={items:[row],hasNext:false,nextCursor:null,
  collectionAdjusted:true,externalProviderApiVerified:false,
  subscriptionChanged:false,commissionPosted:false,payoutAuthorized:false};
 await mocked(async()=>reply(200,page),
  async()=>assert.equal((await loadPostedRefunds()).items.length,1));
 for(const fake of [
  {...page,payoutAuthorized:true},
  {...page,items:[{...row,merchantPOSBillId:'private'}]},
  {...page,items:[{...row,refund_minor:'-1'}]}
 ])await mocked(async()=>reply(200,fake),
   async()=>assert.rejects(loadPostedRefunds(),/যাচাই হয়নি/));
});
test('net reconciliation verifies exact integer gross - refunded = net and no payable fields',async()=>{
 const row={receipt_id:receipt,shop_id:shop,payment_channel:'BKASH_MERCHANT',
  external_reference:'CP68CERT00001',received_minor:'12345',refunded_minor:'8000',
  net_minor:'4345',refund_events:1,verified_settled_at:'2026-11-09T12:00:00Z',
  created_at:'2026-11-09T12:10:00Z'};
 const page={items:[row],hasNext:false,nextCursor:null,
  externalProviderApiVerified:false,subscriptionChanged:false,
  commissionPosted:false,payoutAuthorized:false};
 await mocked(async(url)=>{
  assert.equal(url,'/api/platform/saas-net-reconciliation?limit=20');
  return reply(200,page);
 },async()=>assert.equal((await loadSaasNetReconciliation()).items[0].net_minor,'4345'));
 for(const fake of [
  {...page,items:[{...row,net_minor:'4344'}]},
  {...page,items:[{...row,refunded_minor:'12346',net_minor:'0'}]},
  {...page,items:[{...row,refund_events:-1}]},
  {...page,commissionPosted:true},
  {...page,items:[{...row,customerPII:'private'}]}
 ])await mocked(async()=>reply(200,fake),
   async()=>assert.rejects(loadSaasNetReconciliation(),/যাচাই হয়নি/));
});
