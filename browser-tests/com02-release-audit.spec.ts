import{test,expect}from'@playwright/test';
const url='/browser-tests/com02-release-audit-fixture.html';
const receipt='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const shop='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const dealer='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const always=[
 'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
 'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING'
]as const;
const reasons=[
 ...always,'REFUND_REVIEW_AND_REVERSAL_REQUIRED'
];
const item={receiptId:receipt,shopId:shop,dealerId:dealer,grossMinor:'12000',
 refundedMinor:'2000',netMinor:'10000',
 settledAt:'2026-12-07T04:30:00.000Z',
 provisionalCommissionFloorMinor:'5000',commissionRateBps:5000,
 fractionalPaisaBps:0,blockers:reasons,
 disposition:'BLOCKED_NOT_EARNED',providerAuthenticated:false,
 earningPosted:false,payoutAuthorized:false};
const all=[
 ...reasons.slice(0,2),'ACTIVATED_SUBSCRIPTION_MISSING','SIGNED_ATTRIBUTION_MISSING',
 'SETTLEMENT_ATTRIBUTION_RECHECK_FAILED','REFUND_REVIEW_AND_REVERSAL_REQUIRED',
 'NO_NET_RECEIVED_AFTER_REFUNDS'
];
const page={items:[item],hasNext:false,nextCursor:null,
 blockingCounts:Object.fromEntries(all.map(v=>[v,reasons.includes(v)?1:0])),
 sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY',certifiedProviderSettlement:false,
 eligibleForPosting:0,earningPosted:false,payoutAuthorized:false};
test('360px read-only finance blockers show exact internal net and never paid action',async({page:browser})=>{
 let requestCount=0;
 await browser.route('**/api/platform/dealer-commission-release-audit**',route=>{
  requestCount++;
  expect(route.request().method()).toBe('GET');
  return route.fulfill({json:page});
 });
 await browser.goto(url);
 await expect(browser.getByText(receipt)).toBeVisible();
 await expect(browser.getByText(/নিট: ৳100.00/)).toBeVisible();
 await expect(browser.getByText(/Provider-এর সত্যায়িত settlement নেই/)).toBeVisible();
 await expect(browser.getByText(/Refund reversal\/approval review বাকি/)).toBeVisible();
 await expect(browser.getByText(/অর্জিত\/পোস্টযোগ্য কমিশন/)).toBeVisible();
 await expect(browser.getByRole('button',{name:/Pay|Approve|Post|Settlement|পেআউট/i})).toHaveCount(0);
 expect(await browser.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(requestCount).toBe(1);
});
test('forged provider authentication response fails closed and removes all finance data',async({page:browser})=>{
 await browser.route('**/api/platform/dealer-commission-release-audit**',
  route=>route.fulfill({json:{...page,certifiedProviderSettlement:true}}));
 await browser.goto(url);
 await expect(browser.getByRole('alert')).toBeVisible();
 await expect(browser.getByText(receipt)).toHaveCount(0);
});
test('finance role 403 exposes no receipt and cannot request payout',async({page:browser})=>{
 await browser.route('**/api/platform/dealer-commission-release-audit**',
  route=>route.fulfill({status:403,json:{code:'FINANCE_PERMISSION_REQUIRED'}}));
 await browser.goto(url);
 await expect(browser.getByRole('alert')).toBeVisible();
 await expect(browser.getByText(receipt)).toHaveCount(0);
});
