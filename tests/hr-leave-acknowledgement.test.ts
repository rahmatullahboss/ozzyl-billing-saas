import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasExpectedLeaveCreation,hasExpectedLeaveDecision} from '../shared/hr-leave-acknowledgement.ts';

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

const submitted={shopId:'shop-1',employeeId:'employee-1',
  fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'CASUAL',reason:null};
const created={...submitted,id:'88888888-8888-4888-8888-888888888888',status:'PENDING'};
test('creation acknowledgement matches the exact submitted fields',()=>{
  assert.equal(hasExpectedLeaveCreation(created,submitted),true);
  assert.equal(hasExpectedLeaveCreation({...created,reason:'Family'},
    {...submitted,reason:'Family'}),true);
});
test('creation rejects incorrect tenant, employee, period, type, reason and status',()=>{
  for(const patch of [{shopId:'shop-2'},{employeeId:'employee-2'},
    {fromDate:'2026-12-11'},{toDate:'2026-12-14'},{leaveType:'SICK'},
    {reason:'wrong'},{status:'APPROVED'}]){
    assert.equal(hasExpectedLeaveCreation({...created,...patch},submitted),false);
  }
});
test('creation rejects missing or invalid server identifier and malformed payload',()=>{
  for(const row of [null,[],{},'PENDING',{...created,id:''},
    {...created,id:'invalid'},{...created,id:123},{...created,reason:undefined}]){
    assert.equal(hasExpectedLeaveCreation(row,submitted),false);
  }
});
