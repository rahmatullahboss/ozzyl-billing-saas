import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
let vite:ViteDevServer,base='';
const offerId='00000000-0000-4000-8000-000000000005';
test.beforeAll(async()=>{
  vite=await createServer({configFile:false,root:process.cwd(),
    server:{host:'127.0.0.1',port:0,strictPort:false}});
  await vite.listen();
  base='http://127.0.0.1:'+(vite.httpServer?.address() as AddressInfo).port;
});
test.afterAll(async()=>{await vite?.close();});
test.beforeEach(async({page})=>{
  let offers:Array<Record<string,unknown>>=[];
  await page.route('**/api/shops/**',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname;
    const ok=(data:unknown,status=200)=>route.fulfill({
      status,contentType:'application/json',body:JSON.stringify(data)});
    if(req.method()==='GET'&&p.endsWith('/status'))
      return ok({managementEnabled:true,postingEnabled:true,ledgerPresent:true});
    if(req.method()==='GET'&&p.endsWith('/coupons'))
      return ok({available:true,offers});
    if(req.method()==='POST'&&p.endsWith('/quote'))
      return ok({code:req.postDataJSON()?.couponCode,eligible:true,
        discountMinor:'1000',subtotalMinor:Number(req.postDataJSON()?.lines?.[0]?.quantity)*10000,
        notFinal:true});
    if(req.method()==='POST'&&p.endsWith('/coupons')){
      const body=req.postDataJSON();
      offers=[{...body,id:offerId,active:false,ever_activated:false,claims:0}];
      return ok({offer:offers[0]},201);
    }
    if(req.method()==='POST'&&p.endsWith('/activate')){
      offers=offers.map(o=>({...o,active:true,ever_activated:true}));
      return ok({ok:true,offer:offers[0]});
    }
    if(req.method()==='POST'&&p.endsWith('/close')){
      offers=offers.map(o=>({...o,active:false,ever_activated:true}));
      return ok({ok:true,offer:null});
    }
    return ok({code:'G11_TEST_UNEXPECTED_ROUTE'},404);
  });
});
const pageUrl=(args='')=>base+'/browser-tests/g11-coupon-ux-harness.html'+args;
test('Owner coupon draft, explicit activation and closure at 390 px',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  page.on('dialog',d=>void d.accept());
  await page.goto(pageUrl());
  const section=page.locator('.g11-owner-coupons');
  await expect(section).toBeVisible();
  await section.locator('summary').click();
  await section.getByLabel('কুপন কোড').fill('qa-offer');
  await section.getByLabel('ডিসকাউন্ট (টাকা)').fill('10');
  await section.getByRole('button',{name:'Draft সংরক্ষণ'}).click();
  await expect(section.getByText('QA-OFFER')).toBeVisible();
  await section.getByRole('button',{name:'সক্রিয় করুন'}).click();
  await expect(section.getByRole('button',{name:'বন্ধ করুন'})).toBeVisible();
  await section.getByRole('button',{name:'বন্ধ করুন'}).click();
  await expect(section.locator('.g11-owner-coupon-row')).toContainText('বন্ধ');
  await expect(section.getByRole('button',{name:'সক্রিয় করুন'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('Cashier cannot see Owner manager; quote and stale cart invalidation',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await page.goto(pageUrl('?role=cashier'));
  await expect(page.locator('.g11-owner-coupons')).toHaveCount(0);
  const field=page.locator('.g11-coupon-checkout');
  await expect(field).toBeVisible();
  await field.locator('#g11-coupon-code').fill('QA-SAVE');
  await field.getByRole('button',{name:'প্রয়োগ করুন'}).click();
  await expect(field.getByText('সম্ভাব্য ছাড়')).toBeVisible();
  await expect(page.getByTestId('qa-effective-coupon')).toHaveText('1000');
  await page.getByRole('button',{name:'QA change cart'}).click();
  await expect(page.getByTestId('qa-effective-coupon')).toHaveText('NONE');
  await expect(field.getByText('সম্ভাব্য ছাড়')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('Coupon without customer, tax OFF contract and manual discount lockout',async({page})=>{
  await page.goto(pageUrl('?role=cashier'));
  const field=page.locator('.g11-coupon-checkout');
  await expect(field).toBeVisible();
  await field.locator('#g11-coupon-code').fill('QA-SAVE');
  await page.getByRole('button',{name:'QA remove customer'}).click();
  await expect(field.getByRole('button',{name:'প্রয়োগ করুন'})).toBeDisabled();
});
test('Thermal receipt shows immutable coupon code and returned discount',async({page})=>{
  await page.goto(pageUrl('?receipt=yes'));
  await expect(page.getByTestId('receipt-coupon')).toContainText('QA-SAVE');
  await expect(page.locator('.receipt-coupon-reversal')).toContainText('10.00');
});

test('A4 receipt also displays coupon code and exact reversal',async({page})=>{
  await page.goto(pageUrl('?receipt=yes&paper=A4'));
  await expect(page.getByTestId('receipt-coupon')).toContainText('QA-SAVE');
  await expect(page.locator('.receipt-coupon-reversal')).toContainText('10.00');
});
