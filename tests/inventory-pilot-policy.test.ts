import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventoryPilotShopEnabled} from '../shared/inventory-pilot-policy.js';

const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const env={
  NODE_ENV:'production',
  ENABLE_G07_CYCLE_COUNT:'true',
  ENABLE_G08_PRODUCT_VARIANTS:'true',
  OZZYL_G07_PILOT_SHOPS:a,
  OZZYL_G08_PILOT_SHOPS:b
};
test('G07/G08 operator allowlists authorize ONLY their own shop and respective feature',()=>{
  assert.equal(inventoryPilotShopEnabled('G07',a,env),true);
  assert.equal(inventoryPilotShopEnabled('G07',b,env),false);
  assert.equal(inventoryPilotShopEnabled('G08',b,env),true);
  assert.equal(inventoryPilotShopEnabled('G08',a,env),false);
  assert.equal(inventoryPilotShopEnabled('G07',a.toUpperCase(),env),true);
});
test('global flags alone cannot activate an arbitrary shop',()=>{
  assert.equal(inventoryPilotShopEnabled('G07',a,{...env,OZZYL_G07_PILOT_SHOPS:undefined}),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...env,ENABLE_G07_CYCLE_COUNT:'false'}),false);
  assert.equal(inventoryPilotShopEnabled('G08',b,{...env,ENABLE_G08_PRODUCT_VARIANTS:undefined}),false);
});
test('invalid, duplicate, padded, ambiguous and wildcard production allowlists fail CLOSED',()=>{
  for(const list of ['*',a+',',','+a,a+' ',a+','+a,a+',not-a-uuid',
    a+'|'+b,'',a.repeat(130)]){
    assert.equal(inventoryPilotShopEnabled('G07',a,{
      ...env,OZZYL_G07_PILOT_SHOPS:list
    }),false,'must reject '+list.slice(0,45));
  }
  assert.equal(inventoryPilotShopEnabled('G07','not-a-uuid',env),false);
});
test('well-formed multiple shop IDs are explicit and finite',()=>{
  const list={...env,OZZYL_G07_PILOT_SHOPS:a+','+b};
  assert.equal(inventoryPilotShopEnabled('G07',b,list),true);
  assert.equal(inventoryPilotShopEnabled('G07',a,list),true);
  assert.equal(inventoryPilotShopEnabled('G07',a,{
    ...env,OZZYL_G07_PILOT_SHOPS:Array.from({length:101},(_,i)=>
      String(i).padStart(8,'0')+'-1111-4111-8111-111111111111').join(',')
  }),false);
});
test('test-only wildcard must pin a non-production exact localhost disposable QA database',()=>{
  const qa={...env,NODE_ENV:'test',OZZYL_INTEGRATION_QA:'1',
    AGENT05_DISPOSABLE_PG18:'YES',OZZYL_G07_PILOT_SHOPS:'*',
    DATABASE_URL:'postgres://ozzyl_app:dummy@127.0.0.1:55498/ozzyl_r08_qa_1234567890abcdef',
    DATABASE_OWNER_URL:'postgres://ozzyl_owner:dummy@127.0.0.1:55498/ozzyl_r08_qa_1234567890abcdef'};
  assert.equal(inventoryPilotShopEnabled('G07',a,qa),true);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...qa,NODE_ENV:'production'}),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...qa,AGENT05_DISPOSABLE_PG18:'no'}),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...qa,DATABASE_URL:undefined}),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...qa,
    DATABASE_OWNER_URL:'postgres://ozzyl_owner:dummy@127.0.0.1:55498/ozzyl_billing'}),false);
});
test('build-time / runtime flags use exactly the same canonical deployment switches',async()=>{
  const {readFile} = await import('node:fs/promises');
  for(const [path,prefix] of [
    ['compose.yml','BILLING'],['compose.pilot.yml','PILOT']
  ]){
    const source=await readFile(new URL('../'+path,import.meta.url),'utf8');
    assert.ok(source.includes('OZZYL_INVENTORY_ROLLOUT: ${'+prefix+'_INVENTORY_ROLLOUT:-ALL_SHOPS}'));
    assert.ok(source.includes('COMMERCE_CAPABILITY_DATABASE_URL: ${'+prefix+'_COMMERCE_CAPABILITY_DATABASE_URL:-}'));
    for(const [module,flag] of [['G07','CYCLE_COUNT'],['G08','PRODUCT_VARIANTS']]){
      const binding='${'+prefix+'_'+module+'_'+flag+'_ENABLED:-true}';
      assert.equal(source.includes('VITE_ENABLE_'+module+'_'+flag+': '+binding),true);
      assert.equal(source.includes('ENABLE_'+module+'_'+flag+': '+binding),true);
    }
  }
  const docker=await readFile(new URL('../Dockerfile.pilot',import.meta.url),'utf8');
  assert.match(docker,/ARG VITE_ENABLE_G07_CYCLE_COUNT=true/);
  assert.match(docker,/ARG VITE_ENABLE_G08_PRODUCT_VARIANTS=true/);
  assert.match(docker,/org\.ozzyl\.inventory\.g07-build=\$\{VITE_ENABLE_G07_CYCLE_COUNT\}/);
  assert.match(docker,/org\.ozzyl\.inventory\.g08-build=\$\{VITE_ENABLE_G08_PRODUCT_VARIANTS\}/);
});

test('system-wide release includes existing and future shops without an allowlist, with independent kill switches',()=>{
  const all={NODE_ENV:'production',OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',
    ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true'};
  for(const shop of [a,b,'33333333-3333-4333-8333-333333333333']){
    for(const module of ['G07','G08'] as const)assert.equal(inventoryPilotShopEnabled(module,shop,all),true);
  }
  assert.equal(inventoryPilotShopEnabled('G07','invalid',all),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...all,ENABLE_G07_CYCLE_COUNT:'false'}),false);
  assert.equal(inventoryPilotShopEnabled('G08',b,{...all,ENABLE_G08_PRODUCT_VARIANTS:'false'}),false);
  assert.equal(inventoryPilotShopEnabled('G07',a,{...all,OZZYL_INVENTORY_ROLLOUT:'all_shops'}),false);
});
