import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  loadFinanceCapability,loadFinanceQueue,loadFinanceAttestations,submitFinanceAttestation,
  type FinanceAttestationBody
} from '../web/platform-dealers/manual-finance-admin-api.js';
import {manualFinanceInput} from '../src/dealer/manual-finance-schema.js';

const claim='11111111-1111-4111-8111-111111111111';
const finance='22222222-2222-4222-8222-222222222222';
const sha='f'.repeat(64);
const body:FinanceAttestationBody={
  settlementReference:'CP64FINANCE001',grossReceivedMinor:'12345',
  statementSha256:sha,statementCheckedAt:'2026-11-09T08:00:00Z',
  reason:'Independent synthetic merchant statement verified',
  requestKey:'cp64_finance_request_123456'
};
const response=(status:number,data:unknown)=>new Response(JSON.stringify(data),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(handler:(path:string,init:RequestInit)=>Promise<Response>,
  run:()=>Promise<T>):Promise<T>{
 const before=globalThis.fetch;
 globalThis.fetch=async (url,init)=>handler(String(url),init??{});
 try{return await run();}finally{globalThis.fetch=before;}
}
test('Finance statement body accepts strict reference, minor units and SHA but not gateway tokens',()=>{
  assert.equal(manualFinanceInput.parse({...body,settlementReference:'cp64finance001'}).settlementReference,
    'CP64FINANCE001');
  for(const invalid of [
    {...body,grossReceivedMinor:'0'},
    {...body,grossReceivedMinor:'123.45'},
    {...body,statementSha256:'wrong'},
    {...body,paymentGatewayToken:'unapproved'},
    {...body,requestKey:'short'}
  ])assert.equal(manualFinanceInput.safeParse(invalid).success,false);
});
test('Finance capability never accepts fake verified collections or arbitrary flags',async()=>{
  await mocked(async(url,init)=>{
    assert.equal(url,'/api/platform/manual-finance-capability');
    assert.equal(init.credentials,'same-origin');
    assert.equal((init.headers as Record<string,string>)['x-ozzyl-client'],'1');
    return response(200,{eligible:true,attestationOnly:true,collectionVerified:false,commissionPosted:false});
  },async()=>assert.equal((await loadFinanceCapability()).eligible,true));
  for(const invalid of [
    {eligible:true,attestationOnly:true,collectionVerified:true,commissionPosted:false},
    {eligible:true,attestationOnly:true,collectionVerified:false,commissionPosted:true},
    {eligible:true,attestationOnly:true,collectionVerified:false,commissionPosted:false,payoutEnabled:true}
  ])await mocked(async()=>response(200,invalid),
    async()=>assert.rejects(loadFinanceCapability(),/যাচাই হয়নি/));
});
test('Finance-only queue and history are bounded and never expose merchant billing data',async()=>{
  const queueItem={
    id:claim,shop_id:claim,payment_channel:'BKASH_MERCHANT',
    external_reference:'CP64FINANCE001',amount_minor:'12345',
    reviewed_statement_sha256:sha,evidence_reviewed_at:'2026-11-09T07:40:00Z'
  };
  const attestItem={
    id:finance,claim_id:claim,shop_id:claim,settlement_reference:'CP64FINANCE001',
    gross_received_minor:'12345',statement_checked_at:'2026-11-09T08:00:00Z',
    created_at:'2026-11-09T08:01:00Z'
  };
  await mocked(async(url)=>response(200,{
    items:[queueItem],hasNext:false,nextCursor:null,
    collectionVerified:false,commissionPosted:false
  }),async()=>assert.equal((await loadFinanceQueue()).items.length,1));
  await mocked(async(url)=>response(200,{
    items:[attestItem],hasNext:false,nextCursor:null,
    collectionVerified:false,commissionPosted:false
  }),async()=>assert.equal((await loadFinanceAttestations()).items.length,1));
  for(const invalid of [
    {items:[{...queueItem,merchantBillAmount:'hidden'}],hasNext:false,nextCursor:null,
      collectionVerified:false,commissionPosted:false},
    {items:[],hasNext:false,nextCursor:null,collectionVerified:false,commissionPosted:true},
    {items:[],hasNext:true,nextCursor:null,collectionVerified:false,commissionPosted:false}
  ])await mocked(async()=>response(200,invalid),
    async()=>assert.rejects(loadFinanceQueue(),/যাচাই হয়নি/));
});
test('Finance attestation POST uses exact 5-field UNVERIFIED receipt and no file bytes',async()=>{
  await mocked(async(url,init)=>{
    assert.equal(url,'/api/platform/manual-subscription-claims/'+claim+'/finance-attest');
    assert.equal(init.method,'POST');
    assert.equal(init.credentials,'same-origin');
    const posted=JSON.parse(String(init.body));
    assert.deepEqual(posted,body);
    assert.equal(JSON.stringify(posted).includes('PDF'),false);
    return response(201,{claimId:claim,attestationId:finance,
      status:'MANUAL_STATEMENT_ATTESTED',collectionVerified:false,commissionPosted:false});
  },async()=>assert.equal((await submitFinanceAttestation(claim,body)).status,
    'MANUAL_STATEMENT_ATTESTED'));
});
test('Finance attestation refuses forged success, wrong claim and extra money fields',async()=>{
  for(const invalid of [
    {claimId:claim,attestationId:finance,status:'VERIFIED',collectionVerified:false,commissionPosted:false},
    {claimId:claim,attestationId:finance,status:'MANUAL_STATEMENT_ATTESTED',collectionVerified:true,commissionPosted:false},
    {claimId:claim,attestationId:finance,status:'MANUAL_STATEMENT_ATTESTED',collectionVerified:false,commissionPosted:true},
    {claimId:finance,attestationId:finance,status:'MANUAL_STATEMENT_ATTESTED',collectionVerified:false,commissionPosted:false},
    {claimId:claim,attestationId:finance,status:'MANUAL_STATEMENT_ATTESTED',
      collectionVerified:false,commissionPosted:false,commissionMinor:'6172'}
  ])await mocked(async()=>response(201,invalid),
    async()=>assert.rejects(submitFinanceAttestation(claim,body),/যাচাই হয়নি/));
});
