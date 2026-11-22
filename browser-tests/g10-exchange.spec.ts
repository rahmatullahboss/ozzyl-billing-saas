import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
let vite:ViteDevServer,base='';
test.beforeAll(async()=>{
  vite=await createServer({configFile:false,root:process.cwd(),
    server:{host:'127.0.0.1',port:0}});
  await vite.listen();
  base='http://127.0.0.1:'+(vite.httpServer?.address() as AddressInfo).port;
});
test.afterAll(async()=>{await vite?.close();});
const url=(q='')=>base+'/browser-tests/g10-exchange-harness.html'+q;
async function form(page:import('@playwright/test').Page){
  const x=page.locator('.g10-exchange-workspace');
  await x.getByLabel('মূল মেমো').selectOption('00000000-0000-4000-8000-000000000002');
  await x.getByLabel('ফেরত দেওয়া পণ্য').selectOption('00000000-0000-4000-8000-000000000003');
  await x.locator('select').nth(2).selectOption('00000000-0000-4000-8000-000000000004');
  await x.getByLabel('কারণ').fill('Physically inspected return');
  await x.getByLabel('পণ্য হাতে পেয়েছি ও পরীক্ষা করেছি').check();
  await x.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
  await expect(x.getByRole('region',{name:'Verified exchange quote'})).toBeVisible();
  return x;
}
test('Exact pack scan invalidates advisory quote and never enables legacy exchange POST',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let posts=0;await page.route('**/api/shops/**',route=>{if(route.request().method()==='POST')posts++;return route.fulfill({status:404,body:'{}'});});
  await page.goto(url('?enabled=1&pack=1'));
  const x=await form(page);
  await expect(x.getByText('প্রতিটি actual pack ID', {exact:false})).toBeVisible();
  await x.getByLabel('Original physical pack IDs').fill('00000000-0000-4000-8000-000000000020');
  await expect(x.getByRole('region',{name:'Verified exchange quote'})).toHaveCount(0);
  // The details panel remains user-openable after invalidating the quote.
  if(!await x.getByLabel('Replacement physical pack IDs').isVisible())await x.locator('summary').filter({hasText:'Sealed Box'}).click();
  await x.getByLabel('Replacement physical pack IDs').fill('00000000-0000-4000-8000-000000000021');
  await x.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
  await expect(x.getByText('নির্বাচিত exact pack প্রমাণ', {exact:false})).toBeVisible();
  await x.locator('summary').filter({hasText:'নতুন প্যাকের তালিকা'}).click();
  const panel=x.locator('details').filter({has:page.locator('summary').filter({hasText:'নতুন প্যাকের তালিকা'})});
  await panel.getByRole('button',{name:'পরবর্তী পাতা'}).click();
  await expect(x.locator('summary').filter({hasText:'নতুন প্যাকের তালিকা'})).toContainText('1/3');
  await x.locator('summary').filter({hasText:'নতুন প্যাকের তালিকা'}).click();
  await expect(panel.getByText('00000000-0000-4000-8000-000000000022',{exact:true})).toBeVisible();
  await expect(x.getByLabel('Replacement physical pack IDs')).toHaveValue('00000000-0000-4000-8000-000000000021');
  await panel.getByRole('button',{name:'প্রথম পাতা'}).click();
  await expect(x.locator('summary').filter({hasText:'নতুন প্যাকের তালিকা'})).toContainText('2/3');
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeDisabled();
  expect(posts).toBe(0);
});
test('Owner on 390px Web/Android shared UI: gated until enabled, no financial POST',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let posts=0;
  await page.route('**/api/shops/**',route=>{
    if(route.request().method()==='POST')posts++;
    return route.fulfill({status:404,body:'{}'});
  });
  await page.goto(url());
  const x=await form(page);
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeDisabled();
  await expect(x.getByText('G10 চালু হয়নি', {exact:false})).toBeVisible();
  expect(posts).toBe(0);
});
test('Cashier on 320px can prepare owner handoff but never POST',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await page.goto(url('?cashier=1&enabled=1'));
  const x=await form(page);
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toHaveCount(0);
  await x.getByRole('button',{name:'মালিকের রিভিউয়ের জন্য অনুরোধ প্রস্তুত'}).click();
  await expect(page.getByTestId('cashier-handoff')).toHaveText('PREPARED');
});
test('Owner upgrade: exact quote + recorded collection, one POST and single receipt',async({page})=>{
  await page.goto(url('?enabled=1'));
  const requests:string[]=[];
  await page.route('**/api/shops/**',route=>{
    requests.push(route.request().method());
    return route.fulfill({status:201,contentType:'application/json',
      body:JSON.stringify({originalInvoiceId:'o',replacementInvoiceId:'r',
        internalCreditAppliedMinor:'5000',recordedOnly:true,
        externalReversalExecuted:false,replayed:false})});
  });
  const x=await form(page);
  await x.getByLabel('এখন নথিভুক্ত আদায়', {exact:false}).fill('1000');
  await x.getByLabel('আদায়ের মাধ্যম').selectOption('MANUAL_MOBILE');
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeEnabled();
  await x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'}).click();
  await expect(x.getByText('সার্ভার নিশ্চিত করেছে', {exact:false})).toBeVisible();
  expect(requests).toEqual(['POST']);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(
    key=>key.startsWith('ozzyl.g10.pending-receipt.v1')).length)).toBe(0);
});
test('Owner downgrade remains blocked without real split refund writer',async({page})=>{
  await page.goto(url('?enabled=1&downgrade=1'));
  const x=await form(page);
  await expect(x.getByText('আলাদা refund evidence writer অনুমোদিত নয়',{exact:false})).toBeVisible();
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeDisabled();
});
test('Lost commit ACK: one POST, read-only GET, never duplicate exchange',async({page})=>{
  await page.goto(url('?enabled=1'));
  const requests:string[]=[];
  await page.route('**/api/shops/**',route=>{
    requests.push(route.request().method());
    if(route.request().method()==='POST')return route.abort('failed');
    return route.fulfill({status:404,contentType:'application/json',body:'{"committed":false}'});
  });
  const x=await form(page);
  await x.getByLabel('এখন নথিভুক্ত আদায়',{exact:false}).fill('1000');
  await x.getByLabel('আদায়ের মাধ্যম').selectOption('MANUAL_MOBILE');
  await x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'}).click();
  await expect(x.getByText('পোস্টের ফল নিশ্চিত নয়',{exact:false})).toBeVisible();
  await x.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'}).click();
  expect(requests).toEqual(['POST','GET','GET']);
});

