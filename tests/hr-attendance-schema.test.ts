import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hrAttendanceCreateSchema} from '../src/hr/attendance-schema.ts';

test('hr attendance schema accepts valid input', ()=>{
  const v = hrAttendanceCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',attendanceDate:'2026-12-11',status:'PRESENT',note:'On time'});
  assert.equal(v.status,'PRESENT');
});
test('hr attendance schema rejects invalid status/date', ()=>{
  assert.throws(()=>hrAttendanceCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',attendanceDate:'2026-2-1',status:'PRESENT'}));
  assert.throws(()=>hrAttendanceCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',employeeId:'22222222-2222-4222-8222-222222222222',attendanceDate:'2026-12-11',status:'MAYBE'}));
});
