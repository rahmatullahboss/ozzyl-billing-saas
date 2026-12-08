import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-admin-queue-fixture.html';
const older='2026-12-01T09:00:00.000Z',newer='2026-12-08T09:00:00.000Z';
const shop='44444444-4444-4444-8444-444444444444';
const first={requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',shopId:shop,shopName:'Synthetic Shop A',
 planVersion:2,planId:'business',billingMonths:12,amountMinor:'479900',createdAt:newer,currency:'BDT',status:'REQUESTED_UNPAID'};
const second={...first,requestId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',shopName:'Synthetic Shop B',
 planId:'starter',billingMonths:1,amountMinor:'19900',createdAt:older};
const contract={paymentVerified:false,subscriptionChanged:false,commissionAccrued:false};
test('read-only Admin queue paginates across shops with no payout/paid action at 360px',async({page})=>{
 const calls:string[]=[];
 await page.route('**/api/platform/subscription-plan-requests**',r=>{
  const search=new URL(r.request().url()).searchParams;calls.push(search.toString());
  const next=search.has('beforeAt');
  return r.fulfill({json:next?{items:[second],hasNext:false,nextCursor:null,...contract}:
   {items:[first],hasNext:true,nextCursor:{beforeAt:newer,beforeId:first.requestId},...contract}});
 });
 await page.goto(url);
 await expect(page.getByText('Synthetic Shop A')).toBeVisible();
 await expect(page.getByText('৳4799.00')).toBeVisible();
 await expect(page.getByText(/অপরিশোধিত আবেদন/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'আরও দেখুন'}).click();
 await expect(page.getByText('Synthetic Shop B')).toBeVisible();
 expect(calls).toHaveLength(2);
 expect(calls[1]).toContain('beforeId='+first.requestId);
 await expect(page.getByRole('button',{name:/পরিশোধ|পেআউট|Paid|Pay now/i})).toHaveCount(0);
});
test('403 admin revocation fails closed and never displays queue',async({page})=>{
 await page.route('**/api/platform/subscription-plan-requests**',r=>r.fulfill({status:403,json:{code:'FORBIDDEN'}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText('Synthetic Shop A')).toHaveCount(0);
});
