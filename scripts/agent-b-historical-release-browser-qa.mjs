/** Shared Web/Capacitor component, mocked transport at localhost (not native validation). */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',destination='22222222-2222-4222-8222-222222222222',source='33333333-3333-4333-8333-333333333333',product='44444444-4444-4444-8444-444444444444',unit='55555555-5555-4555-8555-555555555555',prior='66666666-6666-4666-8666-666666666666',inspection='77777777-7777-4777-8777-777777777777',event='88888888-8888-4888-8888-888888888888';
const src=`import React from 'react';import {createRoot} from 'react-dom/client';import {G16HistoricalSerialRelease} from './web/retail/G16HistoricalSerialRelease.tsx';import {LanguageProvider} from './web/i18n.tsx';createRoot(document.getElementById('root')!).render(<LanguageProvider><G16HistoricalSerialRelease shopId="${shop}" locationId="${destination}"/></LanguageProvider>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),url='http://127.0.0.1:51809';
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 let posts=0,first=null;
 await page.route(url+'/**',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
  if(!u.pathname.endsWith('/historical-serial-release'))return route.fulfill({status:404});
  if(req.method()==='GET')return route.fulfill({json:{enabled:true,units:u.searchParams.get('serialNumber')==='TEST-RELEASE-IMEI'?[{unitId:unit,productId:product,serialNumber:'TEST-RELEASE-IMEI',sourceLocationId:source,sourceLocationName:'Old quarantine',destinationLocationId:destination,priorEventId:prior,inspectionEventId:inspection,releasedAt:'2026-11-21T00:00:00Z'}]:[]}});
  posts++;const current={key:req.headers()['idempotency-key'],body:req.postDataJSON()};
  assert.match(current.key,/^[A-Za-z0-9_-]{16,100}$/);
  assert.deepEqual(current.body,{unitId:unit,productId:product,sourceLocationId:source,priorEventId:prior,inspectionEventId:inspection,serialNumber:'TEST-RELEASE-IMEI',inspectionEvidence:'Witnessed exact current shelf and original release',confirmed:true});
  if(posts===1){first=current;return route.abort('failed');}
  assert.deepEqual(current,first);
  return route.fulfill({json:{eventId:event,unitId:unit,locationId:destination,stockChanged:false,moneyPosted:false,replayed:true}});
 });
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.getByRole('region',{name:'Historical serial release reconciliation'}).waitFor();
 await page.getByLabel('Serial / IMEI').fill('WRONG-SERIAL');
 await page.getByRole('button',{name:'Find exact serial'}).click();
 await page.getByText('No matching historical release candidate found.').waitFor();
 await page.getByLabel('Serial / IMEI').fill('TEST-RELEASE-IMEI');
 await page.getByRole('button',{name:'Find exact serial'}).click();
 await page.getByText(/Old quarantine/).waitFor();
 await page.getByLabel('Inspection evidence').fill('Witnessed exact current shelf and original release');
 assert.equal(await page.getByRole('button',{name:'Reconcile metadata'}).isDisabled(),true);
 await page.getByLabel('I physically verified the exact serial and current location').check();
 await page.getByRole('button',{name:'Reconcile metadata'}).click();
 await page.getByRole('button',{name:'Retry identical request'}).waitFor();
 assert.equal(await page.getByLabel('Serial / IMEI').isDisabled(),true);
 await page.getByRole('button',{name:'Retry identical request'}).click();
 await page.getByText('Location metadata reconciled from original evidence. Stock and money unchanged.').waitFor();
 assert.equal(posts,2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),true);
 console.log('HISTORICAL_SERIAL_RELEASE_CHROMIUM PASS exact scan, explicit inspection, same-key retry, stock/money unchanged and 390px width');
}finally{await browser.close();}
