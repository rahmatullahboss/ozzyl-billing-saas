/** Mock-transport UI check only. NOT authenticated PG18 financial acceptance. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const shop=id(1),claim=id(6),url='http://127.0.0.1:51827';
const src=`import React from 'react';import {createRoot} from 'react-dom/client';
import {WarrantyExchangePanel} from './web/WarrantyExchangePanel.tsx';
const api=async (shop,path,method='GET',body,key)=>{
 window.__calls.push({shop,path,method,body,key});
 if(method==='POST')return {committed:true,receipt:{...window.__receipt,requestKey:key}};
 if(path.includes('exchange-receipt'))return {committed:false};
 return window.__preview;
};
const claim={id:'${claim}',invoiceNumber:'001001',productName:'Warranty Product',
 serialNumber:'OLD-EXACT',status:'REPLACEMENT_APPROVED',serialReplacementRequired:true};
createRoot(document.getElementById('root')).render(<WarrantyExchangePanel shopId='${shop}'
 claim={claim} api={api} onComplete={()=>{window.__completed++;}} language='en' onClose={()=>{}}/>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const base={returnedCreditMinor:'5000',originalPriorRemainingDueMinor:'5000',
 originalDueReleasedMinor:'5000',originalRemainingDueAfterMinor:'0',
 refundablePaidBackingMinor:'0',internalCreditPossibleMinor:'0',
 physicalRefundPossibleMinor:'0',replacementTotalMinor:'5000'};
const cases=[
 ['ZERO EQUAL',{...base}],
 ['ZERO UPGRADE',{...base,replacementTotalMinor:'6000'}],
 ['ZERO DOWNGRADE',{...base,replacementTotalMinor:'1500'}],
 ['FUNDED EQUAL',{...base,originalPriorRemainingDueMinor:'3000',originalDueReleasedMinor:'3000',
  refundablePaidBackingMinor:'2000',internalCreditPossibleMinor:'2000'}],
 ['FUNDED UPGRADE',{...base,originalPriorRemainingDueMinor:'3000',originalDueReleasedMinor:'3000',
  refundablePaidBackingMinor:'2000',internalCreditPossibleMinor:'2000',replacementTotalMinor:'6000'}],
 ['FUNDED DOWNGRADE CASH 500 OWNER CONFIRMED',{...base,originalPriorRemainingDueMinor:'3000',
  originalDueReleasedMinor:'3000',refundablePaidBackingMinor:'2000',
  internalCreditPossibleMinor:'1500',physicalRefundPossibleMinor:'500',
  replacementTotalMinor:'1500'}]
];
try{
 let previews=0,submissions=0;
 for(const [label,position] of cases){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  await page.route(url+'/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div></body></html>'});
   if(path.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[
    {id:id(22),name:'SALEABLE Original',kind:'SALEABLE',active:true},
    {id:id(23),name:'Quarantine',kind:'QUARANTINE',active:true}]}});
   return route.fulfill({status:404,body:'Not mocked'});
  });
  await page.goto(url);
  const funded=BigInt(position.refundablePaidBackingMinor)>0n;
  await page.evaluate(data=>{
   window.__calls=[];window.__completed=0;
   window.__receipt={
     claimId:data.claim,scenario:'EQUAL',originalInvoiceId:data.invoice,
     replacementInvoiceId:data.replacement,originalReturnId:data.returnId,
     replacementSerialUnitId:data.serial,warrantyResolutionEventId:data.eventId,
     originalRemainingDueMinor:'0',replacementRemainingDueMinor:'0',
     internalCreditMinor:'0',physicalRefundMinor:'0',
     originalEmiPlanId:null,replacementEmiPlanId:null
   };
   window.__preview={
    claimId:data.claim,originalInvoiceId:data.invoice,originalSerialNumber:'OLD-EXACT',
    replacementSerialNumber:'NEW-EXACT',issueBranchId:data.branch,
    originalEmi: {activePlanId:data.funded?data.plan:null,currentRevision:data.funded?1:null,
      signedTerms:{frequency:'MONTHLY',firstDueOn:'2027-01-15',installmentCount:3},
      ownerReconciliationRequired:data.funded},
    financialPosition:data.position
   };
  },{claim,invoice:id(30),replacement:id(31),returnId:id(32),serial:id(33),
    eventId:id(34),branch:id(35),plan:id(36),funded,position});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByLabel('Saleable location').selectOption(id(22));
  assert.equal(await page.locator('option[value="'+id(23)+'"]').count(),0);
  await page.getByLabel('Replacement serial / IMEI').fill('NEW-EXACT');
  await page.getByRole('button',{name:'Get exact financial preview'}).click();
  await page.getByText('Original returned value').waitFor();
  const expected=position.replacementTotalMinor==='5000'?'EQUAL':
    position.replacementTotalMinor==='6000'?'UPGRADE':'DOWNGRADE';
  assert.equal(await page.locator('select').filter({has:page.locator('option[value="DOWNGRADE"]')}).inputValue(),expected);
  const calls=await page.evaluate(()=>window.__calls);
  assert.equal(calls.filter(x=>x.path.includes('replacement-preflight')).length,1);
  assert.equal(calls.filter(x=>x.method==='POST').length,0);
  previews++;
  if(label.includes('CASH 500')){
   await page.getByText(/Post only after the exact cash amount/).waitFor();
   const post=page.getByRole('button',{name:'Post one atomic exchange'});
   assert.equal(await post.isDisabled(),true);
   await page.getByLabel('Original OPEN cash shift ID').fill(id(44));
   await page.getByLabel('Cash refund reason').fill('Physical refund of exact paid backed amount');
   await page.getByLabel('Physical disbursement reference').fill('QA-PHYSICAL-CASH-500');
   await page.getByLabel('Signed EMI adjustment reason').fill('Owner signed cancellation of original financed sale');
   await page.getByLabel('Original return reason').fill('Original item physically returned after failure');
   await page.getByLabel('Warranty resolution note').fill('Cash downgrade delivered to original customer');
   await page.getByLabel(/I physically disbursed the exact/).check();
   await page.getByLabel(/I authorize this exact quote/).check();
   assert.equal(await post.isEnabled(),true);
   await post.click();
   await page.getByText('Original transaction receipt').waitFor();
   const requests=(await page.evaluate(()=>window.__calls)).filter(x=>x.method==='POST');
   assert.equal(requests.length,1);
   assert.equal(requests[0].body.scenario,'DOWNGRADE');
   assert.equal(requests[0].body.expectedFinancialPosition.physicalRefundPossibleMinor,'500');
   assert.equal(requests[0].body.cashPayout.cashShiftId,id(44));
   assert.equal(requests[0].body.cashPayout.ownerConfirmedPhysicallyDisbursed,true);
   submissions+=requests.length;
  }else if(label==='ZERO EQUAL'){
   await page.getByLabel('Signed EMI adjustment reason').fill('Owner signed new installment agreement');
   await page.getByLabel('Original return reason').fill('Approved warranty hardware return');
   await page.getByLabel('Warranty resolution note').fill('Replacement delivered after customer inspection');
   await page.getByLabel(/I authorize this exact quote/).check();
   await page.getByRole('button',{name:'Post one atomic exchange'}).click();
   await page.getByText('Original transaction receipt').waitFor();
   const posts=(await page.evaluate(()=>window.__calls)).filter(x=>x.method==='POST');
   assert.equal(posts.length,1);
   assert.equal(Object.keys(posts[0].body.expectedFinancialPosition).length,8);
   assert.equal(posts[0].body.ownerConfirmedExactTerms,true);
   assert.equal(await page.evaluate(()=>window.__completed),1);
   submissions+=posts.length;
  }
  console.log('MOCK_CHROMIUM_PREVIEW_PASS '+label);
  await page.close();
 }
 assert.equal(previews,6);assert.equal(submissions,2);
 console.log('AGENT3_WARRANTY_APP_CHROMIUM_MOCK_PASS 6/6 previews, original cash owner confirmation and 2 simulated posting receipts');
}finally{await browser.close();}
