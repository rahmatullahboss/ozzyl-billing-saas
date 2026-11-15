/**
 * G15 isolated local-browser probe. No app routes, money, external services or CI.
 * Runs the real IndexedDB adapter in Chromium and checks offline/restart custody.
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const bundle=await build({
  entryPoints:['web/commerce/g15-offline-store.ts'],bundle:true,platform:'browser',
  format:'iife',globalName:'OzzylG15',write:false,logLevel:'silent'
});
const code=bundle.outputFiles[0].text;
const server=createServer((req,res)=>{
  if(req.url!=='/') {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
  res.end('<!doctype html><html><head><title>G15 isolation QA</title></head><body>G15 Test</body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:'+port+'/');
  await page.addScriptTag({content:code});
  const initial=await page.evaluate(async()=>{
    const G=window.OzzylG15;
    const identity={shopId:'11111111-1111-4111-8111-111111111111',
      actorId:'33333333-3333-4333-8333-333333333333'};
    const store=new G.G15IndexedDbStore();
    const repo=new G.G15LocalRepository(store);
    const product={shopId:identity.shopId,id:'55555555-5555-4555-8555-555555555555',
      name:'Rice',unitCode:'PCS',unitPriceMinor:12500,active:true,
      trackStock:true,availableBaseUnits:10};
    await repo.cacheCatalog(identity,[product]);
    const draft=await repo.create(identity,[{
      rowId:'66666666-6666-4666-8666-666666666666',
      productId:product.id,quantity:'2',unitCode:'PCS'
    }]);
    const other=await repo.list({...identity,actorId:'44444444-4444-4444-8444-444444444444'});
    return {id:draft.operationId,scopeLeak:other.length,
      productCount:(await repo.catalog(identity)).catalog.products.length};
  });
  assert.equal(initial.scopeLeak,0);
  assert.equal(initial.productCount,1);
  await context.setOffline(true);
  const offline=await page.evaluate(async()=>{
    const G=window.OzzylG15;
    const repo=new G.G15LocalRepository(new G.G15IndexedDbStore());
    const identity={shopId:'11111111-1111-4111-8111-111111111111',
      actorId:'33333333-3333-4333-8333-333333333333'};
    return {drafts:await repo.list(identity),
      catalog:await repo.catalog(identity)};
  });
  assert.equal(offline.drafts.length,1);
  assert.equal(offline.drafts[0].state,'UNSYNCED');
  assert.equal(offline.drafts[0].operationId,initial.id);
  await context.setOffline(false);
  await page.reload();
  await page.addScriptTag({content:code});
  const restarted=await page.evaluate(async()=>{
    const G=window.OzzylG15;
    const repo=new G.G15LocalRepository(new G.G15IndexedDbStore());
    const identity={shopId:'11111111-1111-4111-8111-111111111111',
      actorId:'33333333-3333-4333-8333-333333333333'};
    const draft=(await repo.list(identity))[0];
    let staleRejected=false;
    await repo.change(identity,draft,{state:'REVIEW_REQUIRED'});
    try{await repo.change(identity,draft,{state:'UNSYNCED'});}
    catch{staleRejected=true;}
    const keys=await new G.G15IndexedDbStore().keys('scope/');
    const bodies=await Promise.all(keys.map(k=>new G.G15IndexedDbStore().get(k)));
    return {id:draft.operationId,staleRejected,allStored:JSON.stringify(bodies)};
  });
  assert.equal(restarted.id,initial.id);
  assert.equal(restarted.staleRejected,true);
  assert.equal(restarted.allStored.includes('01911111111'),false);
  assert.equal(restarted.allStored.includes('session'),false);
  console.log('G15 Chromium IndexedDB offline/reload/account-isolation/CAS/PII: 6/6 PASS');
  await context.close();
}finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
