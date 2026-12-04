import {test,expect,type Page} from '@playwright/test';

async function mount(page:Page,incomplete:boolean){
  await page.setViewportSize({width:390,height:844});
  await page.goto('/browser-tests/g16-accounting-readiness-harness.html');
  await page.evaluate(async value=>{
    const {mountG16AccountingQa}=await import(
      /* @vite-ignore */ '/browser-tests/g16-accounting-readiness-harness.tsx'
    );
    mountG16AccountingQa(value);
  },incomplete);
  return page.getByRole('region',{name:'General Ledger source readiness'});
}

test('complete recorded sources are NOT presented as general ledger or audited profit',async({page})=>{
  let apiWrites=0;
  await page.route('**/api/**',route=>{
    if(route.request().method()!=='GET')apiWrites++;
    return route.fulfill({status:404,json:{message:'No backend is needed'}});
  });
  const region=await mount(page,false);
  await expect(region.getByRole('heading',{name:'General Ledger — Source Readiness'})).toBeVisible();
  await expect(region.getByText('GL চালু নয়')).toBeVisible();
  const table=region.getByRole('table',{name:'General Ledger source readiness checks'});
  await expect(table.getByText('বিদ্যমান হিসাবের source পাওয়া গেছে')).toBeVisible();
  await expect(table.getByText('রেকর্ডভিত্তিক হিসাব পাওয়া গেছে — audited profit নয়')).toBeVisible();
  await expect(region.getByRole('status')).toContainText('Journal Posting: OFF');
  await region.getByText('কেন পূর্ণ General Ledger প্রস্তুত নয় — যাচাইযোগ্য blocker').click();
  await expect(region.getByText('BALANCED_JOURNAL_POSTING_NOT_IMPLEMENTED')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(apiWrites).toBe(0);
});

test('incomplete cost/due evidence remains unknown and accounting results never appear',async({page})=>{
  const region=await mount(page,true);
  const table=region.getByRole('table',{name:'General Ledger source readiness checks'});
  await expect(table.getByText('এক বা একাধিক প্রমাণ অজানা')).toBeVisible();
  await expect(table.getByText('সম্পূর্ণ historical due অজানা')).toBeVisible();
  await expect(region.getByText('GL চালু নয়')).toBeVisible();
  await region.getByText('কেন পূর্ণ General Ledger প্রস্তুত নয় — যাচাইযোগ্য blocker').click();
  await expect(region.getByText('PHYSICAL_COGS_UNKNOWN')).toBeVisible();
  await expect(region.getByText('HISTORICAL_RECEIVABLES_INCOMPLETE')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
