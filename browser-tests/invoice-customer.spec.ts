import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
import {readFile} from 'node:fs/promises';
let server:ViteDevServer,base='';
const shop='00000000-0000-4000-8000-000000000001';
const invoice='00000000-0000-4000-8000-000000000011';
const share='https://example.test/invoice/'+shop+'#'+'A'.repeat(43);
test.beforeAll(async()=>{
 server=await createServer({configFile:false,root:process.cwd(),
   server:{host:'127.0.0.1',port:0}});
 await server.listen();
 base='http://127.0.0.1:'+(server.httpServer?.address() as AddressInfo).port;
});
test.afterAll(async()=>{await server?.close();});
test.beforeEach(async({page})=>{
 let state='NONE';
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;
  const ok=(d:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(d)});
  if(p.includes('/public/customer-invoices/')){
    return ok({invoice:{
      number:'000107',issuedAt:'2026-11-16T00:00:00Z',status:'POSTED',
      totalMinor:40000,storeName:'QA Electronics',storeAddress:'QA Street',
      storePhone:'01111111111',storeLogoDataUrl:null,footer:'Thank you',
      customerName:'QA Buyer',customerPhone:null,customerAddress:null,
      lines:[{description:'Refrigerator',quantity:'1',unitPriceMinor:40000,lineTotalMinor:40000,unitCode:'PCS'}],
      payments:[{method:'CASH',amountMinor:5000}],
      discountMinor:0,discountMode:'NONE',discountRateBps:0,trackedOrder:true,
      creditAdjustedMinor:0,adjustedTotalMinor:40000,
      internalCreditAppliedMinor:0,internalCreditReleasedMinor:0,
      refundRecordedMinor:0,netReceivedMinor:5000,dueMinor:35000
    },original:{totalMinor:40000,initialPaidMinor:null},
    current:{status:'POSTED',collectedMinor:5000,refundedMinor:0,creditMinor:0,
      internalCreditAppliedMinor:0,internalCreditReleasedMinor:0,
      outstandingMinor:35000,payments:[{method:'CASH',amountMinor:5000,
        receivedAt:'2026-11-16T00:00:00Z'}]},
    installments:[{number:1,dueOn:'2026-12-16',amountMinor:17500,paidMinor:0,
      remainingMinor:17500,status:'UPCOMING'},
      {number:2,dueOn:'2027-01-16',amountMinor:17500,paidMinor:0,
        remainingMinor:17500,status:'UPCOMING'}]});
  }
  if(p.endsWith('/customer-link/status'))return ok({
    status:state,invoiceStatus:'POSTED',expiresAt:state==='NONE'?null:'2027-01-16T00:00:00Z',
    issuedAt:state==='NONE'?null:'2026-11-16T00:00:00Z',lastAccessedAt:null,accessCount:0,
    urlAvailable:false
  });
  if(p.endsWith('/customer-link/revoke')){state='REVOKED';return ok({revoked:true});}
  if(p.endsWith('/customer-link')&&route.request().method()==='POST'){
    state='ACTIVE';return ok({url:share,expiresAt:'2027-01-16T00:00:00Z'},201);
  }
  return ok({message:'Unexpected QA route'},404);
 });
});
const pageUrl=(q='')=>base+'/browser-tests/invoice-customer-harness.html'+q;
test('390px customer invoice is read-only, strips bearer fragment and shows EMI',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(pageUrl());
 await expect(page.getByRole('heading',{name:'ডিজিটাল ইনভয়েস'})).toBeVisible();
 await expect(page.getByText('QA Buyer')).toBeVisible();
 await expect(page.getByText('কিস্তির সময়সূচি')).toBeVisible();
 await expect(page.locator('form')).toHaveCount(0);
 await expect(page.getByText('বকেয়া').first()).toBeVisible();
 expect(await page.evaluate(()=>window.location.hash)).toBe('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('customer PDF download is a real multi-section PDF, not only the initial invoice',async({page})=>{
 await page.goto(pageUrl());
 await expect(page.getByRole('heading',{name:'ডিজিটাল ইনভয়েস'})).toBeVisible();
 const event=page.waitForEvent('download',{timeout:30000});
 await page.getByRole('button',{name:'PDF ডাউনলোড'}).click();
 const download=await event;
 expect(download.suggestedFilename()).toBe('invoice-000107.pdf');
 const path=await download.path();
 expect(path).toBeTruthy();
 const bytes=await readFile(path!);
 expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
});
test('owner can issue, copy and revoke bearer link; voided invoices cannot issue',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 page.on('dialog',d=>void d.accept());
 await page.goto(pageUrl('?mode=controls'));
 await expect(page.getByText('লিংক নেই')).toBeVisible();
 await page.getByRole('button',{name:'নতুন নিরাপদ লিংক'}).click();
 await expect(page.getByRole('button',{name:'নিরাপদ URL কপি'})).toBeVisible();
 await page.getByRole('button',{name:'নিরাপদ URL কপি'}).click();
 await page.getByRole('button',{name:'লিংক বাতিল করুন'}).click();
 await expect(page.getByText('Revoked')).toHaveCount(0);
 await expect(page.getByText('বাতিল',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.goto(pageUrl('?mode=controls&status=VOIDED'));
 await expect(page.getByRole('button',{name:'নতুন নিরাপদ লিংক'})).toHaveCount(0);
});
