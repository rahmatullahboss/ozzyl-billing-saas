import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasExpectedLeaveDecision} from '../shared/hr-leave-acknowledgement.ts';

const expected={shopId:'shop-1',id:'leave-1',status:'APPROVED'} as const;
test('accepts only the matching decision acknowledgement',()=>{
  assert.equal(hasExpectedLeaveDecision({...expected,employeeId:'employee-1'},expected),true);
});
test('rejects stale, foreign-tenant and wrong-status acknowledgements',()=>{
  for(const row of [{...expected,shopId:'shop-2'},{...expected,id:'leave-2'},
    {...expected,status:'PENDING'},{...expected,status:'REJECTED'}]){
    assert.equal(hasExpectedLeaveDecision(row,expected),false);
  }
});
test('rejects malformed or incomplete acknowledgement payloads',()=>{
  for(const row of [null,undefined,true,'APPROVED',[],[expected],{},
    {shopId:expected.shopId,id:expected.id},{...expected,status:null}]){
    assert.equal(hasExpectedLeaveDecision(row,expected),false);
  }
});