test('Lost ACK recovery survives reload and remains isolated across logged-in users',async({page})=>{
  await page.goto(url('?enabled=1'));
  const methods:string[]=[];
  await page.route('**/api/shops/**',route=>{
    methods.push(route.request().method());
    if(route.request().method()==='POST')return route.abort('failed');
    return route.fulfill({status:404,contentType:'application/json',
      body:'{"committed":false}'});
  });
  const x=await form(page);
  await x.getByLabel('এখন নথিভুক্ত আদায়',{exact:false}).fill('1000');
  await x.getByLabel('আদায়ের মাধ্যম').selectOption('MANUAL_MOBILE');
  await x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'}).click();
  await expect(x.getByText('পোস্টের ফল নিশ্চিত নয়',{exact:false})).toBeVisible();
  const before=await page.evaluate(()=>Object.keys(localStorage).filter(
    key=>key.startsWith('ozzyl.g10.pending-receipt.v1')));
  expect(before).toHaveLength(1);
  await page.reload();
  await expect(page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'})).toBeVisible();
  await expect(page.getByRole('button',{name:'মূল্য ও স্টক যাচাই'})).toBeDisabled();
  expect(methods).toEqual(['POST','GET']);
  await page.goto(url('?enabled=1&otheruser=1'));
  await expect(page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'})).toHaveCount(0);
  await page.goto(url('?enabled=1'));
  await expect(page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'})).toBeVisible();
  await page.getByRole('button',{name:'শুধু পূর্ববর্তী রসিদ যাচাই করুন'}).click();
  expect(methods).toEqual(['POST','GET','GET']);
});
test('Storage blocked: no exchange POST and clear fail-closed warning',async({page})=>{
  await page.addInitScript(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('ozzyl.g10.pending-receipt.v1'))
        throw new DOMException('Storage rejected','QuotaExceededError');
      return original.call(this,key,value);
    };
  });
  let posts=0;
  await page.route('**/api/shops/**',route=>{
    if(route.request().method()==='POST')posts++;
    return route.fulfill({status:404,body:'{}'});
  });
  await page.goto(url('?enabled=1'));
  const x=await form(page);
  await x.getByLabel('এখন নথিভুক্ত আদায়',{exact:false}).fill('1000');
  await x.getByLabel('আদায়ের মাধ্যম').selectOption('MANUAL_MOBILE');
  await x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'}).click();
  await expect(x.getByText('G10_RECOVERY_WRITE_FAILED')).toBeVisible();
  expect(posts).toBe(0);
});

