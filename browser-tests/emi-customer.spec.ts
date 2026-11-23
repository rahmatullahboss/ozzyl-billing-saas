import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
let server:ViteDevServer,base='';
const shop='00000000-0000-4000-8000-000000000001';
const invoiceA='00000000-0000-4000-8000-000000000010';
const invoiceB='00000000-0000-4000-8000-000000000011';
const planA='00000000-0000-4000-8000-000000000020';
const planB='00000000-0000-4000-8000-000000000021';
const terms={frequency:'MONTHLY',firstDueOn:'2026-12-16',installmentCount:2};
const build=(planId:string,invoiceId:string,name:string)=>({
  planId,invoiceId,revisionNo:2,planStatus:'ACTIVE',effectiveStatus:'ACTIVE',
  original:{invoiceTotalMinor:10000,paidMinor:2000,financedMinor:8000,terms},
  current:{terms,principalMinor:6000,paidBaselineMinor:4000},
  finances:{invoiceId,invoiceStatus:'POSTED',invoiceTotalMinor:10000,invoicePaidMinor:5000,
    paymentsSumMinor:5000,returnCreditMinor:0,refundMinor:0,
    adjustedTotalMinor:10000,netPaidMinor:5000,remainingDueMinor:5000},
  installments:[{installmentNo:1,dueOn:'2026-11-16',dueMinor:3000,paidMinor:1000,
    remainingMinor:2000,status:'DUE_TODAY',paymentState:'PARTIAL',overdueDays:0},
    {installmentNo:2,dueOn:'2027-01-16',dueMinor:3000,paidMinor:0,
    remainingMinor:3000,status:'UPCOMING',paymentState:'UNPAID',overdueDays:0}],
  overdueMinor:0,remainingMinor:5000,reminderEligible:true,
  customer:{customerId:invoiceId,name,phone:'01711111111',invoiceNumber:planId===planA?'000150':'000151'}
});
const originalA=build(planA,invoiceA,'Amina Begum');
const a={...originalA,finances:{...originalA.finances,returnCreditMinor:1000,refundMinor:1000,
  adjustedTotalMinor:9000,netPaidMinor:4000}},b=build(planB,invoiceB,'Rahim Ali');
const history={planId:planA,money:{invoiceId:invoiceA,
  payments:[{id:'00000000-0000-4000-8000-000000000080',on:'2026-11-16',method:'CASH',amountMinor:5000}],
  returns:[{id:'00000000-0000-4000-8000-000000000081',kind:'PARTIAL',at:'2026-11-16T00:00:00.000Z',creditMinor:1000}],
  refunds:[{id:'00000000-0000-4000-8000-000000000082',at:'2026-11-16T00:00:00.000Z',method:'EXCHANGE_CREDIT',amountMinor:1000}],
  originalExchange:{allocationId:'00000000-0000-4000-8000-000000000083',replacementInvoiceId:invoiceB,internalCreditMinor:1000},replacementExchange:null,
  totals:{paymentMinor:5000,physicalCollectedMinor:5000,noncashExchangeReceivedMinor:0,
    returnCreditMinor:1000,refundMinor:1000,physicalRefundMinor:0,noncashExchangeRefundMinor:1000,remainingDueMinor:5000}},revisions:[{
  revisionNo:1,frequency:'MONTHLY',firstDueOn:'2026-12-16',
  installmentCount:2,principalMinor:8000,paidBaselineMinor:2000,
  reason:'Original agreement',createdAt:'2026-11-16T00:00:00Z',
  installments:[{installmentNo:1,dueOn:'2026-12-16',dueMinor:4000},
    {installmentNo:2,dueOn:'2027-01-16',dueMinor:4000}]
},{
  revisionNo:2,frequency:'MONTHLY',firstDueOn:'2026-12-16',
  installmentCount:2,principalMinor:6000,paidBaselineMinor:4000,
  reason:'Owner rescheduled',createdAt:'2026-11-16T01:00:00Z',
  installments:[{installmentNo:1,dueOn:'2026-12-16',dueMinor:3000},
    {installmentNo:2,dueOn:'2027-01-16',dueMinor:3000}]
}],events:[{action:'CREATED',reason:'Original agreement',createdAt:'2026-11-16T00:00:00Z'},
  {action:'RESCHEDULED',reason:'Owner rescheduled',createdAt:'2026-11-16T01:00:00Z'}]};
