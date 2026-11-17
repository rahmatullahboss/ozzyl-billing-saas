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
const a=build(planA,invoiceA,'Amina Begum'),b=build(planB,invoiceB,'Rahim Ali');
const history={planId:planA,revisions:[{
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
test.beforeEach(async({page})=>{
 await page.route('**/api/shops/**',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;
  const ok=(data:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(p.endsWith('/receipt-settings'))return ok({defaultPaper:'POS80'});
  if(p.endsWith('/showroom-emi/report'))return ok(report);
  if(p.endsWith('/showroom-emi/'+planA+'/history')||p.endsWith('/showroom-emi/'+planB+'/history'))return ok(history);
  if(p.endsWith('/invoices/'+invoiceB+'/showroom-emi'))return ok({items:[b]});
  if(p.endsWith('/showroom-emi/'+planA))return ok(a);
  if(p.endsWith('/showroom-emi/'+planB))return ok(b);
  if(p.endsWith('/orders/'+invoiceA)||p.endsWith('/orders/'+invoiceB)){
    const plan=p.endsWith(invoiceA)?a:b;
    return ok({order:{invoiceId:plan.invoiceId,invoiceNumber:plan.customer.invoiceNumber,
      customerName:plan.customer.name,customerPhone:plan.customer.phone},
      payments:[{id:'00000000-0000-4000-8000-000000000080',receivedOn:'2026-11-16',
        method:'CASH',amountMinor:1000}],handovers:[]});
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
