/** Shared Web/Capacitor component, localhost mocked transport only. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',unit='22222222-2222-4222-8222-222222222222',claim='33333333-3333-4333-8333-333333333333',event='44444444-4444-4444-8444-444444444444';
const pointer='ozzyl:warranty-opening:'+shop;
const src=`import React from 'react';import {createRoot} from 'react-dom/client';import {WarrantyManagement} from './web/WarrantyManagement.tsx';import {LanguageProvider} from './web/i18n.tsx';createRoot(document.getElementById('root')!).render(<LanguageProvider><WarrantyManagement shopId="${shop}"/></LanguageProvider>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),url='http://127.0.0.1:51808';
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 let posts=0,reads=0,key='';
 const row={id:unit,productId:unit,productName:'Synthetic product',manufacturer:'Test',brand:'Test brand',model:'Test model',serialNumber:'EXACT-OPEN-TEST',state:'DELIVERED',invoiceLineId:unit,handoverLineId:unit,receiptLineId:unit,receiptId:unit,acquiredAt:'2025-01-01T00:00:00Z',invoiceNumber:'123',brandWarrantyMonths:12,shopWarrantyMonths:12,startedAt:'2025-01-01T00:00:00Z',brandExpiresAt:'2099-01-01T00:00:00Z',shopExpiresAt:'2099-01-01T00:00:00Z'};
 await page.route(url+'/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
  if(path.endsWith('/serial-capability'))return route.fulfill({json:{enabled:true}});
  if(path.endsWith('/policies'))return route.fulfill({json:{policies:[]}});
  if(path.endsWith('/serial-profiles'))return route.fulfill({json:{profiles:[]}});
  if(path.endsWith('/serials'))return route.fulfill({json:{units:[row]}});
  if(path.endsWith('/coverages'))return route.fulfill({json:{coverages:[{id:unit,productName:row.productName,invoiceNumber:'123',customerName:'Synthetic customer',quantity:'1',provider:'SHOP',durationMonths:12,startedAt:row.startedAt,expiresAt:row.shopExpiresAt,invoiceStatus:'POSTED'}]}});
  if(path.endsWith('/claims')&&req.method()==='POST'){
   posts++;key=req.headers()['idempotency-key'];assert.match(key,/^[A-Za-z0-9_-]{16,100}$/);
   assert.deepEqual(req.postDataJSON(),{coverageId:unit,serialNumber:row.serialNumber,complaint:'Synthetic coverage evidence'});
   return route.abort('failed');
  }
  if(path.endsWith('/serial-claims')){
   posts++;key=req.headers()['idempotency-key'];assert.match(key,/^[A-Za-z0-9_-]{16,100}$/);
   assert.deepEqual(req.postDataJSON(),{serialUnitId:unit,complaint:'Synthetic opening evidence'});
   return route.abort('failed');
  }
  if(path.endsWith('/claim-opening-receipt')){
   reads++;assert.equal(req.method(),'GET');assert.equal(req.headers()['idempotency-key'],key);
   return route.fulfill({json:{committed:true,id:claim,eventId:event,serialUnitId:unit,currentStatus:'OPEN'}});
  }
  if(path.endsWith('/claims'))return route.fulfill({json:{claims:[{id:claim,coverageId:null,invoiceNumber:'123',productName:'Synthetic product',customerName:'Synthetic customer',customerPhone:null,serialNumber:row.serialNumber,complaint:'Synthetic opening evidence',status:'OPEN',createdAt:'2026-11-21T00:00:00Z',updatedAt:'2026-11-21T00:00:00Z',physicalRepairRequired:true,physicalReceiptLocationId:null}]}});
  return route.fulfill({status:404,body:'unknown route'});
 });
 async function mount(){await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});}
 await mount();
 await page.getByRole('button',{name:'Serial / IMEI',exact:true}).click();
 await page.getByRole('button',{name:'Open service claim',exact:true}).click();
 await page.getByLabel('Problem description').fill('Synthetic opening evidence');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.getByRole('button',{name:'Check claim opening receipt',exact:true}).waitFor();
 await page.waitForFunction(k=>!!localStorage.getItem(k),pointer);
 assert.equal(posts,1);assert.equal(await page.evaluate(k=>localStorage.getItem(k),pointer),key);
 await mount();assert.equal(posts,1);
 await page.getByRole('button',{name:'Check claim opening receipt',exact:true}).click();
 await page.getByText('Committed claim opening receipt verified.',{exact:true}).waitFor();
 assert.equal(reads,1);assert.equal(posts,1);assert.equal(await page.evaluate(k=>localStorage.getItem(k),pointer),null);
 await page.getByRole('button',{name:'Covered sales',exact:true}).click();
 await page.getByRole('button',{name:'Open claim',exact:true}).click();
 await page.getByLabel('Serial / IMEI (optional)').fill(row.serialNumber);
 await page.getByLabel('Describe the problem').fill('Synthetic coverage evidence');
 await page.getByRole('button',{name:'Record claim',exact:true}).click();
 await page.getByRole('button',{name:'Check claim opening receipt',exact:true}).waitFor();
 await page.waitForFunction(k=>!!localStorage.getItem(k),pointer);
 assert.equal(posts,2);assert.equal(await page.evaluate(k=>localStorage.getItem(k),pointer),key);
 await mount();
 await page.getByRole('button',{name:'Serial / IMEI',exact:true}).click();
 await page.getByRole('button',{name:'Open service claim',exact:true}).click();
 await page.getByLabel('Problem description').fill('Different request blocked');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.getByText('Check the previous claim opening receipt first.',{exact:true}).waitFor();
 assert.equal(posts,2);
 await page.getByRole('button',{name:'Check claim opening receipt',exact:true}).click();
 await page.getByText('Committed claim opening receipt verified.',{exact:true}).waitFor();
 assert.equal(reads,2);assert.equal(posts,2);assert.equal(await page.evaluate(k=>localStorage.getItem(k),pointer),null);
 console.log('WARRANTY_OPENING_CHROMIUM PASS: direct and coverage claim lost response, reload, conflicting new submission blocked, GET only, no stored customer payload');
}finally{await browser.close();}
