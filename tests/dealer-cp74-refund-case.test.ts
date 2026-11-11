import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saasRefundReviewCaseInput} from '../src/dealer/saas-refund-review-case-schema.js';
import {
 listSaasRefundReviewCaseSources,openSaasRefundReviewCase
} from '../src/dealer/saas-refund-review-case-repository.js';
import {
 loadRefundCaseSources,openRefundReviewCase
} from '../web/platform-dealers/saas-refund-review-case-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const refund='11111111-1111-4111-8111-111111111111';
const receipt='22222222-2222-4222-8222-222222222222';
const activation='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const caseId='55555555-5555-4555-8555-555555555555';
const actor='66666666-6666-4666-8666-666666666666';
const input={refundId:refund,reason:'Independent refund case review required',
 requestKey:'cp74_refund_case_exact_key_123'};
const flags={
 providerApiVerified:false,refundDecisionApproved:false,
 merchantAccessChanged:false,dealerCommissionPosted:false,payoutAuthorized:false
};
const source={
 refund_id:refund,receipt_id:receipt,activation_id:activation,shop_id:shop,
 refund_minor:'8000',case_id:null,case_status:null,
 created_at:'2026-11-09T13:00:00Z'
};
const page={items:[source],hasNext:false,nextCursor:null,
 sourceStatus:'OWNER_REVIEWED_REFUND_STATEMENT_ONLY',...flags};
const result={caseId,refundId:refund,receiptId:receipt,activationId:activation,
 shopId:shop,refundMinor:'8000',status:'AWAITING_POLICY',decisionAvailable:false,...flags};
const response=(code:number,body:unknown)=>new Response(JSON.stringify(body),
 {status:code,headers:{'content-type':'application/json'}});
async function mockedFetch<T>(fn:(url:string,init:RequestInit)=>Response,task:()=>Promise<T>){
 const old=globalThis.fetch;
 globalThis.fetch=async(url,init)=>fn(String(url),init??{});
 try{return await task();}finally{globalThis.fetch=old;}
}
function tx(rows:Record<string,unknown>[],cb?:(sql:string,params:unknown[])=>void){
 return {query:async(sql:string,params:unknown[])=>{
   cb?.(sql,params);return {rows,rowCount:rows.length};
 }} as unknown as ControlTx;
}
test('CP74 intake refuses Shop, money, decision, access, commission or payout in client input',()=>{
 assert.equal(saasRefundReviewCaseInput.safeParse(input).success,true);
 for(const addition of [
   {refundMinor:'8000'},{shopId:shop},{status:'SUSPENDED'},
   {decision:'APPROVE'},{merchantAccessChanged:true},
   {commissionPosted:true},{payoutAuthorized:true},{providerApiVerified:true},
   {activationId:activation},{receiptId:receipt},{newUntil:'2027-01-01'},
   {settlementReference:'FAKE'}
 ])assert.equal(saasRefundReviewCaseInput.safeParse({...input,...addition}).success,false);
});
test('CP74 source list is bounded read-only and no payout/decision',async()=>{
 const p=await listSaasRefundReviewCaseSources(tx([{
   ...source,created_at:new Date(source.created_at)
 }],(sql,params)=>{
   assert.match(sql,/saas_manual_receipt_refunds/);
   assert.match(sql,/saas_subscription_entitlement_activations/);
   assert.match(sql,/saas_refund_review_cases/);
   assert.doesNotMatch(sql,/\bINSERT\b|\bUPDATE\b|\bDELETE\b/);
   assert.deepEqual(params,[null,21]);
 }),undefined,20);
 assert.equal(p.refundDecisionApproved,false);
 assert.equal(p.merchantAccessChanged,false);
 assert.equal(p.payoutAuthorized,false);
 assert.equal(p.items.length,1);
});
test('CP74 opening derives source money, activation and Shop in database, never from client',async()=>{
 const p=await openSaasRefundReviewCase(tx([{
   id:caseId,refund_id:refund,receipt_id:receipt,activation_id:activation,
   shop_id:shop,refund_minor:'8000',case_status:'AWAITING_POLICY'
 }],(sql,params)=>{
   assert.match(sql,/INSERT INTO saas_refund_review_cases/);
   assert.match(sql,/JOIN saas_subscription_entitlement_activations/);
   assert.match(sql,/RETURNING id,refund_id,activation_id,receipt_id,shop_id/);
   assert.doesNotMatch(sql,/UPDATE shops|dealer_earnings|payouts/);
   assert.deepEqual(params,[refund,actor,input.reason]);
 }),actor,input);
 assert.deepEqual(p,result);
});
test('CP74 clients accept exact sourced page and same-key write response only',async()=>{
 await mockedFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-refund-review-case-sources?limit=20');
   assert.equal(init.method,'GET');assert.equal(init.credentials,'same-origin');
   assert.equal(init.cache,'no-store');return response(200,page);
 },async()=>assert.deepEqual(await loadRefundCaseSources(),page));
 await mockedFetch((url,init)=>{
   assert.equal(url,'/api/platform/saas-refund-review-cases');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   assert.deepEqual(JSON.parse(String(init.body)),input);
   return response(201,result);
 },async()=>assert.deepEqual(await openRefundReviewCase(input),result));
 await assert.rejects(loadRefundCaseSources('bad'),/validation failed/);
});
test('CP74 invalid or forged source response never becomes a settlement or decided case',async()=>{
 const variants=[
   {...page,providerApiVerified:true},
   {...page,refundDecisionApproved:true},
   {...page,merchantAccessChanged:true},
   {...page,payoutAuthorized:true},
   {...page,items:[{...source,refund_minor:'-1'}]},
   {...page,items:[{...source,case_id:caseId,case_status:null}]},
   {...page,items:[{...source,settlementVerified:true}]},
   {...page,items:[{...source,case_status:'APPROVED'}]},
   {...page,hasNext:true,nextCursor:null}
 ];
 for(const v of variants)await mockedFetch(()=>response(200,v),
   async()=>assert.rejects(loadRefundCaseSources(),/validation failed/));
 for(const v of [
   {...result,refundId:receipt},{...result,status:'SUSPENDED'},
   {...result,providerApiVerified:true},{...result,payoutAuthorized:true},
   {...result,approvedBy:actor}
 ])await mockedFetch(()=>response(201,v),
   async()=>assert.rejects(openRefundReviewCase(input),/validation failed/));
});
test('CP74 default OFF and uncertain POST provide no false positive',async()=>{
 await mockedFetch(()=>response(503,{code:'DEALER_NOT_AVAILABLE'}),
   async()=>assert.rejects(loadRefundCaseSources(),/disabled/));
 await mockedFetch(()=>response(409,{code:'CASE_DUPLICATE'}),
   async()=>assert.rejects(openRefundReviewCase(input),/Case exists/));
});