test('Owner permission revoke during delayed quote cannot leak an old quote or submit',async({page})=>{
  await page.goto(url('?enabled=1&slowQuote=1'));
  const x=page.locator('.g10-exchange-workspace');
  await x.getByLabel('মূল মেমো').selectOption('00000000-0000-4000-8000-000000000002');
  await x.getByLabel('ফেরত দেওয়া পণ্য').selectOption('00000000-0000-4000-8000-000000000003');
  await x.locator('select').nth(2).selectOption('00000000-0000-4000-8000-000000000004');
  await x.getByLabel('কারণ').fill('Physically inspected return');
  await x.getByLabel('পণ্য হাতে পেয়েছি ও পরীক্ষা করেছি').check();
  await x.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
  await page.getByRole('button',{name:'QA revoke owner'}).click();
  await expect(x.getByText('ক্যাশিয়ার অনুরোধ প্রস্তুত করতে পারবেন',{exact:false})).toBeVisible();
  await page.waitForTimeout(550);
  await expect(x.getByRole('region',{name:'Verified exchange quote'})).toHaveCount(0);
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toHaveCount(0);
});

test('MUS Box/Pack/Carton quote changes invalidate price and never POST without A00 writer',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const methods:string[]=[];
  await page.route('**/api/shops/**',route=>{
    methods.push(route.request().method());
    return route.fulfill({status:404,body:'{}'});
  });
  await page.goto(url('?enabled=1'));
  const x=await form(page);
  for(const selected of [['BOX','00000000-0000-4000-8000-000000000010'],
     ['PACK','00000000-0000-4000-8000-000000000012'],
     ['CARTON','00000000-0000-4000-8000-000000000011']].map(x=>x[1])){
    await x.getByLabel('বিক্রয় ইউনিট (Piece / Pack / Box / Carton)').selectOption(selected);
    await expect(x.getByRole('region',{name:'Verified exchange quote'})).toHaveCount(0);
    await x.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
    await expect(x.getByText('MUS/ছোট-মূল্যের replacement quotation',{exact:false})).toBeVisible();
    await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeDisabled();
  }
  expect(methods).toEqual([]);
});

test('Owner retrieves cashier handoff, pre-fills safely, and must fetch a fresh quote',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/exchanges/handoffs',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({requests:[{
      requestId:'00000000-0000-4000-8000-000000000099',
      cashierUserId:'00000000-0000-4000-8000-000000000008',
      originalInvoiceId:'00000000-0000-4000-8000-000000000002',
      submittedAt:'2026-11-16T03:00:00Z',
      payload:{
        originalInvoiceId:'00000000-0000-4000-8000-000000000002',
        originalInvoiceLineId:'00000000-0000-4000-8000-000000000003',
        returnedQuantity:'1',
        replacementProductId:'00000000-0000-4000-8000-000000000004',
        replacementQuantity:'1',reason:'Inspection completed',
        returnRestockable:true,originalReturnInspected:true
      },
      approvalGranted:false,requiresFreshOwnerQuote:true
    }]})
  }));
  await page.goto(url('?enabled=1'));
  const x=page.locator('.g10-exchange-workspace');
  await x.getByRole('button',{name:'ক্যাশিয়ারদের রিভিউ অনুরোধ দেখুন'}).click();
  await expect(x.getByRole('region',{name:'Cashier exchange requests'})).toBeVisible();
  await x.getByRole('button',{name:'ফর্মে আনুন এবং নতুন করে যাচাই করুন'}).click();
  await expect(x.getByLabel('মূল মেমো')).toHaveValue('00000000-0000-4000-8000-000000000002');
  await expect(x.getByRole('region',{name:'Verified exchange quote'})).toHaveCount(0);
  await expect(x.getByRole('button',{name:'যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন'})).toBeDisabled();
  await x.getByRole('button',{name:'মূল্য ও স্টক যাচাই'}).click();
  await expect(x.getByRole('region',{name:'Verified exchange quote'})).toBeVisible();
});
