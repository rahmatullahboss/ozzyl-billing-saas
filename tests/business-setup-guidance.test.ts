import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessFocuses,businessSetupSteps,validBusinessFocus} from '../web/retail/business-setup-guidance.js';
import {businessFocusUpdateSchema} from '../shared/business-focus-contract.js';

test('business setup guidance is bounded and never mutates capability settings',()=>{
  assert.deepEqual(businessFocuses,['GENERAL','GROCERY','WHOLESALE','PHARMACY','ELECTRONICS','ONLINE','RESTAURANT','FASHION']);
  const supported=new Set(['products','stock','purchases','medicines','warranty','onlineStore','invoiceDesign','restaurant']);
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
  assert.ok(businessSetupSteps('RESTAURANT').some(x=>x.target==='restaurant'));
  assert.ok(businessSetupSteps('FASHION').some(x=>x.target==='products'));
  assert.equal(businessFocusUpdateSchema.safeParse({focus:'RESTAURANT',expectedVersion:0}).success,true);
  assert.equal(businessFocusUpdateSchema.safeParse({focus:'FASHION',expectedVersion:0}).success,true);
  assert.ok(businessSetupSteps('ELECTRONICS').some(x=>x.target==='warranty'));
  assert.equal(businessFocusUpdateSchema.safeParse({focus:'PHARMACY',expectedVersion:0}).success,true);
  for(const bad of [null,{focus:'ILLEGAL',expectedVersion:0},{focus:'ONLINE',expectedVersion:-1},{focus:'ONLINE',expectedVersion:'0'},{focus:'ONLINE',expectedVersion:0,enabled:true}])
    assert.equal(businessFocusUpdateSchema.safeParse(bad).success,false);
});
