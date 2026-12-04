import {test,expect,type Page} from '@playwright/test';
async function mount(page:Page,incomplete:boolean){
  await page.setViewportSize({width:390,height:844});
  await page.goto('/browser-tests/g16-accounting-readiness-harness.html');
  await page.evaluate(async value=>{
    const {mountOpeningEvidence}=await import(
      /* @vite-ignore */ '/browser-tests/gl-opening-evidence-harness.tsx');
    mountOpeningEvidence(value);
  },incomplete);
  return page.getByRole('region',{name:'Opening balance evidence readiness'});
}
test('exact POS-recorded AR may be shown, but never posted or represented as full opening balance',async({page})=>{
  let apiWrites=0;
  await page.route('**/api/**',route=>{
    if(route.request().method()!=='GET')apiWrites++;
    return route.fulfill({status:404,json:{code:'NO_POSTS'}});
  });
  const region=await mount(page,false);
  await expect(region.getByRole('heading',{name:'Opening Balance — Evidence Checklist'})).toBeVisible();
  await expect(region.getByText('Opening Balance প্রস্তুত নয়')).toBeVisible();
  const table=region.getByRole('table',{name:'Opening balance source evidence checks'});
  await expect(table).toContainText('৳১২,৩৪৫.৬৭');
  await expect(table).toContainText('4 টি ইনভয়েস');
  await expect(table).toContainText('পুরোনো অফলাইন হিসাব অন্তর্ভুক্ত নয়');
  await expect(table).toContainText('Manual payment এটির প্রমাণ নয়');
  await expect(region.getByRole('status')).toContainText('Opening Balance Import: OFF');
  expect(apiWrites).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('unknown historical invoice evidence suppresses the monetary candidate',async({page})=>{
  const region=await mount(page,true);
  const table=region.getByRole('table',{name:'Opening balance source evidence checks'});
  await expect(table).toContainText('অঙ্ক অজানা — শূন্য ধরা হয়নি');
  await expect(table).not.toContainText('৳১২,৩৪৫.৬৭');
  await region.getByText('অসম্পূর্ণ প্রমাণের blocker codes').click();
  await expect(region.getByText('POS_RECORDED_OPENING_DUE_UNVERIFIED')).toBeVisible();
  await expect(region).toContainText('Journal Posting: OFF');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
