import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 saasSettlementProofRequestInput
} from '../src/dealer/saas-settlement-proof-request-schema.js';
import {
 listSaasSettlementProofRequestSources,requestSaasSettlementExternalProof
} from '../src/dealer/saas-settlement-proof-request-repository.js';
import {
 loadSettlementProofSources,requestSettlementProof
} from '../web/platform-dealers/saas-settlement-proof-request-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const receipt='11111111-1111-4111-8111-111111111111';
const shop='22222222-2222-4222-8222-222222222222';
const requestId='33333333-3333-4333-8333-333333333333';
const actor='44444444-4444-4444-8444-444444444444';
const input={receiptId:receipt,reason:'Independent bank source evidence required',
 requestKey:'cp75_bank_request_20261110_abc'};
const flags={providerApiVerified:false,independentProofAccepted:false,
 dealerCommissionPosted:false,payoutAuthorized:false};
const item={receipt_id:receipt,shop_id:shop,received_minor:'12345',
 request_id:null,request_status:null,created_at:'2026-11-09T13:00:00Z'};
const page={items:[item],hasNext:false,nextCursor:null,
 sourceStatus:'OWNER_REVIEWED_INTERNAL_SOURCE_ONLY',...flags};
const posted={requestId,receiptId:receipt,shopId:shop,
 receivedMinor:'12345',status:'AWAITING_EXTERNAL_PROOF',...flags};
const reply=(status:number,value:unknown)=>new Response(JSON.stringify(value),
 {status,headers:{'content-type':'application/json'}});
async function mocked<T>(
 handler:(url:string,init:RequestInit)=>Promise<Response>|Response,
 task:()=>Promise<T>
):Promise<T>{
 const old=globalThis.fetch;
 globalThis.fetch=async(url,init)=>handler(String(url),init??{});
 try{return await task();}finally{globalThis.fetch=old;}
}
const fakeTx=(rows:Record<string,unknown>[],check?:(sql:string,p:unknown[])=>void)=>
 ({query:async(sql:string,p:unknown[])=>{check?.(sql,p);
   return {rows,rowCount:rows.length};}} as unknown as ControlTx);

test('CP75 input accepts only original receipt/reason/requestKey, not money or verified state',()=>{
 assert.equal(saasSettlementProofRequestInput.safeParse(input).success,true);
 for(const patch of [
  {shopId:shop},{certificateId:requestId},{receivedMinor:'12345'},
  {providerApiVerified:true},{settlementVerified:true},
  {commissionPosted:true},{earningPosted:true},{payoutAuthorized:true},
  {settlementStatementHash:'a'.repeat(64)},{refundDecisionApproved:true}
 ])assert.equal(saasSettlementProofRequestInput.safeParse({...input,...patch}).success,false);
});
test('CP75 source query is read-only, bounded and does not mention merchant POS income',async()=>{
 const output=await listSaasSettlementProofRequestSources(
   fakeTx([item],(sql,params)=>{
     assert.match(sql,/saas_manual_collection_receipts/);
     assert.match(sql,/saas_settlement_proof_requests/);
     assert.doesNotMatch(sql,/INSERT |UPDATE |DELETE |invoice_payments|refund_records/i);
     assert.deepEqual(params,[null,21]);
   }),undefined,20);
 assert.equal(output.providerApiVerified,false);
 assert.equal(output.independentProofAccepted,false);
 assert.equal(output.payoutAuthorized,false);
 assert.equal(output.items.length,1);
});
test('CP75 server derives amount, certificate and Shop from original receipt only',async()=>{
 const output=await requestSaasSettlementExternalProof(
   fakeTx([{id:requestId,receipt_id:receipt,shop_id:shop,
     received_minor:'12345',request_status:'AWAITING_EXTERNAL_PROOF'}],
   (sql,params)=>{
     assert.match(sql,/INSERT INTO saas_settlement_proof_requests/);
     assert.match(sql,/SELECT r\.id,r\.certificate_id,r\.shop_id,r\.received_minor/);
     assert.doesNotMatch(sql,/UPDATE shops|commission_earnings|payouts/);
     assert.deepEqual(params,[receipt,actor,input.reason]);
   }),actor,input);
 assert.deepEqual(output,posted);
});
test('CP75 client uses only GET for sources and only original source id for request',async()=>{
 await mocked((url,init)=>{
   assert.equal(url,'/api/platform/saas-settlement-proof-request-sources?limit=20');
   assert.equal(init.method,'GET');assert.equal(init.cache,'no-store');
   assert.equal(init.credentials,'same-origin');return reply(200,page);
 },async()=>assert.deepEqual(await loadSettlementProofSources(),page));
 await mocked((url,init)=>{
   assert.equal(url,'/api/platform/saas-settlement-proof-requests');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   assert.deepEqual(JSON.parse(String(init.body)),input);
   return reply(201,posted);
 },async()=>assert.deepEqual(await requestSettlementProof(input),posted));
});
test('CP75 forged verified/money/payout flags and malformed proof source fail closed',async()=>{
 const badPages=[
   {...page,providerApiVerified:true},
   {...page,independentProofAccepted:true},
   {...page,dealerCommissionPosted:true},
   {...page,payoutAuthorized:true},
   {...page,items:[{...item,received_minor:'0'}]},
   {...page,items:[{...item,request_id:requestId,request_status:null}]},
   {...page,items:[{...item,request_status:'BANK_VERIFIED'}]},
   {...page,items:[{...item,bankApiKey:'secret'}]},
   {...page,hasNext:true,nextCursor:null}
 ];
 for(const bad of badPages)await mocked(()=>reply(200,bad),
   async()=>assert.rejects(loadSettlementProofSources()));
 const badResponses=[
   {...posted,providerApiVerified:true},
   {...posted,independentProofAccepted:true},
   {...posted,payoutAuthorized:true},
   {...posted,status:'VERIFIED'},
   {...posted,receiptId:shop},
   {...posted,operatorApproval:true}
 ];
 for(const bad of badResponses)await mocked(()=>reply(201,bad),
   async()=>assert.rejects(requestSettlementProof(input)));
});
test('CP75 disabled server and invalid cursors never manufacture bank verification',async()=>{
 await assert.rejects(loadSettlementProofSources('abc'),/Invalid source cursor/);
 await mocked(()=>reply(503,{code:'DISABLED'}),
   async()=>assert.rejects(loadSettlementProofSources(),/disabled/));
 await mocked(()=>reply(409,{code:'EXISTS'}),
   async()=>assert.rejects(requestSettlementProof(input),/already exists/));
});
