import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createDisposableOwnerBrowserSession,createDisposableAccessTestSessions} from './helpers/disposable-owner-session.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('Owner can open, reconcile and close cash shift without counting manual bank sale',async({page})=>{
  // Auth064 public signup remains fail-closed; authenticate with a disposable
  // PostgreSQL QA Owner, never a real shop or a production session.
  const {shopId}=await createDisposableOwnerBrowserSession(page,'Shift QA Owner');
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  const me=await page.request.get('/api/me');
  expect(me.ok()).toBeTruthy();
  expect((await me.json()).shops[0].id).toBe(shopId);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:/^(Cash Shift|ক্যাশ শিফট)$/}).click();
  await expect(page.getByRole('heading',{name:/^(Cash Shift|ক্যাশ শিফট)$/})).toBeVisible();
  await expect(page).toHaveURL(/\/app\/shifts$/);
  await page.reload();
  await expect(page).toHaveURL(/\/app\/shifts$/);
  await expect(page.getByRole('heading',{name:/^(Cash Shift|ক্যাশ শিফট)$/})).toBeVisible();
  await page.getByLabel('Shift Opening Float').fill('100');
  let openingRequests=0;
  page.on('request',request=>{
    if(request.method()==='POST'&&request.url().endsWith('/cash-shifts/open'))openingRequests++;
  });
  // Two submits in the same browser task must launch only one financial write.
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(x=>/^(Open Shift|শিফট খুলুন)$/.test(x.textContent?.trim()??''));
    if(!button)throw Error('Open Shift submit button not found');
    button.click();button.click();
  });
  await expect(page.getByText(/আপনার ক্যাশ শিফট খোলা হয়েছে/)).toBeVisible();
  expect(openingRequests).toBe(1);
  await expect(page.getByRole('heading',{name:'চলমান শিফট'})).toBeVisible();

  const policy=await page.request.put('/api/shops/'+shopId+'/walk-in-policy',{
    headers:{'x-ozzyl-client':'1'},data:{enabled:true}
  });
  expect(policy.status()).toBe(200);
  const sale=await page.request.post('/api/shops/'+shopId+'/bills',{
    headers:{'x-ozzyl-client':'1','idempotency-key':randomUUID()},
    data:{customer:null,lines:[{description:'Cash shift merchant QA',quantity:'1',unitPriceMinor:3500}],
      payments:[{method:'CASH',amountMinor:2500},{method:'MANUAL_BANK',amountMinor:1000}]}
  });
  expect(sale.status(),await sale.text()).toBe(201);
  await page.getByRole('button',{name:'রিফ্রেশ',exact:true}).click();
  const expected=page.locator('.cash-shift-metrics > div').filter({hasText:/Expected cash|প্রত্যাশিত নগদ/i});
  await expect(expected).toContainText(/125/);
  await expect(page.getByText('নগদ বিক্রয়',{exact:true}).first()).toBeVisible();

  await page.getByLabel('Cash Drawer Movement Amount').fill('10');
  await page.getByLabel('Cash Drawer Movement Reason').fill('Cash change replenishment');
  await page.getByRole('button',{name:'নগদ Movement রেকর্ড'}).click();
  await expect(page.getByText(/নগদ movement অডিটসহ সংরক্ষিত/)).toBeVisible();
  await expect(expected).toContainText(/135/);
  await page.getByLabel('Cash Drawer Movement Kind').selectOption('CASH_PAID_OUT');
  await page.getByLabel('Cash Drawer Movement Amount').fill('5');
  await page.getByLabel('Cash Drawer Movement Reason').fill('Stationery cash paid');
  await page.getByRole('button',{name:'নগদ Movement রেকর্ড'}).click();
  await expect(expected).toContainText(/130/);

  // A recorded refund is NOT a physical cash outflow before OWNER confirms it.
  const refund=await page.request.post('/api/shops/'+shopId+'/bills/'+(await sale.json()).id+'/refund',{
    headers:{'x-ozzyl-client':'1','idempotency-key':randomUUID()},
    data:{confirmed:true,reason:'Customer return confirmed',method:'CASH',expectedAmountMinor:3500}
  });
  expect(refund.status(),await refund.text()).toBe(201);

  // SEC01: exercise real Fastify auth/cookies on the browser's own QA server,
  // but never use production user accounts or any persistent database.
  const {cashierCookie,foreignCookie,foreignShopId}=
    await createDisposableAccessTestSessions(shopId);
  const currentBeforePayout=await page.request.get(
    '/api/shops/'+shopId+'/cash-shifts/current'
  );
  expect(currentBeforePayout.ok()).toBeTruthy();
  const openShiftId=(await currentBeforePayout.json()).shift.id as string;
  const refundRecordId=(await refund.json()).id as string;
  const payoutPayload={
    refundRecordId,amountMinor:'3500',confirmed:true,
    reason:'Owner-only payout authorization QA',reference:'ISSUE11-SEC01'
  };
  const payoutRoute='/api/shops/'+shopId+'/cash-shifts/'+openShiftId+'/refund-payouts';
  const ownerStatusRoute='/api/shops/'+shopId+'/cash-refunds/physical-status';
  expect((await page.request.get(ownerStatusRoute,{headers:{cookie:cashierCookie}})).status()).toBe(403);
  expect((await page.request.get(ownerStatusRoute,{headers:{cookie:foreignCookie}})).status()).toBe(403);
  expect((await page.request.post(payoutRoute,{headers:{
    cookie:cashierCookie,'x-ozzyl-client':'1','idempotency-key':randomUUID()
  },data:payoutPayload})).status()).toBe(403);
  expect((await page.request.post(payoutRoute,{headers:{
    cookie:foreignCookie,'x-ozzyl-client':'1','idempotency-key':randomUUID()
  },data:payoutPayload})).status()).toBe(403);
  const foreignShift=await page.request.get(
    '/api/shops/'+foreignShopId+'/cash-shifts/'+openShiftId,
    {headers:{cookie:foreignCookie}}
  );
  expect(foreignShift.status()).toBe(404);
  const ownerStatus=await page.request.get(ownerStatusRoute);
  expect(ownerStatus.ok()).toBeTruthy();
  expect((await ownerStatus.json()).refunds.find(
    (r:{refundRecordId:string})=>r.refundRecordId===refundRecordId
  ).cashPhysicallyDisbursed).toBe(false);

  await page.getByRole('button',{name:'রিফ্রেশ',exact:true}).click();
  await expect(expected).toContainText(/130/);
  await page.getByRole('button',{name:/^(Refund list রিফ্রেশ|রিফান্ড তালিকা রিফ্রেশ|Refresh refund list)$/}).click();
  await page.getByLabel('Physical Cash Refund Source').selectOption((await refund.json()).id);
  await page.getByLabel('Physical Refund Reason').fill('Cash physically returned to customer');
  await page.getByLabel('Confirm Physical Cash Handout').check();
  await page.getByRole('button',{name:/^(CASH দেওয়া নিশ্চিত করুন|নগদ প্রদান নিশ্চিত করুন|Confirm cash payout)$/}).click();
  await expect(page.getByText(/নগদ রিফান্ড প্রদান নিশ্চিত|Cash refund confirmed|নগদ টাকা হাতে ফেরত দেওয়া নিশ্চিত হয়েছে/)).toBeVisible();
  await expect(expected).toContainText(/95/);
  const status=await page.request.get('/api/shops/'+shopId+'/cash-refunds/physical-status');
  expect(status.status()).toBe(200);
  const refundId=(await refund.json()).id as string;
  expect((await status.json()).refunds.find((r:{refundRecordId:string})=>
    r.refundRecordId===refundId).cashPhysicallyDisbursed).toBe(true);

  await page.getByLabel('Shift Counted Cash').fill('95');
  await page.getByLabel('Shift Close Note').fill('Merchant counted till and checked cash');
  await page.getByRole('button',{name:/^(Save & Close Shift|সেভ ও শিফট বন্ধ করুন)$/}).click();
  await expect(page.getByRole('heading',{name:'বন্ধ শিফট'})).toBeVisible();
  const history=await page.request.get('/api/shops/'+shopId+'/cash-shifts');
  expect(history.ok()).toBeTruthy();
  expect((await history.json()).shifts[0].varianceMinor).toBe('0');
  const current=await page.request.get('/api/shops/'+shopId+'/cash-shifts/current');
  expect((await current.json()).shift).toBeNull();
});
