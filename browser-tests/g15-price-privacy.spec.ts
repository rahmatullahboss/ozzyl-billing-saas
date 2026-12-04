import {test,expect} from '@playwright/test';

const shop='11111111-1111-4111-8111-111111111111';
const actor='22222222-2222-4222-8222-222222222222';
const productId='33333333-3333-4333-8333-333333333333';
const key='scope/'+shop+'/'+actor+'/catalog';

test('real Chromium IndexedDB stores only nonfinancial catalog hints, not a merchant price',async({page})=>{
  let financialRequests=0;
  await page.route('**/api/**',route=>{
    if(route.request().method()!=='GET')financialRequests++;
    return route.fulfill({status:503,json:{message:'No backend needed for storage QA'}});
  });
  await page.goto('/browser-tests/g15-price-privacy-harness.html');
  const first=await page.evaluate(async({shop,actor,productId,key})=>{
    const {G15LocalRepository,G15IndexedDbStore}=await import(
      /* @vite-ignore */ '/web/commerce/g15-offline-store.ts'
    );
    const repository=new G15LocalRepository(),storage=new G15IndexedDbStore();
    await repository.cacheCatalog({shopId:shop,actorId:actor},[{
      shopId:shop,id:productId,name:'QA Local Tea',active:true,unitCode:'PCS',
      unitPriceMinor:765432,trackStock:true,availableBaseUnits:20
    }]);
    const stored=await storage.get(key);
    const read=await repository.catalog({shopId:shop,actorId:actor});
    return {stored,read};
  },{shop,actor,productId,key});
  expect(JSON.stringify(first.stored)).not.toContain('765432');
  expect(JSON.stringify(first.read)).not.toContain('765432');
  expect(first.read.catalog?.products[0].name).toBe('QA Local Tea');
  await page.reload();
  const restarted=await page.evaluate(async({shop,actor,key})=>{
    const {G15LocalRepository,G15IndexedDbStore}=await import(
      /* @vite-ignore */ '/web/commerce/g15-offline-store.ts'
    );
    const repository=new G15LocalRepository(),storage=new G15IndexedDbStore();
    return {read:await repository.catalog({shopId:shop,actorId:actor}),
      stored:await storage.get(key)};
  },{shop,actor,key});
  expect(restarted.read.catalog?.products).toHaveLength(1);
  expect(JSON.stringify(restarted)).not.toContain('765432');
  expect(financialRequests).toBe(0);
});

test('real Chromium IndexedDB scrubs legacy price in-place with revision CAS and keeps account scoping',async({page})=>{
  await page.goto('/browser-tests/g15-price-privacy-harness.html');
  const result=await page.evaluate(async({shop,actor,productId,key})=>{
    const {G15LocalRepository,G15IndexedDbStore}=await import(
      /* @vite-ignore */ '/web/commerce/g15-offline-store.ts'
    );
    const storage=new G15IndexedDbStore(),repo=new G15LocalRepository();
    const legacy={version:1,shopId:shop,fetchedAt:new Date().toISOString(),
      products:[{shopId:shop,id:productId,name:'Legacy QA',active:true,
        unitCode:'PCS',unitPriceMinor:987654,trackStock:true,availableBaseUnits:10}],
      revision:1};
    if(!await storage.compareAndSet(key,null,legacy))throw Error('legacy setup failed');
    const before=JSON.stringify(await storage.get(key));
    const current=await repo.catalog({shopId:shop,actorId:actor});
    const after=await storage.get(key);
    const wrongActor=await repo.catalog({shopId:shop,
      actorId:'44444444-4444-4444-8444-444444444444'});
    return {beforeHadPrice:before.includes('987654'),current,after,wrongActor};
  },{shop,actor,productId,key});
  expect(result.beforeHadPrice).toBe(true);
  expect(result.current.catalog?.products[0].name).toBe('Legacy QA');
  expect(JSON.stringify(result.after)).not.toContain('987654');
  expect(result.after).toHaveProperty('revision',2);
  expect(result.wrongActor.catalog).toBeNull();
});
