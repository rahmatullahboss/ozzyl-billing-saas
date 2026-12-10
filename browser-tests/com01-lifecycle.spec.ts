import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-lifecycle-fixture.html';
const exp='2026-12-20T00:00:00.000Z';
const base={shopId:'44444444-4444-4444-8444-444444444444',
 subscriptionMode:'FIXED',subscriptionKind:'TRIAL',trialDaysGranted:15,
 activeUntil:exp,asOf:'2026-12-08T12:30:00.000Z',disabled:false,
 status:'TRIAL_ACTIVE',remainingDays:12,latestApprovedActivation:null,
 packageEvidence:{state:'LEGACY_UNCHANGED',activationId:null,planVersion:null,planId:null,
  featureKeys:null,ownerReviewedSource:false,providerAuthenticated:false,featureAccessApplied:false},
 autoRenewalEnabled:false,providerPaymentVerified:false,
 pendingRequestDoesNotChangeSubscription:true,accessOrExpiryChanged:false};
test('360px trial status and unpaid plan explanation render, no Pay or Renew button',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({json:base}));
 await page.goto(url);
 await expect(page.getByText('ট্রায়াল চালু')).toBeVisible();
 await expect(page.getByText(/বিদ্যমান সুবিধা অপরিবর্তিত/)).toBeVisible();
 await expect(page.getByText(/নিবন্ধনের সময় দেওয়া ট্রায়াল/)).toBeVisible();
 await expect(page.getByText(/প্যাকেজ নির্বাচনের আবেদন আর অর্থপ্রদান বা রিনিউয়াল এক নয়/)).toBeVisible();
 await expect(page.getByRole('button',{name:/Pay|Renew|পেমেন্ট|রিনিউ/i})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('expired trial status and old approved activation remain separate',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({json:{
  ...base,remainingDays:0,status:'TRIAL_EXPIRED',
  latestApprovedActivation:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   approvedAt:'2026-12-01T11:00:00.000Z',approvedUntil:'2026-12-03T11:00:00.000Z'}}}));
 await page.goto(url);
 await expect(page.getByText('ট্রায়াল শেষ')).toBeVisible();
 await expect(page.getByText(/সর্বশেষ রেকর্ডভুক্ত Owner-approved মেয়াদ/)).toBeVisible();
});
test('403 or forged paid response clears private data and fails closed',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({status:403,json:{code:'FORBIDDEN'}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText('ট্রায়াল চালু')).toHaveCount(0);
 await page.route('**/api/shops/*/subscription-lifecycle',
  r=>r.fulfill({json:{...base,providerPaymentVerified:true}}));
 await page.getByRole('button',{name:'রিফ্রেশ'}).click();
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText('ট্রায়াল চালু')).toHaveCount(0);
});

test('unpaid package request is explicitly not a permission or paid upgrade',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({json:{...base,
  packageEvidence:{...base.packageEvidence,state:'UNPAID_REQUEST_ONLY'}}}));
 await page.goto(url);
 await expect(page.getByText(/শুধু অবৈতনিক Package আবেদন/)).toBeVisible();
 await expect(page.getByRole('button',{name:/Pay|Renew|পেমেন্ট|রিনিউ/i})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('forged package permission response is rejected and cannot claim Paid status',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({json:{...base,
  packageEvidence:{...base.packageEvidence,featureAccessApplied:true}}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText(/প্যাকেজ সুবিধার প্রমাণ/)).toHaveCount(0);
});

test('newer unlinked activation is not displayed as an older linked package',async({page})=>{
 await page.route('**/api/shops/*/subscription-lifecycle',r=>r.fulfill({json:{
  ...base,status:'MANAGED_ACTIVE',subscriptionKind:'MANAGED',
  latestApprovedActivation:{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   approvedAt:'2026-12-09T12:00:00.000Z',approvedUntil:exp},
  packageEvidence:{...base.packageEvidence,state:'UNLINKED_LATEST_ACTIVATION',
   activationId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}
 }}));
 await page.goto(url);
 await expect(page.getByText(/সর্বশেষ subscription activation-এর সঙ্গে/)).toBeVisible();
 await expect(page.getByText(/পুরোনো Package বর্তমান সুবিধা হিসেবে দেখানো হচ্ছে না/)).toBeVisible();
 await expect(page.getByText(/Source-linked package|প্যাকেজের মূল রেকর্ড/)).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
