/** Local Chromium: shared React/Capacitor candidate; mocked transport only. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const shop=id(1),actor=id(2),invoice=id(3),line=id(4),product=id(5),claim=id(6),otherInvoice=id(7),otherLine=id(8);
const pointer='ozzyl.g10.pending-receipt.v1:'+shop+':'+actor;
const props={shopId:shop,actorUserId:actor,role:'OWNER',enabled:true,
 originalInvoices:[{id:invoice,label:'Original sale',lines:[{id:line,label:'Original line',returnedBeforeMinor:'0'}]},{id:otherInvoice,label:'Other sale',lines:[{id:otherLine,label:'Other line',returnedBeforeMinor:'0'}]}],
 replacementProducts:[{id:product,label:'Replacement product'}]};
const src=`import React from 'react';import {createRoot} from 'react-dom/client';import {G10ExchangeWorkspace} from './web/commerce/G10ExchangeWorkspace.tsx';createRoot(document.getElementById('root')!).render(<G10ExchangeWorkspace {...${JSON.stringify(props)}}/>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),url='http://127.0.0.1:51819';
 page.setDefaultTimeout(8000);
 let posts=0,reads=0,key='',ready=false,quotes=0,activeMode=false,preflights=0;
 const receipt={originalInvoiceId:invoice,originalReturnEventId:id(9),replacementInvoiceId:id(10),internalCreditAppliedMinor:'5000',remainingCollectionMinor:'0',remainingRefundDueMinor:'0',recordedOnly:true,externalReversalExecuted:false,replayed:false,collectionEventIds:[id(11)],refundEventIds:[],serialEvidence:{warrantyReplacement:{claimId:claim,resolutionEventId:id(12),originalWarrantyId:id(13),replacementWarrantyId:id(14),coveragePolicy:'NEW_SALE_TERMS',customerAgreedSubstituteOrUpgrade:true},returned:[{unitId:id(15),receiptLineId:id(16),invoiceLineId:line,returnEventId:id(17)}],replacement:[{unitId:id(18),receiptLineId:id(19),invoiceLineId:id(20),deliveryEventId:id(21),warrantyId:id(14)}]}};
 await page.route(url+'/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
  if(path.endsWith('/warranty/claims'))return route.fulfill({json:{claims:[{id:claim,invoiceId:invoice,invoiceLineId:line,invoiceNumber:'001',productName:'Original',serialNumber:'OLD-EXACT',status:'REPLACEMENT_APPROVED',serialReplacementRequired:true},{id:id(99),invoiceId:id(98),invoiceLineId:id(97),invoiceNumber:'002',productName:'Not selectable',serialNumber:'OUTSIDE',status:'REPLACEMENT_APPROVED',serialReplacementRequired:true}]}});
  if(path.endsWith('/exchanges/quote')){
   quotes++; const b=req.postDataJSON();assert.equal(b.originalInvoiceId,invoice);assert.equal(b.originalInvoiceLineId,line);assert.deepEqual(b.originalSerialNumbers,['OLD-EXACT']);assert.deepEqual(b.replacementSerialNumbers,['NEW-EXACT']);assert.equal(b.warrantyReplacement.claimId,claim);
   return route.fulfill({json:{verified:true,originalInvoiceId:invoice,originalInvoiceLineId:line,replacementProductId:product,returnedQuantity:'1',replacementQuantity:'1',expectedReturnCreditBeforeMinor:'0',expectedReplacementUnitPriceMinor:6000,returnedCreditMinor:'5000',replacementTotalMinor:'6000',additionalCollectionMinor:'1000',manualRefundDueMinor:'0',postingAllowed:!activeMode,...(activeMode?{reason:'G10_ACTIVE_LOCATION_WRITER_PENDING',stockScope:'ORIGINAL_SALEABLE_LOCATION',locationStock:{locationId:id(88),branchId:id(89),locationName:'Exact branch',availableBase:'1'}}:{}),downgradeRefundWriterCertified:false,serialRequirements:{original:true,replacement:true},warrantyCarryoverReady:true,serialSelectionVerified:true}});
  }
  if(path.endsWith('/exchanges')&&req.method()==='POST'){
   posts++;key=req.headers()['idempotency-key'];const b=req.postDataJSON();
   assert.equal(b.intent.originalInvoiceId,invoice);assert.equal(b.intent.originalInvoiceLineId,line);
   assert.deepEqual(b.intent.originalSerialNumbers,['OLD-EXACT']);assert.deepEqual(b.intent.replacementSerialNumbers,['NEW-EXACT']);
   assert.deepEqual(b.intent.warrantyReplacement,{claimId:claim,coveragePolicy:'NEW_SALE_TERMS',customerAgreedSubstituteOrUpgrade:true});
   assert.equal(b.collectedNowMinor,'1000');assert.equal(b.collectionMethod,'MANUAL_BANK');assert.equal(b.returnRestockable,false);
   return route.abort('failed');
  }
  if(path.endsWith('/replacement-preflight')){
    preflights++;assert.equal(req.method(),'GET');
    const params=new URL(req.url()).searchParams;
    assert.equal(params.get('sourceLocationId'),id(88));
    assert.equal(params.get('replacementSerialNumber'),'new-exact');
    assert.equal(params.get('coveragePolicy'),'NEW_SALE_TERMS');
    assert.equal(params.get('customerAgreedSubstituteOrUpgrade'),'true');
    return route.fulfill({json:{eligible:true,advisoryOnly:true,postingAllowed:false,
      originalSerialNumber:'OLD-EXACT',replacementSerialNumber:'NEW-EXACT',reason:'G10_ACTIVE_LOCATION_WRITER_PENDING',originalEmi:{schemaReady:true,activePlanId:id(30),effectiveStatus:'ACTIVE',remainingDueMinor:'875',ownerReconciliationRequired:true}}});
   }
   if(path.includes('/receipts/')){
   reads++;assert.equal(req.method(),'GET');assert.ok(path.endsWith('/'+key));
   return route.fulfill({json:ready?{committed:true,allocationId:id(22),receipt}:{committed:false}});
  }
  return route.fulfill({status:404,body:'unknown route'});
 });
 async function mount(){await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});}
 await mount();
 const select=page.getByLabel('ক্লেইম নির্বাচন');
 const submit=page.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'});
 await page.getByRole('button',{name:'অনুমোদিত ক্লেইম দেখুন'}).click();
 await select.locator('option[value="'+claim+'"]').waitFor({state:'attached'});
 assert.equal(await select.locator('option').count(),2);
 await select.selectOption(claim);
 assert.equal(await page.getByLabel('মূল মেমো',{exact:true}).inputValue(),invoice);
 assert.equal(await page.getByLabel('ফেরত দেওয়া পণ্য',{exact:true}).inputValue(),line);
 assert.equal(await page.getByLabel('Original serials').inputValue(),'OLD-EXACT');
 await page.getByLabel('ওয়ারেন্টি নীতি').selectOption('NEW_SALE_TERMS');
 await page.getByLabel('মূল মেমো',{exact:true}).selectOption(otherInvoice);
 assert.equal(await select.inputValue(),'');assert.equal(await page.getByLabel('Original serials').inputValue(),'');
 await select.selectOption(claim);
 await page.getByLabel('ওয়ারেন্টি নীতি').selectOption('NEW_SALE_TERMS');
 await page.getByText('গ্রাহকের সম্মতিতে বিকল্প পণ্য',{exact:false}).click();
 await page.getByLabel('নতুন পণ্য',{exact:true}).selectOption(product);
 await page.getByLabel('Replacement serials').fill('new-exact');
 await page.getByLabel('কারণ',{exact:true}).fill('Synthetic agreed replacement');
 await page.getByLabel('পণ্য হাতে পেয়েছি ও পরীক্ষা করেছি').check();
 await page.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
 await page.getByRole('region',{name:'Verified exchange quote'}).waitFor();
 assert.equal(await submit.isDisabled(),true);
 await page.getByLabel('এখন নথিভুক্ত আদায় (পয়সায়, প্রকৃত আদায়ের ভিত্তিতে)').fill('999');
 await page.getByLabel('আদায়ের মাধ্যম').selectOption('MANUAL_BANK');
 assert.equal(await submit.isDisabled(),true);
 await page.getByLabel('এখন নথিভুক্ত আদায় (পয়সায়, প্রকৃত আদায়ের ভিত্তিতে)').fill('1000');
 assert.equal(await submit.isEnabled(),true);
 await submit.click();
 await page.waitForFunction(k=>!!localStorage.getItem(k),pointer);
 await page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'}).waitFor();
 assert.equal(posts,1);
 await mount();assert.equal(posts,1);
 assert.equal(await submit.isDisabled(),true);ready=true;
 await page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'}).click();
 await page.getByRole('region',{name:'Verified serial exchange evidence'}).waitFor();
 assert.equal(posts,1);assert.ok(reads>=1);assert.equal(quotes,1);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),pointer),null);
 activeMode=true;
  await mount();
  await page.getByRole('button',{name:'অনুমোদিত ক্লেইম দেখুন'}).click();
  await select.locator('option[value="'+claim+'"]').waitFor({state:'attached'});
  await select.selectOption(claim);
  await page.getByLabel('ওয়ারেন্টি নীতি').selectOption('NEW_SALE_TERMS');
  await page.getByText('গ্রাহকের সম্মতিতে বিকল্প পণ্য',{exact:false}).click();
  await page.getByLabel('নতুন পণ্য',{exact:true}).selectOption(product);
  await page.getByLabel('Replacement serials').fill('new-exact');
  await page.getByLabel('কারণ',{exact:true}).fill('Synthetic active warranty claim');
  await page.getByLabel('পণ্য হাতে পেয়েছি ও পরীক্ষা করেছি').check();
  await page.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
  await page.getByRole('button',{name:'ACTIVE ওয়ারেন্টি Replacement Serial যাচাই'}).click();
  await page.getByText(/Approved claim ও Serial যাচাই:/).waitFor();
  await page.getByText(/মূল EMI: ACTIVE/).waitFor();
  await page.getByText(/নতুন signed reconciliation আবশ্যক/).waitFor();
  assert.equal(await submit.isDisabled(),true);assert.equal(posts,1);assert.equal(preflights,1);
  await page.getByLabel('Replacement serials').fill('changed-serial');
  assert.equal(await page.getByText(/Approved claim ও Serial যাচাই:/).count(),0);
  assert.equal(posts,1);
  await page.getByText('EMI সমন্বয় ও নতুন স্বাক্ষরিত কিস্তির শর্ত').click();
  const newAgreement=page.getByRole('group',{name:'প্রতিস্থাপন মেমোর নতুন EMI'});
  await newAgreement.getByRole('checkbox').check();
  await newAgreement.locator('input[type=date]').fill('2027-01-15');
  await newAgreement.locator('input[type=number]').fill('4');
  await newAgreement.locator('textarea').fill('Owner-approved new installment schedule');
  assert.equal(await submit.isDisabled(),true);
  await page.getByLabel('নতুন পণ্য',{exact:true}).selectOption('');
  assert.equal(await newAgreement.getByRole('checkbox').isChecked(),false);
  assert.equal(posts,1);
  console.log('WARRANTY_EXCHANGE_CHROMIUM PASS: 390px receipt recovery, ACTIVE read-only original EMI/serial preview, signed new EMI draft invalidation, zero ACTIVE POST');
}finally{await browser.close();}
