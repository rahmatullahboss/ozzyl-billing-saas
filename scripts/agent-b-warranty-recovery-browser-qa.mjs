/** Actual shared WarrantyManagement component, mocked API on localhost only. No native-device claim. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',claim='22222222-2222-4222-8222-222222222222',loc='33333333-3333-4333-8333-333333333333',event='44444444-4444-4444-8444-444444444444';
const keyName='ozzyl:warranty-receipt:'+shop;
const src=`import React from 'react';import {createRoot} from 'react-dom/client';import {WarrantyManagement} from './web/WarrantyManagement.tsx';import {LanguageProvider} from './web/i18n.tsx';createRoot(document.getElementById('root')!).render(<LanguageProvider><WarrantyManagement shopId="${shop}"/></LanguageProvider>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),url='http://127.0.0.1:51807';
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 let committed=false,posts=0,reads=0,key='';
 await page.route(url+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),path=u.pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
  if(path.endsWith('/serial-capability'))return route.fulfill({json:{enabled:false}});
  if(path.endsWith('/policies'))return route.fulfill({json:{policies:[]}});
  if(path.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[{id:loc,name:'Service shelf',kind:'WAREHOUSE',active:true}]}});
  if(path.endsWith('/claims'))return route.fulfill({json:{claims:[{id:claim,coverageId:null,invoiceNumber:'123',productName:'Test unit',customerName:'Synthetic customer',customerPhone:null,serialNumber:'EXACT-TEST-SERIAL',complaint:'Synthetic complaint',status:committed?'IN_REPAIR':'OPEN',createdAt:'2026-11-21T00:00:00Z',updatedAt:'2026-11-21T00:00:00Z',physicalRepairRequired:true,physicalReceiptLocationId:committed?loc:null}]}});
  if(path.endsWith('/status')){
   posts++;key=req.headers()['idempotency-key'];assert.match(key,/^[A-Za-z0-9_-]{16,100}$/);
   assert.deepEqual(req.postDataJSON(),{status:'IN_REPAIR',note:'Actual physical repair intake evidence',physicalEvidence:{serialNumber:'EXACT-TEST-SERIAL',locationId:loc,confirmed:true}});
   committed=true;return route.abort('failed');
  }
  if(path.endsWith('/receipt')){
   reads++;assert.equal(req.headers()['idempotency-key'],key);assert.equal(req.method(),'GET');
   return route.fulfill({json:{committed:true,id:claim,eventId:event,status:'IN_REPAIR',currentStatus:'IN_REPAIR',stockChanged:false,moneyChanged:false}});
  }
  return route.fulfill({status:404,body:'unknown route'});
 });
 async function mount(){
  await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('button',{name:'Service claims',exact:true}).click();
  await page.getByText('Test unit · #123',{exact:true}).waitFor();
 }
 await mount();
 await page.getByRole('button',{name:'Update status',exact:true}).click();
 await page.getByLabel('Service note / reason for decision').fill('Actual physical repair intake evidence');
 await page.getByLabel('Serial / IMEI (optional)').fill('EXACT-TEST-SERIAL');
 await page.getByLabel('Service location').selectOption(loc);
 await page.getByLabel('I physically verified the exact serial and item').check();
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.getByRole('button',{name:'Check committed receipt',exact:true}).waitFor();
 await page.waitForFunction(k=>!!localStorage.getItem(k),keyName);
 assert.equal(posts,1);
 const stored=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),keyName);
 assert.deepEqual(stored,{claim,key});
 await mount();assert.equal(posts,1);
 await page.getByRole('button',{name:'Check committed receipt',exact:true}).click();
 await page.getByText('Committed service receipt verified.',{exact:true}).waitFor();
 assert.equal(reads,1);assert.equal(posts,1);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),keyName),null);
 console.log('WARRANTY_RECEIPT_CHROMIUM PASS lost write acknowledgement, reload, immutable committed readback mock, no POST replay, no customer content in local pointer');
}finally{await browser.close();}
