import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-renewal-evidence-fixture.html';
const requestId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const shopId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const row={requestId,shopId,shopName:'Synthetic Merchant',
 planVersion:1,planId:'starter',billingMonths:1,amountMinor:'19900',
 createdAt:'2026-12-08T12:00:00.000Z',
 matchingInternalReceiptCount:1,matchingUnrefundedReceiptCount:1,
 matchingOwnerChargeCount:1,matchingActivationCount:1,
 disposition:'UNPAID_REQUEST_NOT_LINKED',amountMatchIsProof:false,
 providerAuthenticated:false,activationAuthorizedByThisRequest:false,payoutAuthorized:false};
const response={items:[row],hasNext:false,nextCursor:null,
 sourceStatus:'OWNER_REVIEWED_INTERNAL_CANDIDATES_ONLY',
 linkedPaymentCount:0,providerVerified:false,renewalApplied:false,commissionAccrued:false};
test('mobile Finance panel shows candidate, not a paid renewal or payout action',async({page})=>{
 await page.route('**/api/platform/subscription-renewal-evidence**',r=>{
  expect(r.request().method()).toBe('GET');return r.fulfill({json:response});
 });
 await page.goto(url);
 await expect(page.getByText('Synthetic Merchant')).toBeVisible();
 await expect(page.getByText(/৳199\.00/)).toBeVisible();
 await expect(page.getByText(/Unpaid\/Unlinked/)).toBeVisible();
 await expect(page.getByText(/প্রমাণ মিল যাচাই/)).toBeVisible();
 await expect(page.getByRole('button',{name:/Pay|Post|Confirm|Approve|Paid|Renew|পেমেন্ট|অনুমোদন/i})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('forged provider verification response fails closed without showing candidates',async({page})=>{
 await page.route('**/api/platform/subscription-renewal-evidence**',r=>r.fulfill({
  json:{...response,providerVerified:true}
 }));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText('Synthetic Merchant')).toHaveCount(0);
});
test('revoked Finance access denies candidate information and does not write',async({page})=>{
 await page.route('**/api/platform/subscription-renewal-evidence**',r=>r.fulfill({
  status:403,json:{code:'RENEWAL_FINANCE_REQUIRED'}
 }));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText('Synthetic Merchant')).toHaveCount(0);
});
