import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveBillRecoveryEvidence} from '../src/bill-recovery-policy.js';
const digest='b'.repeat(64);

test('A13: persisted idempotency receipt + matching invoice prove original COMMIT',()=>{
  assert.deepEqual(resolveBillRecoveryEvidence(
    {request_hash:digest,response_json:{id:'invoice-1',status:'POSTED'}},
    {id:'invoice-1',status:'POSTED'}),
    {state:'COMMITTED',billId:'invoice-1',currentBillStatus:'POSTED',
      retryPolicy:'NO_NEW_POST'});
});
test('A13: original bill may subsequently be void/refunded, but original COMMIT stands',()=>{
  const result=resolveBillRecoveryEvidence(
    {request_hash:digest,response_json:{id:'invoice-1',status:'POSTED'}},
    {id:'invoice-1',status:'VOID'});
  assert.equal(result.state,'COMMITTED');
  if(result.state==='COMMITTED')assert.equal(result.currentBillStatus,'VOID');
});
test('A13: absent, pending or mismatched evidence must never be called a failed checkout',()=>{
  for(const [row,invoice] of [
    [null,null],
    [{request_hash:digest,response_json:null},null],
    [{request_hash:digest,response_json:{id:'invoice-1',status:'POSTED'}},null],
    [{request_hash:digest,response_json:{id:'invoice-1',status:'POSTED'}},{id:'invoice-2',status:'POSTED'}],
    [{request_hash:'not-sha',response_json:{id:'invoice-1',status:'POSTED'}},{id:'invoice-1',status:'POSTED'}],
    [{request_hash:digest,response_json:{id:'invoice-1',status:'DRAFT'}},{id:'invoice-1',status:'POSTED'}]
  ] as const){
    assert.deepEqual(resolveBillRecoveryEvidence(row,invoice),
      {state:'UNRESOLVED',retryPolicy:'ORIGINAL_KEY_AND_IDENTICAL_BODY_ONLY'});
  }
});
