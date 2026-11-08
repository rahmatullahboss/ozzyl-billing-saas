/**
 * Synthetic browser regression: runs only against an isolated local Vite server.
 * No production API, database, merchant accounts, or side effects.
 * Run from this repository root: node --test scripts/verify-pos-wave1-mocked-browser.mjs
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createServer as createNodeServer} from 'node:net';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';

const shopId='00000000-0000-4000-8000-000000000001';
const product={id:'00000000-0000-4000-8000-000000000002',name:'QA পণ্য',sku:'Q-001',barcodeCode:'QA001',unitPriceMinor:50000,trackStock:true,stockOnHand:2,active:true};
const invoiceId='00000000-0000-4000-8000-000000000003';
const receipt={
  id:invoiceId,number:'QA-001',status:'POSTED',totalMinor:100000,issuedAt:new Date().toISOString(),
  storeName:'QA Store',storeAddress:'QA only',storePhone:'01234567891',storeLogoDataUrl:null,
  footer:'ধন্যবাদ',defaultPaper:'POS80',defaultTemplate:'pos80_classic',
  lines:[{description:'QA পণ্য',quantity:'2',unitPriceMinor:50000,lineTotalMinor:100000}],
  payments:[{method:'CASH',amountMinor:100000}]
};
const data=(status,body)=>({status,contentType:'application/json',body:JSON.stringify(body)});
function availablePort(){return new Promise((resolve,reject)=>{const srv=createNodeServer();srv.once('error',reject);srv.listen(0,'127.0.0.1',()=>{const address=srv.address();srv.close(err=>err?reject(err):resolve(address.port));});});}

test('two scans allowed, third blocked; receipt GET retry never re-POSTs acknowledged invoice',async()=>{
  const webPort=await availablePort();
  const vite=await createServer({
    configFile:join(process.cwd(),'vite.config.ts'),
    server:{port:webPort,strictPort:true,host:'127.0.0.1',proxy:{}}
  });
  let browser;
  let postCount=0,receiptGets=0;
  const pageErrors=[];
  try{
    await vite.listen();
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.route('**/api/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(path==='/api/me')return route.fulfill(data(200,{
        user:{id:'00000000-0000-4000-8000-000000000004',name:'QA Owner',email:'owner@example.invalid'},
        shops:[{id:shopId,name:'QA Store',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',
          createdAt:'2026-11-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',
          subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
        isPlatformAdmin:false
      }));
      if(path==='/api/shops/'+shopId+'/products')return route.fulfill(data(200,{products:[product]}));
      if(path==='/api/shops/'+shopId+'/tax-policy')return route.fulfill(data(200,{enabled:false}));
      if(path.includes('/customers'))return route.fulfill(data(200,{customers:[]}));
      if(path==='/api/shops/'+shopId+'/products/scan/QA001')return route.fulfill(data(200,{product}));
      if(path==='/api/shops/'+shopId+'/bills'&&request.method()==='POST'){
        postCount++;
        return route.fulfill(data(201,{id:receipt.id,number:receipt.number,status:'POSTED',totalMinor:receipt.totalMinor,issuedAt:receipt.issuedAt}));
      }
      if(path==='/api/shops/'+shopId+'/bills/'+receipt.id+'/receipt'){
        receiptGets++;
        if(receiptGets===1)return route.fulfill(data(503,{message:'temporary synthetic receipt error'}));
        return route.fulfill(data(200,receipt));
      }
      return route.fulfill(data(200,{}));
    });
    await page.goto('http://127.0.0.1:'+webPort+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor({timeout:20000});
    for(let i=0;i<3;i++){
      await page.getByLabel('বারকোড স্ক্যান').fill('QA001');
      await page.locator('.pos-barcode-box button').click();
      if(i<2){
        await page.locator('.pos-quantity input').first().waitFor();
        await page.waitForFunction(n=>document.querySelector('.pos-quantity input')?.value===String(n),i+1);
      }
    }
    assert.equal(await page.locator('.pos-quantity input').first().inputValue(),'2');
    await page.getByText(/পর্যাপ্ত স্টক নেই/).first().waitFor();
    await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
    await page.getByLabel('গ্রাহকের নাম').fill('QA Customer');
    await page.locator('.pos-checkout-button').click();
    await page.getByRole('button',{name:'রসিদ আবার খুলুন'}).waitFor({timeout:15000});
    assert.equal(postCount,1,'invoice must be committed once');
    assert.equal(receiptGets,1,'first receipt lookup fails independently');
    await page.getByRole('button',{name:'রসিদ আবার খুলুন'}).click();
    await page.getByRole('dialog',{name:'রসিদ'}).waitFor({timeout:12000});
    assert.equal(postCount,1,'receipt recovery is GET only; no second checkout');
    assert.equal(receiptGets,2,'receipt retry fetched same committed invoice');
    assert.deepEqual(pageErrors,[]);
  }finally{
    await browser?.close();
    await vite.close();
  }
});

