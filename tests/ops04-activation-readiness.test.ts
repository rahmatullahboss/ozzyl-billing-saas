import test from 'node:test';
import assert from 'node:assert/strict';
import {pharmacyReadiness} from '../src/pharmacy/activation-readiness.js';
const zero={deploymentFlag:false,globalApproved:false,g16Active:false,referenceRows:0,
 reviewedOtcProducts:0,independentlyApprovedOperators:0,provenancedSellableLots:0};
test('never licenses a sale, even when all local evidence appears complete',()=>{
 const v=pharmacyReadiness({deploymentFlag:true,globalApproved:true,g16Active:true,
  referenceRows:50,reviewedOtcProducts:2,independentlyApprovedOperators:1,provenancedSellableLots:3});
 assert.equal(v.saleAllowed,false);assert.equal(v.activationAuthorized,false);
 assert.equal(v.noWrites,true);
 assert.deepEqual(v.checks.filter(x=>x.state!=='PASS'),
  [{id:'APPROVED_HMS_SOURCE',state:'EXTERNAL_REVIEW_REQUIRED'}]);
});
test('empty production remains blocked with external-source review always pending',()=>{
 const v=pharmacyReadiness(zero);
 assert.equal(v.checks.length,8);
 assert.equal(v.checks.filter(x=>x.state==='BLOCKED').length,7);
 assert.equal(v.checks.filter(x=>x.state==='EXTERNAL_REVIEW_REQUIRED').length,1);
 assert.deepEqual(v.counts,{referenceRows:0,reviewedOtcProducts:0,
  independentlyApprovedOperators:0,provenancedSellableLots:0});
});
test('invalid, negative, noninteger or fabricated counts fail closed',()=>{
 for(const value of [-1,NaN,Infinity,1.5,100000001]){
  assert.throws(()=>pharmacyReadiness({...zero,referenceRows:value}),/INVALID_EVIDENCE/);
 }
});
