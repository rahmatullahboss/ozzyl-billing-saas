import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalPosDraft,markPendingAfterOperatorReview,beginSupervisedSubmission,
  markUnknownCommit,replayOriginalIntent,confirmServerInvoice,
  markServerRejection,isPostedSale,offlineDraftLabel,EphemeralPosDrafts
} from '../shared/g15-offline-draft.js';
import {checkBranchReadGrantTx} from '../src/branch/branch-grant-repository.js';

const shopId='c81d18d0-3b83-4cb4-bc84-50c58418c479';
const branchId='60a2c528-c49d-432a-968b-69c2326c83d4';
const actorId='736fe73d-185c-4b0e-b50e-6616d974c9f1';
const invoiceId='bc34f95d-99dd-4aeb-bf94-5dfdd65e506c';
const base=()=>createLocalPosDraft({shopId,branchId,actorId,
  payload:{customer:{name:'Test Only'},lines:[{quantity:'1',unitPriceMinor:500}]}});
const valid={sessionFresh:true,membershipActive:true,branchGranted:true,
  policyFresh:true,priceFresh:true,stockFresh:true,confirmedByOperator:true};
const submitting=async()=>beginSupervisedSubmission(markPendingAfterOperatorReview(await base(),valid));

test('G15 never calls a draft a posted invoice',async()=>{
  const d=await base();
  assert.equal(d.state,'LOCAL_DRAFT');
  assert.equal(isPostedSale(d),false);
  assert.match(offlineDraftLabel(d),/সম্পন্ন হয়নি/);
  assert.equal(d.serverReceipt,undefined);
});
test('G15 only supervised explicit review can move toward submit',async()=>{
  const d=await base();
  assert.throws(()=>beginSupervisedSubmission(d),/NOT_REVIEWED/);
  for(const key of Object.keys(valid) as (keyof typeof valid)[]){
    const held=markPendingAfterOperatorReview(d,{...valid,[key]:false});
    assert.equal(held.state,'NEEDS_REVIEW',key);
    assert.equal(isPostedSale(held),false);
  }
  assert.equal(markPendingAfterOperatorReview(d,valid).state,'PENDING_LOCAL');
});
test('G15 expired draft fails closed even with approval',async()=>{
  const d=await createLocalPosDraft({shopId,actorId,payload:{lines:[]},
    now:new Date('2026-01-01T00:00:00Z')});
  const res=markPendingAfterOperatorReview(d,{...valid,now:new Date('2026-01-09T00:00:00Z')});
  assert.equal(res.state,'NEEDS_REVIEW');
  assert.equal(res.rejectionReason,'EXPIRED_LOCAL_DRAFT');
});
test('G15 unknown response keeps exactly the same request and idempotency key',async()=>{
  const d=await submitting();
  const unknown=markUnknownCommit(d);
  const retry=await replayOriginalIntent(unknown);
  assert.equal(retry.idempotencyKey,d.idempotencyKey);
  assert.equal(retry.payloadSha256,d.payloadSha256);
  assert.equal(retry.branchId,branchId);
  assert.equal(isPostedSale(unknown),false);
  assert.match(offlineDraftLabel(unknown),/অনিশ্চিত/);
});
test('G15 payload cannot be mutated and silently replayed',async()=>{
  const unknown=markUnknownCommit(await submitting());
  (unknown.payload as {lines:{quantity:string}[]}).lines[0].quantity='999';
  await assert.rejects(replayOriginalIntent(unknown),/TAMPERED/);
});
test('G15 success only after explicit committed authoritative receipt',async()=>{
  const d=await submitting();
  assert.throws(()=>confirmServerInvoice(d,{invoiceId,invoiceNo:'123',committed:false}),/NO_COMMIT_ACK/);
  assert.throws(()=>confirmServerInvoice(d,{invoiceId,invoiceNo:'LOCAL-123',committed:true}),/INVALID_SERVER_INVOICE/);
  const ok=confirmServerInvoice(d,{invoiceId,invoiceNo:'123',committed:true});
  assert.equal(isPostedSale(ok),true);
  assert.match(offlineDraftLabel(ok),/#123/);
  assert.throws(()=>markUnknownCommit(ok),/INVALID_TRANSITION/);
});
test('G15 rejection is terminal and cannot masquerade as success',async()=>{
  const rejected=markServerRejection(await submitting(),'OUT_OF_STOCK');
  assert.equal(rejected.state,'REJECTED');
  assert.equal(isPostedSale(rejected),false);
  assert.throws(()=>confirmServerInvoice(rejected,{invoiceId,invoiceNo:'12',committed:true}));
});
test('G15 bounded in-memory store hides other user/shop and clears on logout',async()=>{
  const store=new EphemeralPosDrafts(1);
  store.put(await base());
  assert.equal(store.list(shopId,actorId).length,1);
  assert.equal(store.list(shopId,invoiceId).length,0);
  assert.equal(store.list(invoiceId,actorId).length,0);
  await assert.rejects(async()=>store.put(await base()),/QUEUE_FULL/);
  store.clearOnLogout();
  assert.equal(store.size,0);
});
test('G15 rejects credentials, oversized payload, and malformed IDs',async()=>{
  await assert.rejects(createLocalPosDraft({shopId,actorId,payload:{session:'stolen'}}),/CREDENTIAL_FORBIDDEN/);
  await assert.rejects(createLocalPosDraft({shopId,actorId,payload:{content:'x'.repeat(33000)}}),/TOO_LARGE/);
  await assert.rejects(createLocalPosDraft({shopId:'not-a-uuid',actorId,payload:{lines:[]}}),/INVALID_ID/);
});
type Q={text:string;params:unknown[]};
function txFor(role:'OWNER'|'CASHIER'|null,branch:boolean,grant:boolean,scopeShop=shopId){
  const seen:Q[]=[];
  const tx={query:async(text:string,params:unknown[])=>{
    seen.push({text,params});
    if(text.includes("current_setting('app.shop_id'"))return {rows:[{scope:scopeShop}],rowCount:1};
    if(text.includes('FROM memberships m'))return {rows:role?[{role}]:[],rowCount:role?1:0};
    if(text.includes('FROM branches'))return {rows:branch?[{id:branchId}]:[],rowCount:branch?1:0};
    if(text.includes('FROM branch_memberships'))return {rows:grant?[{branch_id:branchId}]:[],rowCount:grant?1:0};
    throw new Error('Unexpected query');
  }};
  return {tx,seen};
}
test('G16 owner can read active branch; no additional cashier grant lookup',async()=>{
  const {tx,seen}=txFor('OWNER',true,false);
  const grant=await checkBranchReadGrantTx(tx as never,{shopId,branchId,userId:actorId});
  assert.equal(grant.role,'OWNER');
  assert.equal(seen.length,3);
  assert.deepEqual(seen[1].params,[shopId,actorId]);
});
test('G16 cashier must have current same-tenant branch grant',async()=>{
  const denial=txFor('CASHIER',true,false);
  await assert.rejects(checkBranchReadGrantTx(denial.tx as never,{shopId,branchId,userId:actorId}),/BRANCH_GRANT_REQUIRED/);
  const allowed=txFor('CASHIER',true,true);
  assert.equal((await checkBranchReadGrantTx(allowed.tx as never,{shopId,branchId,userId:actorId})).canRead,true);
  assert.deepEqual(allowed.seen[3].params,[shopId,branchId,actorId]);
});
test('G16 revoked shop, missing branch and forged IDs always deny',async()=>{
  await assert.rejects(checkBranchReadGrantTx(txFor(null,true,true).tx as never,{shopId,branchId,userId:actorId}),/SHOP_ACCESS_DENIED/);
  await assert.rejects(checkBranchReadGrantTx(txFor('OWNER',false,true).tx as never,{shopId,branchId,userId:actorId}),/BRANCH_UNAVAILABLE/);
  await assert.rejects(checkBranchReadGrantTx(txFor('OWNER',true,true).tx as never,{shopId,branchId:'not-uuid',userId:actorId}),/INVALID_ID/);
  await assert.rejects(checkBranchReadGrantTx(txFor('OWNER',true,true,invoiceId).tx as never,{shopId,branchId,userId:actorId}),/TENANT_CONTEXT_MISMATCH/);
});
