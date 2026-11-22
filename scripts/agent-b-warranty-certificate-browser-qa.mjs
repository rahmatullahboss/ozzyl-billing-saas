/** Actual Chromium component + print media; mocked HTTP, no attached printer. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',unit='22222222-2222-4222-8222-222222222222',oldId='33333333-3333-4333-8333-333333333333',newId='44444444-4444-4444-8444-444444444444';
const src=`import React from 'react';import {createRoot} from 'react-dom/client';import {ElectronicsSerialPanel} from './web/ElectronicsSerialPanel.tsx';import {LanguageProvider} from './web/i18n.tsx';createRoot(document.getElementById('root')!).render(<LanguageProvider><ElectronicsSerialPanel shopId="${shop}" postClaimOpening={async()=>{throw Error('read only')}}/></LanguageProvider>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',outdir:'qa-browser-output',logLevel:'silent'});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 for(const viewport of [{width:390,height:844},{width:1280,height:900}]){
  const page=await browser.newPage({viewport}),url='http://127.0.0.1:51809';
  await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
  const row={id:unit,productId:unit,productName:'Synthetic phone',manufacturer:'Synthetic maker',brand:'Test brand',model:'Test model',serialNumber:'REPLACEMENT-SERIAL-123',state:'DELIVERED',invoiceLineId:unit,handoverLineId:unit,receiptLineId:unit,receiptId:unit,acquiredAt:'2026-01-01T00:00:00Z',invoiceNumber:'123',brandWarrantyMonths:12,shopWarrantyMonths:6,startedAt:'2026-01-01T00:00:00Z',brandExpiresAt:'2027-01-01T00:00:00Z',shopExpiresAt:'2026-07-01T00:00:00Z'};
  const old={...row,unitId:unit,warrantyId:oldId,invoiceNumber:'100',brandTerms:'HISTORICAL-FIRST-ONLY',shopTerms:'Old shop terms',handoverId:unit,handedOverOn:'2026-01-01'};
  const next={...row,unitId:unit,warrantyId:newId,invoiceNumber:'123',brandTerms:'SELECTED-CERTIFICATE-TERMS',shopTerms:'Original shop terms',handoverId:unit,handedOverOn:'2026-06-01',carryoverFromWarrantyId:oldId,carryoverClaimId:unit,carryoverSerialNumber:'PREVIOUS-ORIGINAL-SERIAL',carryoverInvoiceNumber:'88'};
  let posts=0;
  await page.route(url+'/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(req.method()!=='GET')posts++;
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><div>PRIVATE-OUTSIDE-CERTIFICATE</div></body></html>'});
   if(path.endsWith('/serial-profiles'))return route.fulfill({json:{profiles:[]}});
   if(path.endsWith('/serials'))return route.fulfill({json:{units:[row]}});
   if(path.endsWith('/history'))return route.fulfill({json:{unit:{id:unit,serial_number:row.serialNumber,state:row.state},events:[{eventType:'DELIVERED',recordedAt:'2026-06-01T00:00:00Z',note:'PRIVATE-EVENT-NOTE'}],warranties:[old,next],claims:[]}});
   return route.fulfill({status:404,body:'unknown'});
  });
  await page.goto(url);await page.addStyleTag({content:css});await page.addScriptTag({content:js});
  await page.getByRole('button',{name:'History',exact:true}).click();
  const cert=page.locator('.serial-warranty-certificate').filter({hasText:'SELECTED-CERTIFICATE-TERMS'});
  await cert.getByText('Replacement: remaining original warranty (no restart)',{exact:true}).waitFor();
  await cert.getByRole('button',{name:'Select certificate'}).click();
  assert.match(await cert.innerText(),/Physical handover:/);assert.match(await cert.innerText(),/Previous Serial \/ IMEI: PREVIOUS-ORIGINAL-SERIAL/);
  await page.evaluate(()=>{window.print=()=>{const root=document.querySelector('.serial-certificate-print-root');window.__certificatePrint={text:root?.textContent,bodyClass:document.body.classList.contains('serial-certificate-print'),onlyRoot:[...document.body.children].filter(e=>e!==root).every(e=>getComputedStyle(e).display==='none'),rootVisible:getComputedStyle(root).display==='block'};};});
  const button=await page.getByRole('button',{name:'Print selected certificate / PDF'}).elementHandle();
  await page.emulateMedia({media:'print'});
  // The real button is hidden by print CSS; retain its screen-mode element handle.
  await button.evaluate(el=>el.click());
  const result=await page.evaluate(()=>window.__certificatePrint);
  assert.ok(result.bodyClass&&result.onlyRoot&&result.rootVisible,JSON.stringify(result));
  assert.match(result.text,/SELECTED-CERTIFICATE-TERMS/);assert.match(result.text,/PREVIOUS-ORIGINAL-SERIAL/);
  assert.doesNotMatch(result.text,/HISTORICAL-FIRST-ONLY|PRIVATE-OUTSIDE-CERTIFICATE|PRIVATE-EVENT-NOTE/);
  assert.equal(await page.locator('.serial-certificate-print-root').count(),0);assert.equal(await page.evaluate(()=>document.body.classList.contains('serial-certificate-print')),false);assert.equal(posts,0);
  await page.close();
  console.log('WARRANTY_CERTIFICATE_CHROMIUM PASS '+viewport.width+'px: selected snapshot only, original term + actual handover, print DOM isolation and cleanup, no POST');
 }
}finally{await browser.close();}