test('unknown invoice POST response retries original idempotency key, never claims a confirmed bill',async()=>{
  const webPort=await availablePort();
  const vite=await createServer({
    configFile:join(process.cwd(),'vite.config.ts'),
    server:{port:webPort,strictPort:true,host:'127.0.0.1',proxy:{}}
  });
  let browser;
  const keys=[];
  const pageErrors=[];
  try{
    await vite.listen();
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.route('**/api/**',async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(path==='/api/me')return route.fulfill(data(200,{
        user:{id:'00000000-0000-4000-8000-000000000004',name:'QA Cashier',email:'cashier@example.invalid'},
        shops:[{id:shopId,name:'QA Store',role:'CASHIER',activeUntil:'2099-01-01T00:00:00Z',
          createdAt:'2026-11-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',
          subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
        isPlatformAdmin:false
      }));
      if(path==='/api/shops/'+shopId+'/products')return route.fulfill(data(200,{products:[]}));
      if(path==='/api/shops/'+shopId+'/tax-policy')return route.fulfill(data(200,{enabled:false}));
      if(path.includes('/customers'))return route.fulfill(data(200,{customers:[]}));
      if(path==='/api/shops/'+shopId+'/bills'&&request.method()==='POST'){
        keys.push(request.headers()['idempotency-key']);
        if(keys.length===1)return route.fulfill(data(503,{code:'UNKNOWN_COMMIT',message:'Synthetic lost acknowledgement'}));
        return route.fulfill(data(201,{
          id:receipt.id,number:receipt.number,status:'POSTED',totalMinor:50000,issuedAt:receipt.issuedAt
        }));
      }
      if(path==='/api/shops/'+shopId+'/bills/'+receipt.id+'/receipt')
        return route.fulfill(data(200,receipt));
      return route.fulfill(data(200,{}));
    });
    await page.goto('http://127.0.0.1:'+webPort+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor({timeout:20000});
    await page.getByLabel('পণ্যের নাম').fill('Test Sale');
    await page.getByLabel('দাম').fill('500.00');
    await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
    await page.getByLabel('গ্রাহকের নাম').fill('QA Buyer');
    await page.locator('.pos-mobile-confirm').click();
    await page.getByRole('button',{name:'আগের বিল রিট্রাই করুন'}).waitFor({timeout:10000});
    assert.equal(await page.getByRole('button',{name:'নতুন করে শুরু'}).isDisabled(),true,'unknown POST must not be discarded by New Bill');
    assert.equal(keys.length,1);
    assert.equal(await page.getByText('বিল #QA-001 সংরক্ষিত।').count(),0);
    await page.locator('.pos-mobile-confirm').click();
    await page.getByRole('dialog',{name:'রসিদ'}).waitFor({timeout:12000});
    assert.equal(keys.length,2);
    assert.ok(keys[0]&&keys[0]===keys[1],'retry must preserve the original idempotency key');
    assert.deepEqual(pageErrors,[]);
  }finally{
    await browser?.close();
    await vite.close();
  }
});
