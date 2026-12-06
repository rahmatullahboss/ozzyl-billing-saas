import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectedPilot,pilotEnvironment,expectedCompose,pilotOverlay,qaEligible,buildArgs}
 from '../scripts/ops01-g07g08-bounded-rollout-policy.mjs';
const a='00000000-0000-4000-8000-000000000007',b='00000000-0000-4000-8000-000000000008';
const image='ozzyl-billing:ops01-g07g08-pilot-123456789abc';
const selected={OZZYL_OPS01_PILOT_SHOP_UUID:a,OZZYL_OPS01_PILOT_SHOP_SLUG:'qa-shop',
 OZZYL_OPS01_PILOT_OWNER_APPROVED:'YES'};
test('missing selection is read-only waiting, incomplete or unapproved selection rejects',()=>{
 assert.equal(selectedPilot({}),null);
 assert.throws(()=>selectedPilot({...selected,OZZYL_OPS01_PILOT_SHOP_SLUG:''}));
 assert.throws(()=>selectedPilot({...selected,OZZYL_OPS01_PILOT_OWNER_APPROVED:''}));
 assert.deepEqual(selectedPilot(selected),{shopId:a,slug:'qa-shop'});
});
test('reject wildcard, multi-shop, whitespace, uppercase, and unsafe slug',()=>{
 for(const id of ['*',a+','+b,' '+a,a.replace('7','A')]){
  assert.throws(()=>selectedPilot({...selected,OZZYL_OPS01_PILOT_SHOP_UUID:id}));
  assert.throws(()=>pilotEnvironment(id));
 }
 assert.throws(()=>selectedPilot({...selected,OZZYL_OPS01_PILOT_SHOP_SLUG:"x';DROP"}));
});
test('paired build/runtime switches and exact matching finite lists',()=>{
 assert.deepEqual(buildArgs,['--build-arg','VITE_ENABLE_G07_CYCLE_COUNT=true','--build-arg','VITE_ENABLE_G08_PRODUCT_VARIANTS=true']);
 assert.deepEqual(pilotEnvironment(a),{ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
  OZZYL_G07_PILOT_SHOPS:a,OZZYL_G08_PILOT_SHOPS:a});
});
test('Compose expected changes are app image and four inventory keys only',()=>{
 const before={name:'ozzyl-billing',services:{app:{image:'old',environment:{COMMERCE_CAPABILITY_DATABASE_URL:'fake-test-only',AUTH:'preserved'},ports:['127.0.0.1']},postgres:{image:'postgres:18'}},networks:{default:{}}};
 const next=expectedCompose(before,image,a);
 assert.deepEqual(next.services.postgres,before.services.postgres);
 assert.deepEqual(next.networks,before.networks);
 assert.equal(next.services.app.environment.AUTH,'preserved');
 assert.equal(next.services.app.environment.COMMERCE_CAPABILITY_DATABASE_URL,'fake-test-only');
 assert.equal(before.services.app.image,'old');
 assert.equal(next.services.app.image,image);
 assert.equal(next.services.app.environment.OZZYL_G08_PILOT_SHOPS,a);
 assert.throws(()=>expectedCompose({...before,name:'wrong'},image,a));
 assert.throws(()=>expectedCompose(before,'foreign-image',a));
});
test('override contains only exact image and literal four env keys, no credentials or wildcard',()=>{
 const s=pilotOverlay(image,a);
 assert.equal(s.includes('COMMERCE_CAPABILITY_DATABASE_URL'),false);
 assert.equal(s.includes('*'),false);
 assert.equal(s.split(a).length-1,2);
 assert.equal(s.includes('postgres:'),false);
 assert.throws(()=>pilotOverlay(image,'*'));
});
test('QA eligibility is conservative and separate from ordinary pilot eligibility',()=>{
 const empty={activeOwner:true,activeCashier:true,activeSubscription:true,invoiceCount:0,
  productCount:0,stockMovementCount:0,preferenceCount:0};
 assert.equal(qaEligible(empty),true);
 for(const key of ['invoiceCount','productCount','stockMovementCount','preferenceCount'])
  assert.equal(qaEligible({...empty,[key]:1}),false);
 for(const key of ['activeOwner','activeCashier','activeSubscription'])
  assert.equal(qaEligible({...empty,[key]:false}),false);
 assert.equal(qaEligible({activeOwner:true}),false);
});
