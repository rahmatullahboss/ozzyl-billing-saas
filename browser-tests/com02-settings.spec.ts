import {test,expect} from '@playwright/test';
const partner='33333333-3333-4333-8333-333333333333';
const boundary={collectionVerified:false,earningPosted:false,payoutAuthorized:false};
const active={version:1,effectiveFromMs:1700000000000,rules:[{policyId:'global',terms:{mode:'PERCENT',rateBps:5000},rounding:'HALF_UP'}]};
test('360px dealer-specific policy, retry exact request, publish readback and preview',async({page})=>{
 let head:any=active;const requests:any[]=[];
 await page.route('**/api/platform/**',async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.pathname.endsWith('/dealers'))return route.fulfill({json:{dealers:[{id:partner,display_name:'QA partner',status:'ACTIVE',created_at:'2026-01-01'}],hasNext:false,nextCursor:null}});
  if(url.pathname.endsWith('/dealer-commission-settings/preview'))return route.fulfill({json:{status:'PREVIEW',commissionMinor:'18738',...boundary}});
  if(url.pathname.endsWith('/dealer-commission-settings')&&method==='GET')return route.fulfill({json:{active,head,...boundary}});
  if(url.pathname.endsWith('/dealer-commission-settings')&&method==='POST'){
   const body=route.request().postDataJSON();requests.push(body);
   if(requests.length===1)return route.abort('failed');
   head={version:2,effectiveFromMs:body.effectiveFromMs,rules:body.rules};
   return route.fulfill({json:{version:2,effectiveFromMs:body.effectiveFromMs,...boundary}});
  }
  return route.fulfill({status:404,json:{}});
 });
 await page.goto('/browser-tests/com02-settings-fixture.html');
 await page.getByRole('button',{name:'Settings লোড করুন'}).click();
 await expect(page.getByText(/সক্রিয় Version: 1/)).toBeVisible();
 await page.getByRole('button',{name:'+ কমিশন নিয়ম'}).click();
 const row=page.getByRole('group',{name:'নীতি 2'});
 await row.getByLabel('Dealer / Global').selectOption(partner);
 await row.getByLabel('হার (%)').fill('12.5');
 await page.getByLabel('পরিবর্তনের কারণ').fill('Synthetic approved partner policy');
 await page.getByRole('button',{name:'নতুন Version প্রকাশ করুন'}).click();
 await expect(page.getByRole('button',{name:'একই অনুরোধ পুনরায় পাঠান'})).toBeVisible();
 await page.getByRole('button',{name:'একই অনুরোধ পুনরায় পাঠান'}).click();
 await expect(page.getByText(/Version 2 প্রকাশিত/)).toBeVisible();
 expect(requests).toHaveLength(2);expect(requests[0]).toEqual(requests[1]);expect(requests[1].rules[1].terms.rateBps).toBe(1250);expect(requests[1].rules[1].partnerId).toBe(partner);
 await page.getByRole('button',{name:'Settings লোড করুন'}).click();
 await expect(page.getByText(/সর্বশেষ Version: 2/)).toBeVisible();
 await page.getByLabel('Preview Dealer').selectOption(partner);await page.getByLabel('Preview Plan key').fill('business');await page.getByLabel('যোগ্য পরিমাণ (৳)').fill('1499');
 await page.getByRole('button',{name:'কমিশন হিসাব দেখুন'}).click();
 await expect(page.getByText(/৳187.38/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('button',{name:'QA toggle access'}).click();await expect(page.getByText(/সক্রিয় Version:/)).toHaveCount(0);
});
test('unavailable schema fails closed and cannot publish',async({page})=>{
 await page.route('**/api/platform/**',route=>route.fulfill({status:503,json:{code:'DEALER_NOT_AVAILABLE'}}));
 await page.goto('/browser-tests/com02-settings-fixture.html');
 await page.getByRole('button',{name:'Settings লোড করুন'}).click();
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('button',{name:'নতুন Version প্রকাশ করুন'})).toHaveCount(0);
});