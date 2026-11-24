import {test,expect} from '@playwright/test';
test('review only displays hypothetical due, freezes same-key retry, validates receipt',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls:any[]=[];const digest='a'.repeat(64);
 await page.route('**/payment-correction-review**',async route=>{
  const req=route.request();
  if(req.method()==='GET')return route.fulfill({json:{reviews:[]}});
  const b=req.postDataJSON();
  const r={...b,requestedMinor:2500,invoiceId:'qa-invoice',sourceMethod:'MANUAL_BANK',remainingSourceMinor:'10000',currentDueMinor:'0',hypotheticalDueMinor:'2500',snapshotDigest:digest,reviewOnly:true,postingAllowed:false,physicalCashDisbursed:false,externalReversalExecuted:false};
  if(req.url().endsWith('/preview'))return route.fulfill({json:r});
  calls.push({key:req.headers()['idempotency-key'],body:b});
  if(calls.length===1)return route.fulfill({status:503,json:{code:'SYNTHETIC_UNCERTAIN'}});
  if(calls.length===2)return route.fulfill({json:{...r,reviewId:'bad',status:'PENDING_CANONICAL_WRITER',externalReversalExecuted:true}});
  return route.fulfill({json:{...r,reviewId:'review',status:'PENDING_CANONICAL_WRITER',recordedAt:'2026-11-21T02:00:00Z',replayed:true}});
 });
 await page.goto('/browser-tests/g16-payment-correction-harness.html');
 await page.getByLabel('Correction original payment').selectOption('qa-payment');
 await page.getByLabel('Correction amount').fill('25');
 await page.getByLabel('Correction reason').fill('Original payment discrepancy review');
 await page.getByRole('button',{name:'সংশোধনের প্রভাব যাচাই'}).click();
 await expect(page.getByText(/বর্তমান বকেয়া ৳0.00.*সম্ভাব্য বকেয়া ৳25.00/)).toBeVisible();
 await page.getByRole('button',{name:'শুধু পর্যালোচনা নথিভুক্ত'}).click();
 await expect(page.getByLabel('Correction amount')).toBeDisabled();
 await page.getByRole('button',{name:'একই অনুরোধ আবার চেষ্টা'}).click();
 await expect(page.getByRole('status')).toContainText('Correction review receipt not verified');
 await page.getByRole('button',{name:'একই অনুরোধ আবার চেষ্টা'}).click();
 await expect(page.getByRole('status')).toContainText('টাকা বা বকেয়া পরিবর্তন হয়নি');
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);
});

test('withdrawal preserves original review and retry identity, never posts money',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const digest='b'.repeat(64), calls:any[]=[];
 const review={reviewId:'qa-review',invoiceId:'qa-invoice',paymentId:'qa-payment',requestedMinor:2500,sourceMethod:'MANUAL_BANK',remainingSourceMinor:'10000',currentDueMinor:'0',hypotheticalDueMinor:'2500',snapshotDigest:digest,reviewOnly:true,postingAllowed:false,physicalCashDisbursed:false,externalReversalExecuted:false,status:'PENDING_CANONICAL_WRITER',recordedAt:'2026-11-21T02:00:00Z'};
 await page.route('**/payment-correction-review**',async route=>{
  const req=route.request();
  if(req.method()==='GET')return route.fulfill({json:{reviews:[review]}});
  expect(req.url()).toContain('/qa-review/withdraw');
  const body=req.postDataJSON();calls.push({key:req.headers()['idempotency-key'],body});
  const receipt={...review,...body,status:'WITHDRAWN',withdrawalId:'qa-withdrawal',withdrawnAt:'2026-11-22T02:00:00Z'};
  if(calls.length===1)return route.fulfill({status:503,json:{code:'SYNTHETIC_UNCERTAIN'}});
  if(calls.length===2)return route.fulfill({json:{...receipt,postingAllowed:true}});
  return route.fulfill({json:receipt});
 });
 await page.goto('/browser-tests/g16-payment-correction-harness.html');
 await page.getByRole('button',{name:'পর্যালোচনা বাতিল করুন'}).click();
 await page.getByLabel('Withdrawal reason').fill('Wrong evidence review withdrawn');
 await page.getByRole('button',{name:'বাতিল নিশ্চিত করুন'}).click();
 await expect(page.getByLabel('Withdrawal reason')).toBeDisabled();
 await expect(page.getByRole('button',{name:'ফিরে যান'})).toBeDisabled();
 await page.getByRole('button',{name:'বাতিল নিশ্চিত করুন'}).click();
 await expect(page.getByRole('status')).toContainText('Withdrawal receipt not verified');
 await page.getByRole('button',{name:'বাতিল নিশ্চিত করুন'}).click();
 await expect(page.getByRole('status')).toContainText('পর্যালোচনা বাতিল হয়েছে; কোনো টাকা পরিবর্তন হয়নি।');
 await expect(page.getByText('Wrong evidence review withdrawn')).toBeVisible();
 await expect(page.getByRole('button',{name:'পর্যালোচনা বাতিল করুন'})).toHaveCount(0);
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);
});


