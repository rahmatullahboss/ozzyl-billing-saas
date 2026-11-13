/**
 * Agent 13 F6 browser contract — no live DB, money, device or external API.
 *
 * Mock the case where the server committed the invoice but the original HTTP
 * acknowledgement was lost, and a retry reuses the SAME idempotency key and
 * canonical body. This tests cashier UI and request identity, not real PG WAL.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createServer as createNetServer} from 'node:net';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';

const shopId='00000000-0000-4000-8000-000000000001';
const userId='00000000-0000-4000-8000-000000000002';
const billId='00000000-0000-4000-8000-000000000003';
const json=(status,data)=>({status,contentType:'application/json',body:JSON.stringify(data)});

async function freePort(){return new Promise((resolve,reject)=>{
  const s=createNetServer();s.once('error',reject);
  s.listen(0,'127.0.0.1',()=>{const address=s.address();
    s.close(err=>err?reject(err):resolve(address.port));
  });
});}

for (const failureMode of ['AMBIGUOUS_HTTP_409','HTTP_TRANSPORT_DROP']) {
test('F6 cashier preserves exact POST identity after '+failureMode, {timeout:75000},async()=>{
  const webPort=await freePort();
  const vite=await createServer({
    configFile:join(process.cwd(),'vite.config.ts'),
    server:{host:'127.0.0.1',port:webPort,strictPort:true,proxy:{}}
  });
  let browser;
  let firstPost=null;
  let attempts=0,physicalInvoices=0;
  try{
    await vite.listen();
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    await page.route('**/api/**',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname;
      if(path==='/api/me')return route.fulfill(json(200,{
        user:{id:userId,name:'F6 Cashier',email:'f6@example.invalid'},
        shops:[{id:shopId,name:'F6 QA Shop',role:'CASHIER',
          activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-11-01T00:00:00Z',
          trialDaysGranted:15,subscriptionMode:'ONGOING',
          subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
        isPlatformAdmin:false
      }));
      if(path==='/api/shops/'+shopId+'/products')
        return route.fulfill(json(200,{products:[]}));
      if(path==='/api/shops/'+shopId+'/tax-policy')
        return route.fulfill(json(200,{enabled:false}));
      if(path.includes('/customers'))
        return route.fulfill(json(200,{customers:[]}));
      if(path==='/api/shops/'+shopId+'/bills' && req.method()==='POST'){
        attempts++;
        const payload=req.postData()??'',key=req.headers()['idempotency-key'];
        assert.ok(typeof key==='string' && key.length>=16,'POST requires idempotency key');
        if(!firstPost){
          firstPost={payload,key};
          physicalInvoices++;
          if(failureMode==='HTTP_TRANSPORT_DROP')return route.abort('failed');
          return route.fulfill(json(409,{code:'DB_COMMIT_OUTCOME_UNKNOWN',
            message:'লেনদেন সম্পন্ন হয়েছে কি না নিশ্চিত নয়। আগের বিল যাচাই করুন; নতুন করে জমা দেবেন না।'}));
        }
        assert.equal(key,firstPost.key,'same-key replay mandatory');
        assert.equal(payload,firstPost.payload,'request hash payload must be byte-identical');
        return route.fulfill(json(200,{
          id:billId,number:'000001',status:'POSTED',totalMinor:2000,
          paidMinor:2000,issuedAt:'2026-11-11T13:00:00Z',replayed:true
        }));
      }
      if(path==='/api/shops/'+shopId+'/bills/'+billId+'/receipt')
        return route.fulfill(json(503,{code:'RECEIPT_TEMP_UNAVAILABLE',
          message:'Synthetic receipt unavailable'}));
      return route.fulfill(json(200,{}));
    });

    await page.goto('http://127.0.0.1:'+webPort+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor({timeout:20000});
    await page.getByLabel('পণ্যের নাম').fill('Synthetic F6 Item');
    await page.getByLabel('পরিমাণ').fill('1');
    await page.getByLabel('দাম').fill('20');
    await page.getByLabel('গ্রাহকের নাম').fill('F6 QA Customer');
    await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');

    await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
    if(failureMode==='HTTP_TRANSPORT_DROP')
      await page.getByText(/Failed to fetch|NetworkError|Load failed|সংযোগ/).waitFor({timeout:12000});
    else await page.getByText(/আগের বিল যাচাই করুন/).waitFor({timeout:12000});
    assert.equal(attempts,1);
    assert.equal(physicalInvoices,1);
    assert.equal(await page.getByLabel('পণ্যের নাম').inputValue(),'Synthetic F6 Item',
      'ambiguous COMMIT must freeze the original cart and payload');
    assert.equal(await page.getByLabel('পণ্যের নাম').isDisabled(),true);
    const retry=page.getByRole('button',{name:/আগের বিল রিট্রাই করুন|Retry previous bill/i}).first();
    await retry.waitFor({timeout:6000});
    await retry.click();

    // This mock intentionally simulates a single DB commit despite two HTTP
    // attempts; the assertions prove exact-key/body replay, NOT real PG.
    assert.equal(attempts,2);
    assert.equal(physicalInvoices,1);
    const acknowledged=page.getByRole('button',{name:/বিল .*সেভ|saved bill/i}).first();
    await acknowledged.waitFor({timeout:12000});
    assert.equal(await acknowledged.isDisabled(),true,
      'committed UI must not allow a third financial POST');
  }finally{await browser?.close();await vite.close();}
});
}