const report={asOf:'2026-11-16',scope:'ALL_PLANS',totalPlans:2,planCount:2,
  partial:false,dueTodayMinor:2000,overdueMinor:0,upcoming30Minor:3000,
  receivableMinor:10000,aging:{days1To7Minor:0,days8To30Minor:0,
    days31To60Minor:0,days61PlusMinor:0}};
test.beforeAll(async()=>{
 server=await createServer({configFile:false,root:process.cwd(),server:{host:'127.0.0.1',port:0}});
 await server.listen();
 base='http://127.0.0.1:'+(server.httpServer?.address() as AddressInfo).port;
});
test.afterAll(async()=>{await server?.close();});
const cancellations:Array<{key:string;body:unknown}>=[];
test.beforeEach(async({page})=>{
 cancellations.length=0;
 let cancelled=false;
 await page.route('**/api/shops/**',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;
  const ok=(data:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(p.endsWith('/receipt-settings'))return ok({defaultPaper:'POS80'});
  if(p.endsWith('/showroom-emi/report'))return ok(report);
  if(p.endsWith('/showroom-emi/'+planA+'/history')||p.endsWith('/showroom-emi/'+planB+'/history'))return ok({...history,events:cancelled?[...history.events,{action:'CANCELLED',reason:'Customer contract ending',createdAt:'2026-11-23T00:00:00Z'}]:history.events});
  if(p.endsWith('/showroom-emi/'+planA+'/cancel')&&route.request().method()==='POST'){
    const body=route.request().postDataJSON();
    const key=route.request().headers()['idempotency-key'];
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,100}$/);
    expect(body).toEqual({reason:'Customer contract ending'});
    cancellations.push({key,body});cancelled=true;
    return ok({...a,planStatus:'CANCELLED',effectiveStatus:'CANCELLED',replayed:false});
  }
  if(p.endsWith('/invoices/'+invoiceB+'/showroom-emi'))return ok({items:[b]});
  if(p.endsWith('/showroom-emi/'+planA))return ok(cancelled?{...a,planStatus:'CANCELLED',effectiveStatus:'CANCELLED'}:a);
  if(p.endsWith('/showroom-emi/'+planB))return ok(b);
  if(p.endsWith('/orders/'+invoiceA)||p.endsWith('/orders/'+invoiceB)){
    const plan=p.endsWith(invoiceA)?a:b;
    return ok({order:{invoiceId:plan.invoiceId,invoiceNumber:plan.customer.invoiceNumber,
      customerName:plan.customer.name,customerPhone:plan.customer.phone},
      payments:[{id:'00000000-0000-4000-8000-000000000080',receivedOn:'2026-11-16',
        method:'CASH',amountMinor:5000}],handovers:[]});
  }
  if(p.endsWith('/showroom-emi')){
    const q=url.searchParams.get('q')??'';
    const items=q.toLowerCase().includes('rahim')?[b]:q.toLowerCase().includes('amina')?[a]:[a,b];
    return ok({items,limit:25,offset:0,total:items.length,hasNext:false,query:q});
  }
  return ok({message:'Unexpected QA route'},404);
 });
});
const pageUrl=(query='')=>base+'/browser-tests/emi-customer-harness.html'+query;
test('390px owner searches across server and sees immutable revision history',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(pageUrl());
 await expect(page.locator('.emi-list-item')).toHaveCount(2);
 await page.getByLabel('গ্রাহক, ফোন অথবা বিল খুঁজুন').fill('Rahim');
 await page.getByRole('button',{name:'খুঁজুন'}).click();
 await expect(page.locator('.emi-list-item')).toHaveCount(1);
 await expect(page.locator('.emi-list-item')).toContainText('Rahim Ali');
 await page.locator('.emi-list-item').click();
 await expect(page.locator('.emi-detail h2')).toHaveText('Rahim Ali');
 await expect(page.getByText('পেমেন্ট টাইমলাইন')).toBeVisible();
 await page.locator('.emi-revisions summary').click();
 await expect(page.getByText('Owner rescheduled').first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('exact invoice focus works when plan is not on current page',async({page})=>{
 await page.goto(pageUrl('?focus='+invoiceB));
 await expect(page.locator('.emi-detail h2')).toHaveText('Rahim Ali');
});
test('cashier UI cannot open EMI owner dashboard',async({page})=>{
 await page.goto(pageUrl('?role=cashier'));
 await expect(page.locator('.emi-page')).toHaveCount(0);
});

test('390px owner sees canonical return versus physical refund; cancellation preserves invoice due',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(pageUrl());
 await page.locator('.emi-list-item').first().click();
 await expect(page.getByText('রিটার্ন ও এক্সচেঞ্জ সমন্বয়')).toBeVisible();
 await expect(page.getByRole('region',{name:'Canonical EMI financial history'})).toContainText('এক্সচেঞ্জ ক্রেডিট বাদে রিফান্ড রেকর্ড');
 await expect(page.getByRole('region',{name:'Canonical EMI financial history'})).toContainText('৳0');
 await page.getByRole('button',{name:'কিস্তি চুক্তি বাতিল'}).click();
 await expect(page.getByText('এতে কোনো রিফান্ড বা মূল ইনভয়েসের বকেয়া মুছে যাবে না।')).toBeVisible();
 const send=page.getByRole('button',{name:'বাতিল নিশ্চিত করুন'});
 await expect(send).toBeDisabled();
 await page.getByLabel('Reason',{exact:false}).count(); // local-language form also has reason field
 await page.locator('.emi-cancel-control textarea').fill('Customer contract ending');
 await page.locator('.emi-cancel-control input[type=checkbox]').check();
 await expect(send).toBeEnabled();
 await send.click();
 await expect(page.getByText('কিস্তি চুক্তি বাতিল হয়েছে। মূল বিলের বকেয়া অপরিবর্তিত।')).toBeVisible();
 await expect(page.locator('.emi-totals')).toContainText('৳50');
 await expect(page.locator('.emi-detail')).toContainText('CANCELLED');
 expect(cancellations).toHaveLength(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('EMI PDF statement refreshes canonical evidence and blocks stale payment mismatch',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
   (window as Window&{__emiPrintCount?:number}).__emiPrintCount=0;
   window.print=()=>{(window as Window&{__emiPrintCount?:number}).__emiPrintCount!++;};
 });
 await page.goto(pageUrl());
 await page.locator('.emi-list-item').first().click();
 const print=page.getByRole('button',{name:'বিবরণী প্রিন্ট / PDF'});
 await expect(print).toBeEnabled();
 await print.click();
 await page.waitForFunction(()=>(window as Window&{__emiPrintCount?:number}).__emiPrintCount===1);
 await expect(page.locator('.emi-statement-print')).toContainText('রিটার্ন ক্রেডিট');
 await page.route('**/api/shops/**/orders/'+invoiceA,async route=>route.fulfill({json:{
   order:{invoiceId:invoiceA,invoiceNumber:'000150',customerName:'Amina Begum',customerPhone:'01711111111'},
   payments:[{id:'00000000-0000-4000-8000-000000000080',receivedOn:'2026-11-16',
     method:'CASH',amountMinor:4999}],handovers:[]
 }}));
 await print.click();
 await expect(page.getByRole('alert')).toContainText('প্রিন্ট বন্ধ আছে');
 expect(await page.evaluate(()=>(window as Window&{__emiPrintCount?:number}).__emiPrintCount)).toBe(1);
});
test('390px EMI correction review blocks collection and permits owner-signed reschedule',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{(window as Window&{__emiPrintCount?:number}).__emiPrintCount=0;
   window.print=()=>{(window as Window&{__emiPrintCount?:number}).__emiPrintCount!++;};});
 let rescheduled=false;
 const reviewDetail={...a,revisionNo:1,effectiveStatus:'REVIEW_REQUIRED',
  current:{...a.current,principalMinor:8000,paidBaselineMinor:2000},
  finances:{...a.finances,invoicePaidMinor:1250,paymentsSumMinor:1250,returnCreditMinor:0,
   refundMinor:0,adjustedTotalMinor:10000,netPaidMinor:1250,remainingDueMinor:8750},
  installments:[{installmentNo:1,dueOn:'2026-12-16',dueMinor:4000,paidMinor:0,
    remainingMinor:0,status:'REVIEW_REQUIRED',paymentState:'UNPAID',overdueDays:0},
   {installmentNo:2,dueOn:'2027-01-16',dueMinor:4000,paidMinor:0,
    remainingMinor:0,status:'REVIEW_REQUIRED',paymentState:'UNPAID',overdueDays:0}],
  remainingMinor:8750,overdueMinor:0,reminderEligible:false};
 const approved={...reviewDetail,effectiveStatus:'ACTIVE',revisionNo:2,
  current:{...reviewDetail.current,principalMinor:8750,paidBaselineMinor:1250},
  installments:[{installmentNo:1,dueOn:'2026-12-16',dueMinor:4375,paidMinor:0,
    remainingMinor:4375,status:'UPCOMING',paymentState:'UNPAID',overdueDays:0},
   {installmentNo:2,dueOn:'2027-01-16',dueMinor:4375,paidMinor:0,
    remainingMinor:4375,status:'UPCOMING',paymentState:'UNPAID',overdueDays:0}]};
 const correctedMoney={...history.money,invoiceId:invoiceA,
  payments:[{id:'00000000-0000-4000-8000-000000000080',on:'2026-11-20',method:'MANUAL_BANK',amountMinor:2000}],
  corrections:[{id:'00000000-0000-4000-8000-000000000084',sourcePaymentId:'00000000-0000-4000-8000-000000000080',
   reviewId:'00000000-0000-4000-8000-000000000085',on:'2026-11-23',method:'MANUAL_BANK',adjustmentMinor:750}],
  returns:[],refunds:[],originalExchange:null,replacementExchange:null,
  totals:{paymentMinor:1250,grossPaymentMinor:2000,physicalCollectedMinor:2000,recordedCorrectionMinor:750,
   netRecordedExternalMinor:1250,noncashExchangeReceivedMinor:0,returnCreditMinor:0,refundMinor:0,
   physicalRefundMinor:0,noncashExchangeRefundMinor:0,remainingDueMinor:8750}};
 await page.route('**/api/shops/**/showroom-emi/'+planA+'/history',async route=>
  route.fulfill({json:{...history,money:correctedMoney}}));
 await page.route('**/api/shops/**/orders/'+invoiceA,async route=>
  route.fulfill({json:{order:{invoiceId:invoiceA,invoiceNumber:'000150',customerName:'Amina Begum',
     customerPhone:'01711111111'},payments:[{id:'00000000-0000-4000-8000-000000000080',
     receivedOn:'2026-11-20',method:'MANUAL_BANK',amountMinor:2000}],handovers:[]}}));
 await page.route('**/api/shops/**/showroom-emi/'+planA,async route=>
  route.fulfill({json:rescheduled?approved:reviewDetail}));
 await page.route('**/api/shops/**/showroom-emi/report',async route=>
  route.fulfill({json:{...report,receivableMinor:13750,reviewRequiredMinor:rescheduled?0:8750}}));
 await page.route('**/api/shops/**/showroom-emi/'+planA+'/reschedule',async route=>{
  expect(route.request().method()).toBe('POST');
  const body=route.request().postDataJSON();
  expect(body.reason).toBe('Owner-approved schedule after correction');
  expect(route.request().headers()['idempotency-key']).toMatch(/^[A-Za-z0-9_-]{16,100}$/);
  rescheduled=true;
  await route.fulfill({json:{...approved,replayed:false}});
 });
 await page.goto(pageUrl());
 await expect(page.getByText(/কিছু কিস্তির চুক্তি পুনঃনির্ধারণ প্রয়োজন/)).toBeVisible();
 await page.locator('.emi-list-item').first().click();
 await expect(page.getByText(/পুরোনো কিস্তি সূচি আর বর্তমান বকেয়া/)).toBeVisible();
 await expect(page.locator('.emi-totals')).toContainText('৳87.50');
 await expect(page.locator('.emi-collect')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'বিবরণী প্রিন্ট / PDF'})).toBeDisabled();
 await page.getByRole('button',{name:'মালিকের অনুমতিতে পুনঃনির্ধারণ'}).click();
 await page.locator('.emi-reschedule textarea').fill('Owner-approved schedule after correction');
 await page.getByRole('button',{name:'পরিবর্তন নিশ্চিত করুন'}).click();
 await expect(page.getByText('সার্ভারে নতুন শিডিউল সেভ হয়েছে, পুরোনো শর্ত সংরক্ষিত।')).toBeVisible();
 await expect(page.locator('.emi-collect')).toHaveCount(1);
 await page.getByRole('button',{name:'বিবরণী প্রিন্ট / PDF'}).click();
 await page.waitForFunction(()=>(window as Window&{__emiPrintCount?:number}).__emiPrintCount===1);
 await expect(page.locator('.emi-statement-print')).toContainText('পেমেন্ট সংশোধন');
 await expect(page.locator('.emi-statement-print')).toContainText('৳12.50');
 expect(rescheduled).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
