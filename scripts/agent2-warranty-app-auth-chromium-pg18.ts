/** Authenticated Chromium connected to REAL disposable PostgreSQL18 Fastify.
 * Called only from the original Agent2 PG18 fixture after the approved claim,
 * original signed EMI, true paid invoice and replacement GRN are prepared.
 */
import assert from 'node:assert/strict';
import type {FastifyInstance} from 'fastify';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {warrantyWitnessKeys} from '../src/commerce/exchange-g16-warranty-financial-witness.js';
export async function runG16FundedEqualAuthenticatedChromium(input:{
 app:FastifyInstance;shopId:string;ownerToken:string;claimId:string;
 replacementSerialNumber:string;replacementLocationId:string;
 originalPaidBackingMinor:string;nextMonth:string;
 cashDowngrade?:{shiftId:string;reason:string;reference:string}
}){
 const {app,shopId,ownerToken,claimId,replacementSerialNumber,replacementLocationId}=input;
 // Match the actual configured QA APP_ORIGIN; preserve CSRF Origin enforcement.
 const originalUrl=await app.listen({host:'127.0.0.1',port:5175});
 const origin=new URL(originalUrl).origin;
 const source=`import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {WarrantyExchangePanel} from './web/WarrantyExchangePanel.tsx';
 const api=async (shopId,path,method='GET',body,key)=>{
  const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/warranty/'+path,{
   method,credentials:'same-origin',
   headers:{'content-type':'application/json','x-ozzyl-client':'1',
    ...(key?{'idempotency-key':key}:{})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const json=await r.json().catch(()=>({message:'Network response could not be read'}));
  if(!r.ok)throw Object.assign(new Error(json.message||json.code||'Warranty error'),{status:r.status});
  if(method==='POST'&&path.endsWith('/exchange')){
   window.__warrantyPosted={key,body,response:json};
  }
  return json;
 };
 const claim={id:${JSON.stringify(claimId)},invoiceNumber:'ACTUAL PG18',
  productName:'Original paid-backed warranty',serialNumber:'Original delivered',
  status:'REPLACEMENT_APPROVED',serialReplacementRequired:true};
 createRoot(document.getElementById('root')).render(
  <WarrantyExchangePanel shopId=${JSON.stringify(shopId)} claim={claim}
    api={api} onComplete={()=>{window.__warrantyComplete=true}}
    language='en' onClose={()=>{}}/>);`;
 const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',
  loader:{'.css':'empty'},logLevel:'silent'});
 const browser=await chromium.launch({channel:'chrome',headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.addCookies([{name:'ozzyl_session',value:ownerToken,url:origin}]);
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  // Intercept only the HTML shell; all /api calls reach REAL Fastify/PG18.
  await page.route(origin+'/',route=>route.fulfill({
   contentType:'text/html',body:'<!doctype html><html lang="en"><body><div id="root"></div></body></html>'}));
  await page.goto(origin+'/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByLabel('Saleable location').selectOption(replacementLocationId);
  await page.getByLabel('Replacement serial / IMEI').fill(replacementSerialNumber);
  if(input.cashDowngrade)await page.getByLabel('Customer agreed to substituted / upgraded product').check();
  await page.getByRole('button',{name:'Get exact financial preview'}).click();
  await page.getByText('Original returned value').waitFor();
  await page.getByText('Original paid-backed refund entitlement').waitFor();
  await page.getByText('Internal credit applied').waitFor();
  const fin=await page.evaluate(()=>window.__warrantyPosted??null);
  assert.equal(fin,null,'Public preflight must never post');
  await page.getByLabel('Signed EMI adjustment reason').fill(
   'Owner verified original cancellation and new financing');
  if(input.cashDowngrade){
   await page.getByLabel('Exchange scenario').selectOption('DOWNGRADE');
   await page.getByLabel('Original OPEN cash shift ID').fill(input.cashDowngrade.shiftId);
   await page.getByLabel('Cash refund reason').fill(input.cashDowngrade.reason);
   await page.getByLabel('Physical disbursement reference').fill(input.cashDowngrade.reference);
  }else await page.getByLabel('First due date').fill(input.nextMonth);
  await page.getByLabel('Original return reason').fill(
   'Original paid-backed item inspected and warranty return approved');
  await page.getByLabel('Warranty resolution note').fill(
   'Owner signed an exact paid-backed replacement and delivered serial');
  const authorization=page.getByLabel(/I authorize this exact quote/);
  await authorization.check();
  const button=page.getByRole('button',{name:'Post one atomic exchange'});
  if(input.cashDowngrade){
   assert.equal(await button.isEnabled(),false,'Unconfirmed cash disbursement must not submit');
   await page.getByLabel(/I physically disbursed the exact customer cash/).check();
   // Acknowledging actual cash disbursement changes the signed terms. The
   // previous owner signoff must be invalidated, then explicitly reconfirmed.
   assert.equal(await authorization.isChecked(),false,'Cash handover changed: owner must reconfirm');
   assert.equal(await button.isEnabled(),false,'Stale owner signoff must never permit financial POST');
   await authorization.check();
  }
  assert.equal(await button.isEnabled(),true);
  await button.click();
  try{await page.getByText('Original transaction receipt').waitFor();}
  catch(e){
   console.log('AUTH_BROWSER_ALERTS '+JSON.stringify(await page.locator('[role="alert"]').allTextContents()));
   console.log('AUTH_BROWSER_TEXT '+(await page.locator('body').innerText()).slice(-3800));
   console.log('AUTH_BROWSER_POST_STATE '+JSON.stringify(await page.evaluate(()=>({
    posted:window.__warrantyPosted,complete:window.__warrantyComplete
   }))));
   throw e;
  }
  const posted=await page.evaluate(()=>({
   post:window.__warrantyPosted,completed:window.__warrantyComplete
  }));
  assert.equal(posted.completed,true,'React must confirm after real server commit');
  assert.equal(posted.post?.response?.committed,true,'Server committed receipt required');
  assert.equal(posted.post.body.scenario,input.cashDowngrade?'DOWNGRADE':'EQUAL');
  assert.equal(posted.post.body.expectedFinancialPosition.refundablePaidBackingMinor,
   input.originalPaidBackingMinor);
  assert.deepEqual(Object.keys(posted.post.body.expectedFinancialPosition).sort(),
   [...warrantyWitnessKeys].sort());
  const result=posted.post.response.receipt;
  assert.equal(result.requestKey,posted.post.key);
  assert.equal(result.claimId,claimId);
  assert.equal(result.physicalRefundMinor,input.cashDowngrade?'500':'0');
  assert.equal(result.internalCreditMinor,input.cashDowngrade?'1500':input.originalPaidBackingMinor);
  if(input.cashDowngrade){
   assert.equal(result.replacementRemainingDueMinor,'0');
   assert.ok(result.physicalCashPayoutId);
   assert.equal(posted.post.body.cashPayout.cashShiftId,input.cashDowngrade.shiftId);
   assert.equal(posted.post.body.cashPayout.ownerConfirmedPhysicallyDisbursed,true);
  }
  assert.equal(result.originalRemainingDueMinor,'0');
  await context.close();
  console.log((input.cashDowngrade?'AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS':'AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_EQUAL_COMMIT_PASS')+' '+JSON.stringify({
   claimId,originalInvoiceId:result.originalInvoiceId,
   replacementInvoiceId:result.replacementInvoiceId,
   originalReturnId:result.originalReturnId,amountMinor:result.internalCreditMinor
  }));
  return {receipt:result,requestKey:posted.post.key,requestBody:posted.post.body};
 }finally{await browser.close();}
}
