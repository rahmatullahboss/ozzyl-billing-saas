import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('last-mile dark billing, blank quick-add and upload controls are readable',async({page})=>{
  test.setTimeout(110_000);
  const tag=randomUUID().slice(0,8);
  const email='ui-dark-last-'+tag+'@example.invalid';
  await page.addInitScript(()=>window.localStorage.setItem('ozzyl.pos.theme.v1','dark'));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Dark Polish QA');
  await page.getByLabel('দোকানের নাম').fill('Dark Polish '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Dark-Polish-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await page.goto('/app/billing');
  await expect(page.locator('.pos-line').first()).toBeVisible();
  const values=await page.evaluate(()=>{
    const style=(s:string)=>getComputedStyle(document.querySelector(s)!);
    return {
      cartBg:style('.pos-line').backgroundColor,
      cartInk:style('.pos-line').color,
      emptyQuickDisplay:style('.pos-quick-panel').display,
      confirmDisabled:(document.querySelector('.pos-mobile-confirm') as HTMLButtonElement)?.disabled,
      confirmBg:style('.pos-mobile-confirm').backgroundColor,
      overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
    };
  });
  console.log('DARK_LAST_BILLING '+JSON.stringify(values));
  expect(values.cartBg).toBe('rgb(25, 57, 67)');
  expect(values.emptyQuickDisplay).toBe('none');
  expect(values.confirmDisabled).toBe(true);
  expect(values.confirmBg).toBe('rgb(53, 93, 96)');
  expect(values.overflow).toBeLessThanOrEqual(1);
  await page.screenshot({path:'test-results/dark-last-mile-billing-mobile.png',animations:'disabled'});
  await page.goto('/app/branding');
  const upload=page.locator('.app input[type="file"]').first();
  await expect(upload).toBeVisible();
  const uploadStyle=await upload.evaluate(el=>{
    const base=getComputedStyle(el);
    const selector=getComputedStyle(el,'::file-selector-button');
    return {bg:base.backgroundColor,ink:base.color,buttonBg:selector.backgroundColor,buttonInk:selector.color};
  });
  console.log('DARK_LAST_UPLOAD '+JSON.stringify(uploadStyle));
  expect(uploadStyle.bg).toBe('rgb(16, 45, 54)');
  expect(uploadStyle.ink).toBe('rgb(234, 248, 244)');
  expect(uploadStyle.buttonBg).toBe('rgb(33, 71, 79)');
  await page.screenshot({path:'test-results/dark-last-mile-branding-mobile.png',animations:'disabled'});

  await page.setViewportSize({width:1366,height:840});
  await page.goto('/app/dashboard');
  await expect(page.locator('.saas-kpi').first()).toBeVisible();
  const corner=await page.locator('.saas-kpi').first().evaluate(el=>getComputedStyle(el,'::after').backgroundColor);
  console.log('DARK_KPI_CORNER '+corner);
  expect(corner).toBe('rgb(39, 87, 79)');
  await page.screenshot({path:'test-results/dark-last-mile-dashboard-desktop.png',animations:'disabled'});
});
