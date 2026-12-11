import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hrLeaveCreateSchema} from '../src/hr/leave-schema.ts';

test('hr leave schema accepts valid input', ()=>{
  const v=hrLeaveCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'CASUAL',reason:'Family'});
  assert.equal(v.leaveType,'CASUAL');
});
test('hr leave schema rejects bad date range/type', ()=>{
  assert.throws(()=>hrLeaveCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',fromDate:'2026-12-13',toDate:'2026-12-12',leaveType:'CASUAL'}));
  assert.throws(()=>hrLeaveCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',fromDate:'2026-12-12',toDate:'2026-12-12',leaveType:'VACATION'}));
});
