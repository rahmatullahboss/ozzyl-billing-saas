/** Browser-only checkout Hold/Recall QA against synthetic local mocked APIs. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createServer as createNetServer} from 'node:net';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';

const shopId='00000000-0000-4000-8000-000000000001';
const product={id:'00000000-0000-4000-8000-000000000002',name:'Holding Product',sku:'H001',
  barcodeCode:'H001',unitPriceMinor:25000,trackStock:true,stockOnHand:3,active:true};
const json=(status,data)=>({status,contentType:'application/json',body:JSON.stringify(data)});
async function freePort(){return await new Promise((resolve,reject)=>{const server=createNetServer();
  server.once('error',reject);server.listen(0,'127.0.0.1',()=>{
  const address=server.address();server.close(err=>err?reject(err):resolve(address.port));});});}

test('Hold and recall one draft without creating a bill or losing an unfinished current draft',async()=>{
  const webPort=await freePort(),vite=await createServer({
    configFile:join(process.cwd(),'vite.config.ts'),server:{host:'127.0.0.1',port:webPort,strictPort:true,proxy:{}}
  });
  let browser,posts=0;
  let sessionUserId='00000000-0000-4000-8000-000000000004';
  try{
    await vite.listen();
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.route('**/api/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/me')return route.fulfill(json(200,{user:{
        id:sessionUserId,name:'QA Cashier',email:'qa@example.invalid'},
        shops:[{id:shopId,name:'QA Shop',role:'CASHIER',activeUntil:'2099-01-01T00:00:00Z',
          createdAt:'2026-11-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',
          subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false}));
      if(path==='/api/shops/'+shopId+'/products')return route.fulfill(json(200,{products:[product]}));
      if(path==='/api/shops/'+shopId+'/tax-policy')return route.fulfill(json(200,{enabled:false}));
      // G12 remains A00-gated in local fallback QA; absent route is an actual HTTP 404.
      if(path==='/api/shops/'+shopId+'/held-carts')return route.fulfill(json(404,{code:'NOT_FOUND'}));
      if(path.includes('/customers'))return route.fulfill(json(200,{customers:[]}));
      if(path.endsWith('/bills')&&route.request().method()==='POST')posts++;
      return route.fulfill(json(200,{}));
    });
    await page.goto('http://127.0.0.1:'+webPort+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor({timeout:20000});
    await page.locator('.pos-product-card').first().click();
    await page.getByLabel('গ্রাহকের নাম').fill('Held Customer');
    await page.getByRole('button',{name:'বিল হোল্ড করুন (সাময়িক)'}).click();
    await page.getByText('হোল্ড করা বিল (1/৫)').waitFor();
    assert.equal(await page.getByLabel('পণ্যের নাম').inputValue(),'');
    await page.getByLabel('পণ্যের নাম').fill('Current Sale');
    await page.getByRole('button',{name:'ফিরিয়ে আনুন'}).click();
    await page.getByText(/বর্তমান বিল আগে হোল্ড করুন/).waitFor();
    assert.equal(await page.getByLabel('পণ্যের নাম').inputValue(),'Current Sale');
    await page.getByRole('button',{name:'নতুন করে শুরু'}).click();
    await page.getByRole('button',{name:'ফিরিয়ে আনুন'}).click();
    assert.equal(await page.getByLabel('পণ্যের নাম').inputValue(),'Holding Product');
    assert.equal(await page.getByLabel('গ্রাহকের নাম').inputValue(),'Held Customer');
    assert.equal(await page.locator('.pos-held-item').count(),0);
    assert.equal(posts,0,'holding a draft must never create a financial invoice');
    // A cashier handoff can happen in another tab; a new identity must not inherit held PII.
    await page.getByRole('button',{name:'বিল হোল্ড করুন (সাময়িক)'}).click();
    await page.getByText('হোল্ড করা বিল (1/৫)').waitFor();
    sessionUserId='00000000-0000-4000-8000-000000000005';
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('.pos-held-item').waitFor({state:'detached',timeout:8000});
    assert.equal(await page.getByText('Held Customer').count(),0);
    assert.equal(await page.getByLabel('গ্রাহকের নাম').inputValue(),'');
    assert.equal(posts,0,'cross-account draft clearing must never POST invoices');
  }finally{await browser?.close();await vite.close();}
});
