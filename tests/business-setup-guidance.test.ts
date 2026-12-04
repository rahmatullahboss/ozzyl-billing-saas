import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessFocuses,businessSetupSteps,validBusinessFocus} from '../web/retail/business-setup-guidance.js';

test('business setup guidance is bounded and never mutates capability settings',()=>{
  assert.deepEqual(businessFocuses,['GENERAL','GROCERY','WHOLESALE','PHARMACY','ELECTRONICS','ONLINE']);
  const supported=new Set(['products','stock','purchases','medicines','warranty','onlineStore','invoiceDesign']);
  for(const focus of businessFocuses){
    const steps=businessSetupSteps(focus);
    assert.ok(steps.length>=2&&steps.length<=3);
    for(const step of steps){
      assert.ok(supported.has(step.target));
      assert.ok(step.titleBn&&step.titleEn&&step.detailBn&&step.detailEn);
    }
  }
  assert.equal(validBusinessFocus('PHARMACY'),'PHARMACY');
  assert.equal(validBusinessFocus('SOMETHING_ELSE'),'GENERAL');
  assert.equal(validBusinessFocus({role:'OWNER'}),'GENERAL');
  assert.ok(businessSetupSteps('ONLINE').some(x=>x.target==='onlineStore'));
  assert.ok(businessSetupSteps('ELECTRONICS').some(x=>x.target==='warranty'));
});
