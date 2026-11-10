import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cashRefundExecutorProvisionAuthorization as decide} from '../scripts/executor-release-gate.mjs';
const action='APPLY_AFTER_ALL_PRODUCTION_GATES_GO';
test('No release approval cannot authorize executor',()=>assert.equal(decide({}).allowed,false));
test('Full production gates allow executor only with exact action',()=>{
 assert.equal(decide({OZZYL_A00_RELEASE_GATES_COMPLETE:'true',OZZYL_CASH_REFUND_PROVISION:action}).allowed,true);
 assert.equal(decide({OZZYL_A00_RELEASE_GATES_COMPLETE:'true'}).allowed,false);
});
test('Owner hardware delegation requires full independent software-gates approval',()=>{
 const x={OZZYL_A00_SOFTWARE_RELEASE_GATES_COMPLETE:'true',
  OZZYL_OWNER_HARDWARE_UAT_RESPONSIBILITY:'OWNER_POSTDEPLOY',
  OZZYL_CASH_REFUND_PROVISION:action};
 const y=decide(x);
 assert.equal(y.allowed,true);
 assert.equal(y.pathway,'OWNER_HARDWARE_DEFERRED_SOFTWARE_GATES');
 assert.equal(y.hardwareCertified,false);
 assert.equal(y.productionGo,false);
 assert.equal(decide({...x,OZZYL_A00_SOFTWARE_RELEASE_GATES_COMPLETE:'false'}).allowed,false);
 assert.equal(decide({...x,OZZYL_OWNER_HARDWARE_UAT_RESPONSIBILITY:'MISSING'}).allowed,false);
 assert.equal(decide({...x,OZZYL_CASH_REFUND_PROVISION:'APPLY_QA'}).allowed,false);
});
test('Owner responsibility alone never authorizes a grant',()=>{
 const y=decide({OZZYL_OWNER_HARDWARE_UAT_RESPONSIBILITY:'OWNER_POSTDEPLOY',
  OZZYL_CASH_REFUND_PROVISION:action});
 assert.equal(y.allowed,false);
});
test('Hardware untested remains untested even if all approval variables are present',()=>{
 const y=decide({OZZYL_A00_RELEASE_GATES_COMPLETE:'true',
  OZZYL_A00_SOFTWARE_RELEASE_GATES_COMPLETE:'true',
  OZZYL_OWNER_HARDWARE_UAT_RESPONSIBILITY:'OWNER_POSTDEPLOY',
  OZZYL_CASH_REFUND_PROVISION:action});
 assert.equal(y.hardwareCertified,false);assert.equal(y.productionGo,false);
});
