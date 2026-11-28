/** Warranty exchange durable idempotency key: actual React + Chrome, mocked transport.
 * This is UI recovery behavior only, NOT authenticated PG18 commit acceptance.
 */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
assert.equal(process.env.NODE_ENV,'test');
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const shop=id(1),claim=id(2),location=id(3);
const witness={returnedCreditMinor:'0',originalPriorRemainingDueMinor:'0',
 originalDueReleasedMinor:'0',originalRemainingDueAfterMinor:'0',
 refundablePaidBackingMinor:'0',internalCreditPossibleMinor:'0',
 physicalRefundPossibleMinor:'0',replacementTotalMinor:'1000'};
const preview={claimId:claim,originalInvoiceId:id(5),originalSerialNumber:'OLD-01',
 replacementSerialNumber:'NEW-01',issueBranchId:id(6),sourceLocationId:location,
 originalEmi:{activePlanId:null,currentRevision:null,signedTerms:null,ownerReconciliationRequired:false},
 financialPosition:witness};
const source=`import React from 'react';
import {createRoot} from 'react-dom/client';
import {WarrantyExchangePanel} from './web/WarrantyExchangePanel.tsx';
const claim=${JSON.stringify({id:claim,coverageId:id(7),invoiceNumber:'INV-QA',
 productName:'QA equipment',customerName:'QA Customer',customerPhone:null,
 serialNumber:'OLD-01',complaint:'Synthetic test',status:'REPLACEMENT_APPROVED',
 createdAt:'2026-11-27T00:00:00Z',updatedAt:'2026-11-27T00:00:00Z'})};
window.__posts=[];window.__shopId=${JSON.stringify(shop)};window.__qaCommitted=false;window.__completed=0;
const api=async(shop,path,method='GET',body,key)=>{
 if(path.includes('replacement-preflight'))return ${JSON.stringify(preview)};
 if(method==='POST'&&path.endsWith('/exchange')){window.__posts.push({shop,path,key,body,stored:localStorage.getItem('ozzyl:warranty-exchange:'+shop)});throw Error('Simulated uncertain network');}
 if(path.endsWith('/exchange-receipt')){
  if(!window.__qaCommitted)return {committed:false};
  const saved=JSON.parse(localStorage.getItem('ozzyl:warranty-exchange:'+shop));
  return {committed:true,receipt:{claimId:saved.claimId,requestKey:saved.key,
   scenario:'UPGRADE',originalInvoiceId:'11111111-1111-4111-8111-000000000005',
   replacementInvoiceId:'11111111-1111-4111-8111-000000000055',
   originalReturnId:'11111111-1111-4111-8111-000000000056',
   replacementSerialUnitId:'11111111-1111-4111-8111-000000000057',
   warrantyResolutionEventId:'11111111-1111-4111-8111-000000000058',
   internalCreditMinor:'0',physicalRefundMinor:'0',
   replacementRemainingDueMinor:'0',originalRemainingDueMinor:'0',
   originalEmiPlanId:null,replacementEmiPlanId:null}};
 }
 throw Error('Unexpected API path: '+path);
};
createRoot(document.getElementById('root')).render(
 <WarrantyExchangePanel shopId=${JSON.stringify(shop)} claim={claim} api={api}
  language="en" onComplete={()=>{window.__completed++;}} onClose={()=>{}}/>
);
`;
const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},
 bundle:true,write:false,format:'iife',platform:'browser',logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const url='http://127.0.0.1:51836';
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(10000);
 await page.route(url+'/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div></body></html>'});
  if(path.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[{id:location,name:'QA saleable',kind:'SALEABLE',active:true}]}});
  return route.fulfill({status:404,body:'Unexpected transport: '+path});
 });
 await page.goto(url);
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.getByLabel('Replacement serial / IMEI').fill('NEW-01');
 await page.getByLabel('Saleable location').selectOption(location);
 await page.getByRole('button',{name:'Get exact financial preview'}).click();
 await page.getByLabel('Exchange scenario').selectOption('UPGRADE');
 await page.getByLabel('Actual additional money received (BDT)').fill('10');
 await page.getByLabel('Actual receipt reference').fill('ActualManualBankReference-001');
 await page.getByLabel('I actually received this external payment').check();
 await page.getByLabel('Original return reason').fill('Actual inspected QA original return');
 await page.getByLabel('Warranty resolution note').fill('QA owner verified physical conditions');
 const authorization=page.getByLabel(/I authorize this exact quote/);
 await authorization.check();
 const submit=page.getByRole('button',{name:'Post one atomic exchange'});
 assert.equal(await submit.isDisabled(),false);
 await page.getByLabel('Original return reason').fill('QA original return reason after owner approval was changed');
 assert.equal(await authorization.isChecked(),false,'Changing physical return reason must invalidate owner approval');
 assert.equal(await submit.isDisabled(),true);
 await authorization.check();
 await page.getByLabel('Warranty resolution note').fill('QA warranty resolution note after owner approval changed');
 assert.equal(await authorization.isChecked(),false,'Changing resolution terms must invalidate owner approval');
 assert.equal(await submit.isDisabled(),true);
 await authorization.check();
 await page.getByLabel('Payment method').selectOption('MANUAL_MOBILE');
 assert.equal(await authorization.isChecked(),false,'Changing payment method must invalidate owner approval');
 assert.equal(await page.getByLabel('I actually received this external payment').isChecked(),false,'Changing payment method must invalidate physical receipt acknowledgement');
 await page.getByLabel('I actually received this external payment').check();
 await authorization.check();
 await page.getByLabel('Actual receipt reference').fill('ActualManualMobileReference-UPDATED');
 assert.equal(await authorization.isChecked(),false,'Changing actual receipt reference must invalidate owner approval');
 assert.equal(await page.getByLabel('I actually received this external payment').isChecked(),false);
 await page.getByLabel('Actual additional money received (BDT)').fill('5');
 await page.getByLabel('Signed EMI adjustment reason').fill('Owner signed a provisional EMI agreement for QA');
 await page.getByLabel('I actually received this external payment').check();
 await authorization.check();
 await page.getByLabel('Number of installments').fill('4');
 assert.equal(await authorization.isChecked(),false,'Changing signed EMI installments must invalidate owner approval');
 await page.getByLabel('Actual additional money received (BDT)').fill('10');
 await page.getByLabel('I actually received this external payment').check();
 await authorization.check();
 assert.equal(await submit.isDisabled(),false);
 console.log('A00_WARRANTY_EXCHANGE_CHANGED_TERMS_REAUTHORIZATION_PASS');
 await page.evaluate(()=>{window.__originalSetItem=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){if(k.startsWith('ozzyl:warranty-exchange:'))throw Error('QA quota exhausted');return window.__originalSetItem.call(this,k,v);};
 });
 await submit.click();
 await page.getByRole('alert').getByText(/Could not safely store the exchange recovery key/).waitFor();
 assert.equal(await page.evaluate(()=>window.__posts.length),0);
 assert.equal(await submit.isDisabled(),false);
 console.log('A00_WARRANTY_EXCHANGE_STORAGE_DENIED_ZERO_POST_PASS');
 await page.evaluate(()=>{Storage.prototype.setItem=window.__originalSetItem;});
 await submit.click();
 await page.getByRole('alert').getByText('Simulated uncertain network').waitFor();
 const result=await page.evaluate(()=>({posts:window.__posts,persisted:localStorage.getItem('ozzyl:warranty-exchange:'+window.__posts[0]?.shop)}));
 assert.equal(result.posts.length,1);
 assert.ok(result.persisted);
 const saved=JSON.parse(result.persisted);
 assert.equal(saved.claimId,claim);
 assert.equal(result.posts[0].key,saved.key);
 assert.equal(result.posts[0].stored,result.persisted);
 assert.equal(await submit.isDisabled(),true);
 await page.reload();
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.getByRole('button',{name:'Verify committed receipt'}).waitFor();
 assert.equal(await page.evaluate(()=>window.__posts.length),0,'Reload cannot trigger a second mutation');
 console.log('A00_WARRANTY_EXCHANGE_PERSIST_BEFORE_POST_UNCERTAIN_RELOAD_PASS');
 // An unverified server response is NOT proof no financial posting happened.
 // A browser-only confirmation may never delete the sole durable recovery key.
 await page.getByRole('button',{name:'Verify committed receipt'}).click();
 await page.getByText('The outcome is not verified. Check history before retrying.').waitFor();
 assert.equal(await page.getByRole('button',{name:'Discard after checking history'}).count(),0,
  'An unverified request cannot be discarded by a local confirm dialog');
 assert.equal(await page.evaluate(()=>localStorage.getItem('ozzyl:warranty-exchange:'+window.__shopId)),result.persisted);
 console.log('A00_WARRANTY_EXCHANGE_NO_BLIND_RECOVERY_DISCARD_PASS');
 // Server reports an authenticated committed receipt; client storage fails to
 // delete the verified key. The UI must retain the pending recovery identity.
 await page.evaluate(()=>{
  window.__qaCommitted=true;
  window.__originalRemoveItem=Storage.prototype.removeItem;
  Storage.prototype.removeItem=function(k){
   if(k.startsWith('ozzyl:warranty-exchange:'))throw Error('QA storage access denied');
   return window.__originalRemoveItem.call(this,k);
  };
 });
 await page.getByRole('button',{name:'Verify committed receipt'}).click();
 await page.getByText('Original transaction receipt').waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('ozzyl:warranty-exchange:'+window.__shopId)),result.persisted,
  'Committed receipt with failed storage delete must preserve the exact pointer');
 await page.getByText('Recovery key could not be removed. Preserve this key and verify the original receipt.').waitFor();
 assert.equal(await page.getByRole('button',{name:'Verify committed receipt'}).count(),1);
 await page.evaluate(()=>{Storage.prototype.removeItem=window.__originalRemoveItem;});
 await page.getByRole('button',{name:'Verify committed receipt'}).click();
 await page.getByText('Original committed exchange receipt verified.').waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('ozzyl:warranty-exchange:'+window.__shopId)),null);
 assert.equal(await page.getByRole('button',{name:'Verify committed receipt'}).count(),0);
 assert.equal(await page.evaluate(()=>window.__posts.length),0,'Receipt recheck must never post again');
 console.log('A00_WARRANTY_EXCHANGE_VERIFIED_RECEIPT_DELETION_READBACK_PASS');
}finally{await browser.close();}
