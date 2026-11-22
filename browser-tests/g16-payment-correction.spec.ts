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
