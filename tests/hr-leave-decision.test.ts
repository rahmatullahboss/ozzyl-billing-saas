import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LEAVE_DECISIONS,planLeaveDecision} from '../shared/hr-leave-decision.ts';
test('pending may receive any explicit final decision',()=>{
  for(const status of LEAVE_DECISIONS)assert.equal(planLeaveDecision('PENDING',status),'APPLY');
});
test('same terminal decision is an idempotent replay',()=>{
  for(const status of LEAVE_DECISIONS)assert.equal(planLeaveDecision(status,status),'REPLAY');
});
test('different final decision never rewrites the original',()=>{
  for(const current of LEAVE_DECISIONS)for(const next of LEAVE_DECISIONS){
    if(current!==next)assert.equal(planLeaveDecision(current,next),'CONFLICT');
  }
});
test('invalid status and attempts to reopen fail closed',()=>{
  for(const status of ['PENDING','UNKNOWN',null,undefined,{},'approved'])
    assert.equal(planLeaveDecision('PENDING',status),'CONFLICT');
  assert.equal(planLeaveDecision('UNKNOWN','APPROVED'),'CONFLICT');
});
