import {test} from 'node:test';
import assert from 'node:assert/strict';
import {g11CheckDispatchPolicy} from '../shared/g11-dispatch-policy.js';
const base={enabled:true,sendStartMinute:540,sendEndMinute:1200,maxAttemptsPerMinute:5,dailyBudgetMinor:'1000'};
const check=(over:Record<string,unknown>={})=>g11CheckDispatchPolicy({
 policy:base,now:new Date('2026-11-16T05:00:00Z'),
 attemptsLastMinute:1,reservedTodayMinor:'300',nextReservationMinor:'100',...over
});
test('campaigns are paused by default policy even with a pending send',()=>{
 assert.deepEqual(check({policy:{...base,enabled:false}}),{allowed:false,reason:'PAUSED'});
});
test('Asia/Dhaka legal send hours are start inclusive, end exclusive',()=>{
 assert.equal(check({now:new Date('2026-11-16T02:59:59Z')}).reason,'QUIET_HOURS');
 assert.equal(check({now:new Date('2026-11-16T03:00:00Z')}).reason,'OK');
 assert.equal(check({now:new Date('2026-11-16T14:00:00Z')}).reason,'QUIET_HOURS');
});
test('per-shop request rate and daily cost ceilings are enforced',()=>{
 assert.equal(check({attemptsLastMinute:5}).reason,'RATE_LIMIT');
 assert.equal(check({reservedTodayMinor:'901'}).reason,'DAILY_BUDGET');
 assert.equal(check({reservedTodayMinor:'900',nextReservationMinor:'100'}).reason,'OK');
});
test('negative/decimal costs, forbidden minute ranges, invalid clocks fail closed',()=>{
 assert.throws(()=>check({nextReservationMinor:'-1'}),/G11_DISPATCH_POLICY_INVALID/);
 assert.throws(()=>check({reservedTodayMinor:'0.01'}),/G11_DISPATCH_POLICY_INVALID/);
 assert.throws(()=>check({policy:{...base,sendStartMinute:1200,sendEndMinute:540}}),/G11_DISPATCH_POLICY_INVALID/);
 assert.throws(()=>check({now:new Date(NaN)}),/G11_DISPATCH_POLICY_INVALID/);
});
test('precise budget math handles amounts beyond float-safe values only by rejecting them',()=>{
 assert.throws(()=>check({policy:{...base,dailyBudgetMinor:'9007199254740992'}}),/G11_DISPATCH_POLICY_INVALID/);
 assert.equal(check({policy:{...base,dailyBudgetMinor:'9007199254740991'},reservedTodayMinor:'9007199254740990',nextReservationMinor:'1'}).reason,'OK');
});
