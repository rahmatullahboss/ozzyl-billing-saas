import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

async function expectThermalReceiptPreview(page:import('@playwright/test').Page,total:string){
  const dialog=page.getByRole('dialog',{name:'রসিদ'});
  await expect(dialog).toBeVisible();
  const preview=dialog.getByRole('img',{name:/প্রিন্টারে যা যাবে/});
  await expect(preview).toBeVisible();
  expect(await preview.getAttribute('alt')).toContain(total);
  await expect.poll(()=>preview.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test('real browser: owner creates cashier, cashier bills, owner reports and CSV',async({page})=>{
  const tag=randomUUID().replaceAll('-','').slice(0,9);
  const ownerEmail='owner-'+tag+'@example.invalid';
  const cashierEmail='cash-'+tag+'@example.invalid';
  const password=['Secret','Password','93'].join('');
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Test Owner');
  await page.getByLabel('দোকানের নাম').fill('QA দোকান '+tag);
  await page.getByLabel('ইমেইল').fill(ownerEmail);
  await page.getByLabel('পাসওয়ার্ড').fill(password);
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await expect(page.getByRole('heading',{name:'ইমেইল দেখুন'})).toBeVisible();
  await page.goto(await mailLink(ownerEmail,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'কর্মচারী',exact:true}).click();
  await expect(page.getByRole('heading',{name:'কর্মচারী'})).toBeVisible();
  await page.getByRole('button',{name:'যোগ করুন'}).click();
  await page.getByLabel('নাম',{exact:true}).fill('QA Cashier');
  await page.getByLabel('ইমেইল').fill(cashierEmail);
  await page.locator('.modal').getByRole('button',{name:'যোগ করুন'}).click();
  await expect(page.getByText(cashierEmail)).toBeVisible();
  await expect(page.locator('.retail-staff-status.status-pending-invitation').filter({hasText:'আমন্ত্রণ বাকি'})).toBeVisible();
  await expect(page.getByRole('button',{name:'আবার আমন্ত্রণ'})).toBeVisible();
  await page.getByRole('button',{name:'লগআউট'}).click();
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  await page.goto(await mailLink(cashierEmail,'invite'));
  await page.getByLabel('নতুন পাসওয়ার্ড').fill(password);
  await page.getByLabel('পাসওয়ার্ড নিশ্চিত করুন').fill(password);
  await page.getByRole('button',{name:'আমন্ত্রণ গ্রহণ করুন'}).click();
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page.getByRole('button',{name:'সম্পূর্ণ রিপোর্ট'})).toHaveCount(0);
  await page.getByLabel('পণ্যের নাম').fill('চা');
  await page.getByLabel('পরিমাণ').fill('2');
  await page.getByLabel('দাম').fill('15');
  await page.getByRole('button',{name:'আরেকটি আইটেম যোগ করুন'}).click();
  await page.getByLabel('পণ্যের নাম').nth(1).fill('বিস্কুট');
  await page.getByLabel('পরিমাণ').nth(1).fill('1');
  await page.getByLabel('দাম').nth(1).fill('20');
  await expect(page.locator('.grand-total')).toContainText('৳50.00');
  await page.getByLabel('গ্রাহকের নাম').fill('QA Billing Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','62539478'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  await expectThermalReceiptPreview(page,'৳50.00');
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.print-only')).toBeVisible();
  await page.emulateMedia({media:'screen'});
  await page.getByRole('dialog',{name:'রসিদ'}).getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await expect(page.getByText('আমার বিক্রি')).toBeVisible();
  await expect(page.locator('.stat')).toContainText(['1','৳50.00']);
  // Deliberately bypass the hidden UI with an authenticated direct API call.
  const reportStatus=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    return (await fetch('/api/shops/'+me.shops[0].id+'/reports?from=2026-01-01&to=2026-12-31')).status;
  });
  expect(reportStatus).toBe(403);
  await page.getByRole('button',{name:'লগআউট'}).click();
  await page.getByLabel('ইমেইল').fill(ownerEmail);
  await page.getByLabel('পাসওয়ার্ড').fill(password);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'সম্পূর্ণ রিপোর্ট'}).click();
  await expect(page.locator('.insight-metric').first()).toContainText('৳50.00');
  await expect(page.getByRole('img',{name:'নির্বাচিত সময়ের বিক্রির রেখাচিত্র'})).toBeVisible();
  await expect(page.getByRole('region',{name:'পেমেন্টের ধরন অনুযায়ী বিক্রি'})).toContainText('নগদ');
  await expect(page.getByRole('region',{name:'কর্মচারীভিত্তিক বিক্রি'})).toContainText('QA Cashier');
  await expect(page.locator('.insight-chart-foot')).toContainText('সেরা দিন');
  await page.locator('.insight-dashboard').screenshot({path:'test-results/owner-report-infographic.png'});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('img',{name:'নির্বাচিত সময়ের বিক্রির রেখাচিত্র'})).toBeVisible();
  const chartBounds=await page.locator('.insight-dashboard').evaluate(node=>{
    const rect=node.getBoundingClientRect();
    return {left:rect.left,right:rect.right,viewport:window.innerWidth};
  });
  expect(chartBounds.left).toBeGreaterThanOrEqual(-1);
  expect(chartBounds.right).toBeLessThanOrEqual(chartBounds.viewport+1);
  await page.setViewportSize({width:1280,height:800});
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button',{name:'বিল + ইভেন্ট CSV'}).click()
  ]);
  expect(download.suggestedFilename()).toMatch(/^ozzyl-bills-/);
  await page.getByRole('button',{name:'রসিদ'}).first().click();
  await expect(page.getByRole('dialog',{name:'রসিদ'})).toBeVisible();
  page.once('dialog',dialog=>dialog.accept('QA correction'));
  await page.getByRole('dialog',{name:'রসিদ'}).getByRole('button',{name:'বাতিল করুন'}).click();
  await expect(page.locator('.insight-metric').first()).toContainText('৳0.00');
  await expect(page.getByText('এই সময়ে কোনো সফল বিল পাওয়া যায়নি।')).toBeVisible();
  await page.getByRole('button',{name:'গত ৩০ দিন'}).click();
  await expect(page.locator('.insight-metric').first()).toContainText('৳0.00');
  await expect(page.getByRole('dialog',{name:'রসিদ'})).toHaveCount(0);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'কর্মচারী',exact:true}).click();
  await page.locator('.retail-staff-row').filter({hasText:cashierEmail}).getByRole('button',{name:'বন্ধ করুন'}).click();
  await page.locator('.retail-staff-confirm').getByRole('textbox',{name:/কারণ/}).fill('QA Security disable for regression');
  await page.getByRole('button',{name:'নিশ্চিত করুন'}).click();
  await expect(page.locator('.retail-staff-row').filter({hasText:cashierEmail}).locator('.retail-staff-status')).toHaveText('বন্ধ');
  await page.getByRole('button',{name:'লগআউট'}).click();
  await page.getByLabel('ইমেইল').fill(cashierEmail);
  await page.getByLabel('পাসওয়ার্ড').fill(password);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await expect(page.getByText('দোকান পাওয়া যায়নি')).toBeVisible();
});

