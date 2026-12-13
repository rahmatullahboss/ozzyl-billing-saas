import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarDaysInYear,validateLeaveQuotas,leaveBalance} from '../shared/hr-leave-entitlement.js';
const used={CASUAL:2,SICK:3,UNPAID:1,OTHER:0};
const quota={CASUAL:10,SICK:1,UNPAID:null,OTHER:0};
test('unconfigured and explicit zero quotas stay distinct, negative remaining is retained',()=>{
 assert.deepEqual(leaveBalance(2026,quota,used),[
 {type:'CASUAL',entitlement:10,used:2,remaining:8},{type:'SICK',entitlement:1,used:3,remaining:-2},
 {type:'UNPAID',entitlement:null,used:1,remaining:null},{type:'OTHER',entitlement:0,used:0,remaining:0}]);
 assert.ok(leaveBalance(2026,null,used).every(r=>r.remaining===null));
});
test('calendar year leap days and bounded quotas',()=>{
 assert.equal(calendarDaysInYear(2000),366);assert.equal(calendarDaysInYear(1900),365);
 assert.equal(calendarDaysInYear(2028),366);assert.equal(calendarDaysInYear(2026),365);
 assert.throws(()=>validateLeaveQuotas(2026,{...quota,CASUAL:366}));
 validateLeaveQuotas(2028,{...quota,CASUAL:366});
});
test('malformed year, negative/fractional quota and invalid used counts reject',()=>{
 for(const y of [1899,10000,2026.5,NaN])assert.throws(()=>calendarDaysInYear(y));
 for(const n of [-1,1.5,367,NaN])assert.throws(()=>validateLeaveQuotas(2026,{...quota,CASUAL:n}));
 assert.throws(()=>leaveBalance(2026,quota,{...used,SICK:366}));
});
