import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-manual-link-fixture.html';
const endpoint='**/api/platform/subscription-manual-receipt-links**';
const plan='a1111111-1111-4111-8111-111111111111',
 receipt='b2222222-2222-4222-8222-222222222222',
 certificate='c3333333-3333-4333-8333-333333333333',
 shop='44444444-4444-4444-8444-444444444444',
 link='55555555-5555-4555-8555-555555555555';
const item={linkId:link,planRequestId:plan,receiptId:receipt,
 priceCertificateId:certificate,shopId:shop,planVersion:1,planId:'starter',
 amountMinor:'19900',createdAt:'2026-12-08T12:00:00.000Z',hasRefund:false,
 hasActivation:false,sourceMode:'OWNER_REVIEWED_PROVIDER_STATEMENT',
 providerAuthenticated:false,linkChangesSubscription:false,
 commissionPosted:false,payoutAuthorized:false};
const list=(enabled=true)=>({items:[],hasNext:false,nextCursor:null,bindingEnabled:enabled,
 sourceMode:'OWNER_REVIEWED_PROVIDER_STATEMENT',
 providerAuthenticated:false,autoRenewalApplied:false,commissionPosted:false});
test('360px Finance bind form retries uncertain response with the exact request key',async({page})=>{
 const writes:any[]=[];let abortFirst=true;
 await page.route(endpoint,route=>{
  if(route.request().method()==='GET')return route.fulfill({json:list()});
  writes.push(route.request().postDataJSON());
  if(abortFirst){abortFirst=false;return route.abort('failed');}
  return route.fulfill({json:item});
 });
 await page.goto(url);
 await expect(page.getByRole('button',{name:'Original Source যুক্ত করুন'})).toBeDisabled();
 await page.getByPlaceholder('UUID').nth(0).fill(plan.toUpperCase());
 await page.getByPlaceholder('UUID').nth(1).fill(receipt.toUpperCase());
 await page.getByPlaceholder('UUID').nth(2).fill(certificate.toUpperCase());
 await page.getByRole('textbox',{name:/Source cross-check/}).fill('Independent original statement cross-checked by Finance');
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Original Source যুক্ত করুন'}).click();
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 await page.getByRole('button',{name:'একই Request Retry'}).click();
 await expect(page.getByText(/Owner-reviewed source যুক্ত হয়েছে/)).toBeVisible();
 expect(writes).toHaveLength(2);
 expect(writes[0]).toEqual(writes[1]);
 expect(writes[0]).toMatchObject({planRequestId:plan,receiptId:receipt,priceCertificateId:certificate});
 expect(writes[0].requestKey).toMatch(/^[a-f0-9]{32}$/);
 expect(JSON.stringify(writes)).not.toMatch(/paidMinor|paymentStatus|invoice|payout|forceRenewal/i);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('operator OFF disables binding and forbids any POST',async({page})=>{
 let writes=0;
 await page.route(endpoint,route=>{
  if(route.request().method()==='POST')writes++;
  return route.fulfill({json:list(false)});
 });
 await page.goto(url);
 await expect(page.getByText(/Operator source binding চালু করেননি/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Original Source যুক্ত করুন'})).toHaveCount(0);
 expect(writes).toBe(0);
});
test('Finance 403 or forged PSP-verified server response fails closed',async({page})=>{
 await page.route(endpoint,route=>route.fulfill({status:403,json:{code:'FINANCE_PERMISSION_REQUIRED'}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByText(/Original Source যুক্ত করুন/)).toHaveCount(0);
 await page.route(endpoint,route=>route.fulfill({json:{...list(),providerAuthenticated:true}}));
 await page.getByRole('button',{name:'রিফ্রেশ'}).click();
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('button',{name:'Original Source যুক্ত করুন'})).toHaveCount(0);
});

test('two synchronous submit clicks issue only one binding command',async({page})=>{
 const writes:any[]=[];
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route(endpoint,async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:list()});
  writes.push(route.request().postDataJSON());
  await gate;
  return route.fulfill({json:item});
 });
 await page.goto(url);
 await page.getByPlaceholder('UUID').nth(0).fill(plan);
 await page.getByPlaceholder('UUID').nth(1).fill(receipt);
 await page.getByPlaceholder('UUID').nth(2).fill(certificate);
 await page.getByRole('textbox',{name:/Source cross-check/}).fill('Independent original statement cross-checked by Finance');
 await page.getByRole('checkbox').check();
 const button=page.getByRole('button',{name:'Original Source যুক্ত করুন'});
 await expect(button).toBeEnabled();
 await button.evaluate(node=>{(node as HTMLButtonElement).click();(node as HTMLButtonElement).click();});
 await expect.poll(()=>writes.length).toBe(1);
 release();
 await expect(page.getByText(/Owner-reviewed source যুক্ত হয়েছে/)).toBeVisible();
 expect(writes).toHaveLength(1);
});