test('mobile viewport keeps cashier billing usable',async({page})=>{
  test.setTimeout(90_000);
  const tag=randomUUID().replaceAll('-','').slice(0,9);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Mobile Owner');
  await page.getByLabel('দোকানের নাম').fill('Mobile QA');
  await page.getByLabel('ইমেইল').fill('mobile-'+tag+'@example.invalid');
  await page.getByLabel('পাসওয়ার্ড').fill(['Local','Pass','99'].join(''));
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink('mobile-'+tag+'@example.invalid','verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page.locator('.mobile-app-header')).toBeVisible();
  await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
  await expect(page.locator('.pos-mobile-checkout')).toBeVisible();
  await expect(page.locator('.pos-workspace')).toBeVisible();
  await page.getByRole('button',{name:'বারকোড স্ক্যান',exact:true}).click();
  await expect(page.locator('#scan-product-code')).toBeFocused();
  await page.getByRole('button',{name:'পণ্য খুঁজুন',exact:true}).click();
  const withinScreen=async()=>page.evaluate(()=>({screen:document.documentElement.clientWidth,content:document.documentElement.scrollWidth}));
  let viewport=await withinScreen();expect(viewport.content).toBeLessThanOrEqual(viewport.screen+1);
  await page.getByLabel('পণ্যের নাম').fill('মোবাইল টেস্ট');
  await page.getByLabel('দাম').fill('42.50');
  await page.getByRole('button',{name:'আইটেম 1 বাড়ান'}).click();
  await expect(page.locator('.pos-mobile-grand')).toContainText('৳85.00');
  await page.getByRole('button',{name:'আইটেম 1 কমান'}).click();
  await page.getByLabel('পেমেন্ট পদ্ধতি').selectOption('MANUAL_MOBILE');
  await expect(page.locator('.pos-mobile-checkout')).toContainText('মোবাইল ব্যাংকিং');
  await page.getByLabel('গ্রাহকের নাম').fill('QA Mobile Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','83457962'].join(''));
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:test.info().outputPath('ozzyl-billing-redesign-mobile.png')});
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  await expectThermalReceiptPreview(page,'৳42.50');
  await page.getByRole('dialog',{name:'রসিদ'}).getByRole('button',{name:'বন্ধ'}).click();

  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'ড্যাশবোর্ড'}).click();
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:test.info().outputPath('mobile-dashboard-390.png')});
  await page.getByRole('navigation',{name:'মোবাইল নেভিগেশন'}).getByRole('button',{name:'সম্পূর্ণ রিপোর্ট',exact:true}).click();
  await expect(page.getByRole('heading',{name:'দোকানের সম্পূর্ণ হিসাব'})).toBeVisible();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:test.info().outputPath('mobile-reports-390.png')});
  await page.getByRole('button',{name:'বিল হিসাব'}).click();
  await expect(page.getByRole('heading',{name:'আমার আজকের হিসাব'})).toBeVisible();
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:test.info().outputPath('mobile-history-390.png')});
  for(const [name,heading,file] of [
    ['পণ্য তালিকা','পণ্য তালিকা','mobile-products-390.png'],
    ['কর্মচারী','কর্মচারী','mobile-staff-390.png'],
    ['দোকান ও বিল ডিজাইন','দোকান ও বিল ডিজাইন','mobile-invoice-studio-390.png']
  ] as const){
    await page.getByRole('button',{name:'আরও মোবাইল মেনু'}).click();
    await page.getByRole('dialog',{name:'মোবাইল মেনু'}).getByRole('button',{name}).click();
    await expect(page.getByRole('heading',{level:1,name:heading})).toBeVisible();
    viewport=await withinScreen();expect(viewport.content).toBeLessThanOrEqual(viewport.screen+1);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:test.info().outputPath(''+file)});
  }
  await page.setViewportSize({width:320,height:700});
  viewport=await withinScreen();expect(viewport.content).toBeLessThanOrEqual(viewport.screen+1);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  viewport=await withinScreen();expect(viewport.content).toBeLessThanOrEqual(viewport.screen+1);
});
