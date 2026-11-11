import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  submitManualAllocationCandidate,loadManualAllocationCandidates
} from '../web/platform-dealers/manual-allocation-admin-api.js';
import {manualAllocationInput} from '../src/dealer/manual-allocation-schema.js';

const source='11111111-1111-4111-8111-111111111111';
const allocation='22222222-2222-4222-8222-222222222222';
const shop='33333333-3333-4333-8333-333333333333';
const command={financeAttestationId:source,reason:'Synthetic source-only Finance allocation',
  requestKey:'cp65_allocation_123456'};
const reply={allocationId:allocation,financeAttestationId:source,shopId:shop,
  amountMinor:'12345',status:'ALLOCATION_CANDIDATE',
  collectionVerified:false,commissionPosted:false,subscriptionExtended:false};
const response=(status:number,data:unknown)=>new Response(JSON.stringify(data),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(path:string,options:RequestInit)=>Promise<Response>,
    run:()=>Promise<T>):Promise<T>{
  const before=globalThis.fetch;
  globalThis.fetch=async (path,options)=>handler(String(path),options??{});
  try{return await run();}finally{globalThis.fetch=before;}
}
test('Allocation input cannot specify shop, amount, merchant ref, period or paid status',()=>{
  assert.equal(manualAllocationInput.parse(command).financeAttestationId,source);
  for(const added of [
    {shopId:shop},{amountMinor:'99999'},{subscriptionFrom:'2026-11-01'},
    {paymentReference:'FAKE'},{collectionVerified:true},{commissionBps:5000}
  ])assert.equal(manualAllocationInput.safeParse({...command,...added}).success,false);
});
test('Allocation POST sends ONLY Finance attestation ID, audit reason and retry key',async()=>{
  await mocked(async(url,options)=>{
    assert.equal(url,'/api/platform/manual-subscription-allocation-candidates');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.cache,'no-store');
    const value=JSON.parse(String(options.body));
    assert.deepEqual(value,command);
    return response(201,reply);
  },async()=>assert.equal((await submitManualAllocationCandidate(command)).status,'ALLOCATION_CANDIDATE'));
});
test('Allocation POST rejects forged paid/commission/renewal and wrong source receipts',async()=>{
  for(const fake of [
    {...reply,status:'VERIFIED'},
    {...reply,collectionVerified:true},
    {...reply,commissionPosted:true},
    {...reply,subscriptionExtended:true},
    {...reply,amountMinor:'0'},
    {...reply,financeAttestationId:shop},
    {...reply,shopId:'fake'},
    {...reply,invoiceMinor:'12345'}
  ])await mocked(async()=>response(201,fake),
    async()=>assert.rejects(submitManualAllocationCandidate(command),/যাচাই হয়নি/));
});
test('Allocation history is bounded, source-scoped and no fake paid totals',async()=>{
  const row={id:allocation,finance_attestation_id:source,shop_id:shop,
    payment_channel:'BKASH_MERCHANT',external_reference:'CP65REF2026001',
    amount_minor:'12345',subscription_from:'2026-11-01',
    subscription_to:'2026-12-01',created_at:'2026-11-09T10:00:00Z'};
  await mocked(async(url)=>{
    assert.equal(url,'/api/platform/manual-subscription-allocation-candidates?limit=20');
    return response(200,{items:[row],hasNext:false,nextCursor:null,
      collectionVerified:false,commissionPosted:false,subscriptionExtended:false});
  },async()=>assert.equal((await loadManualAllocationCandidates()).items.length,1));
  for(const fake of [
    {items:[{...row,merchantSale:'private'}],hasNext:false,nextCursor:null,
      collectionVerified:false,commissionPosted:false,subscriptionExtended:false},
    {items:[row],hasNext:false,nextCursor:null,
      collectionVerified:false,commissionPosted:true,subscriptionExtended:false},
    {items:[],hasNext:true,nextCursor:null,
      collectionVerified:false,commissionPosted:false,subscriptionExtended:false}
  ])await mocked(async()=>response(200,fake),
    async()=>assert.rejects(loadManualAllocationCandidates(),/যাচাই হয়নি/));
});
