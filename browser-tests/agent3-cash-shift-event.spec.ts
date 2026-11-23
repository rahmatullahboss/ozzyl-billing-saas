import {test,expect} from '@playwright/test';

test('cash correction drawer event is negative record adjustment, never refund or positive amount',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const shift={id:'qa-shift',cashierUserId:'qa-cashier',branchId:null,status:'CLOSED',
  openedAt:'2026-11-23T08:00:00Z',closedAt:'2026-11-23T09:00:00Z',
  openingFloatMinor:'0',countedCashMinor:'12500',expectedCashMinor:'12500',varianceMinor:'0',
  collectedCashMinor:'12500',cashRefundsMinor:'0',cashPaidOutMinor:'0',cashTopupsMinor:'0',
  closingNote:'Source correction confirmed',eventCount:'2'};
 const events=[
  {id:'cash-original',kind:'CASH_COLLECTION',amountMinor:'20000',recordedAt:'2026-11-23T08:05:00Z',reason:null,reference:null,actorUserId:'qa-owner',invoicePaymentId:'qa-original'},
  {id:'cash-correction',kind:'CASH_RECORD_CORRECTION',amountMinor:'7500',recordedAt:'2026-11-23T08:20:00Z',
   reason:'Erroneous original cash collection entry',reference:null,actorUserId:'qa-owner',invoicePaymentId:'qa-compensation'}
 ];
 await page.route('**/api/shops/qa-shop/cash-shifts**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/current'))return route.fulfill({json:{shift,events,g16Active:false,handoverEnabled:false}});
  if(path.endsWith('/cash-shifts'))return route.fulfill({json:{shifts:[shift]}});
  return route.fulfill({status:404,json:{code:'QA_UNEXPECTED_REQUEST'}});
 });
 await page.goto('/browser-tests/agent3-cash-shift-event-harness.html');
 const rows=page.locator('.cash-shift-event');
 await expect(rows).toHaveCount(2);
 const correction=rows.filter({hasText:'ক্যাশ আদায়ের ভুল রেকর্ড সংশোধন'});
 await expect(correction).toContainText('রিফান্ড নয়');
 await expect(correction.locator('strong').last()).toHaveText('-৳75.00');
 const original=rows.filter({hasText:'বকেয়া নগদ আদায়'});
 await expect(original.locator('strong').last()).toHaveText('+৳200.00');
 await expect(page.getByText('নগদ রিফান্ড',{exact:true})).toHaveCount(0);
});

test('unknown future drawer event never appears as fake refund or positive cash',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const shift={id:'qa-shift',cashierUserId:'qa-cashier',status:'CLOSED',openedAt:'2026-11-23T08:00:00Z',closedAt:'2026-11-23T09:00:00Z',
  openingFloatMinor:'0',countedCashMinor:'0',expectedCashMinor:'0',varianceMinor:'0',collectedCashMinor:'0',cashRefundsMinor:'0',
  cashPaidOutMinor:'0',cashTopupsMinor:'0',closingNote:'No unknown source included in cash',eventCount:'1'};
 await page.route('**/api/shops/qa-shop/cash-shifts**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/current'))return route.fulfill({json:{shift,g16Active:false,events:[
   {id:'unknown',kind:'NEW_FUTURE_KIND',amountMinor:'500',recordedAt:'2026-11-23T08:20:00Z',
    reason:'Unrecognized event',reference:null,actorUserId:'qa-owner',invoicePaymentId:null}]}});
  if(path.endsWith('/cash-shifts'))return route.fulfill({json:{shifts:[shift]}});
  return route.fulfill({status:404,json:{code:'QA_UNEXPECTED_REQUEST'}});
 });
 await page.goto('/browser-tests/agent3-cash-shift-event-harness.html');
 await expect(page.getByText('অজ্ঞাত ড্রয়ার ঘটনা—যাচাই প্রয়োজন')).toBeVisible();
 await expect(page.locator('.cash-shift-event strong').last()).toHaveText('?৳5.00');
});
