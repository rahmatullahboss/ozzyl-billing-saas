import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-merchant-plan-fixture.html';
const shop='44444444-4444-4444-8444-444444444444';
const endpoint='/api/shops/'+shop+'/subscription-plan-requests';
const sample={planId:'starter',name:'Starter',enabled:true,prices:[{months:1,amountMinor:'19900'},{months:12,amountMinor:'210000'}]};
test('owner records 12-month plan, original retry, and sees unpaid history at 360px',async({page})=>{
 let fail=true;const attempts:any[]=[];
 await page.route('**/api/public/subscription-plans',r=>r.fulfill({json:{
  status:'PUBLISHED',version:1,effectiveFromMs:Date.now()-1000,plans:[sample],
  paymentVerified:false,autoRenewalEnabled:false}}));
 await page.route('**/api/shops/*/subscription-plan-requests',async r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{requests:[],
   paymentVerified:false,subscriptionChanged:false,commissionAccrued:false}});
  const data=r.request().postDataJSON();attempts.push(data);
  if(fail){fail=false;return r.abort('failed');}
  return r.fulfill({status:201,json:{
   request:{requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',planVersion:1,planId:'starter',
    billingMonths:12,amountMinor:'210000',currency:'BDT',status:'REQUESTED_UNPAID',
    createdAt:new Date().toISOString()},
   paymentVerified:false,subscriptionChanged:false,commissionAccrued:false}});
 });
 await page.goto(url);
 await expect(page.getByRole('heading',{name:/সাবস্ক্রিপশন প্যাকেজ নির্বাচন/})).toBeVisible();
 await page.getByLabel('মেয়াদ').selectOption('12');
 await expect(page.getByText('৳2100.00')).toBeVisible();
 await page.getByRole('button',{name:/পছন্দ নথিভুক্ত করুন/}).click();
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 await page.getByRole('button',{name:'একই Request Retry'}).click();
 await expect(page.getByText(/প্যাকেজ পছন্দ নথিভুক্ত হয়েছে/)).toBeVisible();
 expect(attempts).toHaveLength(2);expect(attempts[0]).toEqual(attempts[1]);
 expect(attempts[1].amountMinor).toBeUndefined();
 expect(attempts[1].billingMonths).toBe(12);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('unconfigured catalog shows no price picker and no request side effects',async({page})=>{
 let postCount=0;
 await page.route('**/api/public/subscription-plans',r=>r.fulfill({json:{
  status:'UNCONFIGURED',version:null,plans:[],paymentVerified:false,autoRenewalEnabled:false}}));
 await page.route('**/api/shops/*/subscription-plan-requests',r=>{
  if(r.request().method()==='POST')postCount++;
  return r.fulfill({json:{requests:[],paymentVerified:false,subscriptionChanged:false,commissionAccrued:false}});
 });
 await page.goto(url);
 await expect(page.getByText(/এখনো কোনো অনুমোদিত প্যাকেজ প্রকাশিত হয়নি/)).toBeVisible();
 await expect(page.getByRole('button',{name:/পছন্দ নথিভুক্ত করুন/})).toHaveCount(0);
 expect(postCount).toBe(0);
});
test('untrusted history payload blocks the picker and fails closed',async({page})=>{
 await page.route('**/api/public/subscription-plans',r=>r.fulfill({json:{
  status:'PUBLISHED',version:1,plans:[sample],paymentVerified:false,autoRenewalEnabled:false}}));
 await page.route('**/api/shops/*/subscription-plan-requests',r=>r.fulfill({json:{
  requests:[{requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',planVersion:1,
   planId:'starter',billingMonths:1,amountMinor:'19900',currency:'BDT',
   status:'PAID',createdAt:new Date().toISOString()}],
  paymentVerified:false,subscriptionChanged:false,commissionAccrued:false}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('button',{name:/পছন্দ নথিভুক্ত করুন/})).toHaveCount(0);
});