test('CASH correction requires owner-confirmed open drawer and preserves retry identity',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const digest='c'.repeat(64),posts:any[]=[];
 const receipt={reviewId:'qa-cash-review',invoiceId:'qa-invoice',paymentId:'qa-cash-payment',
  requestedMinor:2500,sourceMethod:'CASH',remainingSourceMinor:'10000',
  currentDueMinor:'0',hypotheticalDueMinor:'2500',snapshotDigest:digest,
  reviewOnly:true,postingAllowed:false,physicalCashDisbursed:false,
  externalReversalExecuted:false,status:'PENDING_CANONICAL_WRITER',recordedAt:'2026-11-23T08:00:00Z'};
 await page.route('**/api/shops/qa-shop/cash-shifts',route=>route.fulfill({json:{shifts:[
  {id:'qa-cash-shift',status:'OPEN',branchId:'qa-branch',cashierUserId:'qa-owner'}]}}));
 await page.route('**/payment-correction-review**',route=>{
  const req=route.request();
  if(req.method()==='GET')return route.fulfill({json:{reviews:[receipt]}});
  if(!req.url().endsWith('/qa-cash-review/post-cash'))
   return route.fulfill({status:404,json:{code:'NO_OTHER_MUTATION_EXPECTED'}});
  const body=req.postDataJSON();
  posts.push({body,key:req.headers()['idempotency-key']});
  if(posts.length===1)return route.fulfill({status:503,json:{code:'SIMULATED_UNCERTAIN_POST'}});
  return route.fulfill({json:{invoiceId:'qa-invoice',reviewId:receipt.reviewId,
   sourcePaymentId:receipt.paymentId,compensatingPaymentId:'qa-compensating',
   drawerEventId:'qa-drawer-event',cashShiftId:'qa-cash-shift',
   sourceMethod:'CASH',recordedCorrectionMinor:2500,
   cashDrawerExpectedAfterMinor:'7500',netPaidMinor:'7500',
   postedAt:'2026-11-23T08:10:00Z',status:'POSTED_CASH_CORRECTION',
   recordedOnly:true,physicalCashDisbursed:false,externalReversalExecuted:false,replayed:true}});
 });
 await page.goto('/browser-tests/g16-cash-correction-harness.html');
 const post=page.getByRole('button',{name:'ক্যাশ সোর্স মিলিয়ে পোস্ট করুন'});
 await expect(post).toBeDisabled();
 await page.getByLabel('Cash correction shift').selectOption('qa-cash-shift');
 await page.getByLabel('Observed drawer cash').fill('75');
 await expect(post).toBeDisabled();
 await page.getByLabel(/আমি মূল ক্যাশ সোর্স/).check();
 await expect(post).toBeEnabled();
 await post.click();
 await expect(page.getByRole('status')).toContainText('SIMULATED_UNCERTAIN_POST');
 await post.click();
 await expect(page.getByRole('status')).toContainText('কোনো ক্যাশ রিফান্ড বা ব্যাংক ট্রান্সফার করা হয়নি');
 expect(posts).toHaveLength(2);
 expect(posts[0]).toEqual(posts[1]);
 expect(posts[0].body).toEqual({snapshotDigest:digest,cashShiftId:'qa-cash-shift',
  observedCashMinor:'7500',confirmedCashReconciliation:true});
 await expect(post).toHaveCount(0);
 await expect(page.getByText(/নগদ রেকর্ড সংশোধন সম্পন্ন/)).toBeVisible();
});
