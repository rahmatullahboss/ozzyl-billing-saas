import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('public language switch updates landing copy and persists across reload and login',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toContainText('বিলিংয়ের ঝামেলা কমান');
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await expect(page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Features',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await page.goto('/login');
  await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible();
  await page.getByRole('combobox',{name:'Language'}).selectOption('bn');
  await expect(page.locator('html')).toHaveAttribute('lang','bn-BD');
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
});

test('mobile viewport can change language from public landing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
});

test('public header stays inside narrow viewport in either language',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await page.goto('/');
  for(const value of ['bn','en'] as const){
    await page.locator('.lp-header-actions .ozzyl-language-picker select').selectOption(value);
    await expect(page.locator('.lp-header-actions .ozzyl-language-picker select')).toHaveAttribute('aria-label',value==='bn'?'ভাষা':'Language');
    await expect(page.locator('html')).toHaveAttribute('lang',value==='bn'?'bn-BD':'en');
    const width=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth}));
    expect(width.document).toBeLessThanOrEqual(width.viewport+1);
    const picker=await page.locator('.lp-header-actions .ozzyl-language-picker').boundingBox();
    expect(picker).not.toBeNull();
    expect(picker!.x).toBeGreaterThanOrEqual(0);
    expect(picker!.x+picker!.width).toBeLessThanOrEqual(321);
  }
});


// Real authenticated, server-backed transaction: translation must change the UI,
// not the tenant, payment, invoice amount or issued receipt.
test('authenticated mobile owner bills and views receipt in English after switching from Bangla',async({page})=>{
  test.setTimeout(90_000);
  const tag=randomUUID().replaceAll('-','').slice(0,10);
  const email='i18n-mobile-'+tag+'@example.invalid';
  await page.setViewportSize({width:390,height:844});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Locale QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Locale QA Shop');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('LocaleTestPassword93');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  await page.getByRole('button',{name:'মেনু খুলুন'}).click();
  await page.getByRole('dialog',{name:'মোবাইল মেনু'}).getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('navigation',{name:'Mobile navigation'})).toBeVisible();
  await page.getByRole('button',{name:'Close menu'}).click();
  await expect(page.getByRole('heading',{name:'Create new bill'})).toBeVisible();

  await page.getByLabel('Product name').fill('English QA soap');
  await page.getByLabel('Price',{exact:true}).fill('19.75');
  await page.getByLabel('Customer name').fill('English QA Buyer');
  await page.getByLabel('Customer mobile number').fill('01783457962');
  await expect(page.locator('.pos-mobile-grand')).toContainText('৳19.75');
  await page.getByRole('button',{name:'Confirm bill'}).click();
  const receipt=page.getByRole('dialog',{name:'Receipt'});
  const raster=receipt.getByRole('img',{name:/Exact Bluetooth receipt bitmap preview/});
  await expect(raster).toBeVisible();
  await expect(raster).toHaveAttribute('alt',/Total ৳19\.75/);
  await expect.poll(()=>raster.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.print-only .thermal-raster-paper')).toHaveAttribute('src',await raster.getAttribute('src')??'');
  await page.getByRole('dialog',{name:'Receipt'}).getByRole('button',{name:'Close'}).click();

  await expect(page.getByRole('navigation',{name:'Mobile navigation'}).getByRole('button',{name:'Reports',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('navigation',{name:'Mobile navigation'})).toBeVisible();
  expect((await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))).toBeLessThanOrEqual(1);
});


test('dealer public pages switch both languages, preserve disclaimers and keep application fail-closed on mobile',async({page})=>{
  await page.goto('/dealers');
  await expect(page.getByRole('heading',{level:1})).toContainText('ডিলারশিপ নিন');
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Become an Ozzyl Billing dealer');
  await expect(page.getByRole('navigation',{name:'Dealership navigation'})).toBeVisible();
  await expect(page.locator('.dl-benefit-grid .dl-card')).toHaveCount(8);
  await expect(page.locator('.dl-faq-list details')).toHaveCount(7);
  await expect(page.getByText('No earnings or commission payout is guaranteed.',{exact:false})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await expect(page.getByRole('heading',{level:1})).toContainText('Become an Ozzyl Billing dealer');
  await page.getByRole('button',{name:'Open menu'}).click();
  const menu=page.getByRole('navigation',{name:'Mobile dealership navigation'});
  await expect(menu.getByRole('combobox',{name:'Language'})).toBeVisible();
  await menu.getByRole('combobox',{name:'Language'}).selectOption('bn');
  await expect(page.getByRole('heading',{level:1})).toContainText('ডিলারশিপ নিন');
  const width=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
  expect(width.doc).toBeLessThanOrEqual(width.viewport+1);
  await page.locator('#dl-mobile-menu').getByRole('link',{name:'যোগাযোগ / আবেদন'}).click();
  await expect(page.getByRole('heading',{level:1,name:'অনলাইন আবেদন এখনো চালু হয়নি'})).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,nofollow');
  await page.getByRole('button',{name:'মেনু খুলুন'}).click();
  await page.getByRole('navigation',{name:'মোবাইল ডিলারশিপ নেভিগেশন'}).getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.getByRole('heading',{level:1,name:'Online applications are not available yet'})).toBeVisible();
});


test('About and Security information follows selected language without publishing legal drafts',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/about');
  await expect(page.getByRole('heading',{level:1,name:'দোকানের বিলিং, আরও সহজে'})).toBeVisible();
  await page.locator('.obp-header-actions').getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.getByRole('heading',{level:1,name:'Simpler billing for your shop'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Site information & policies'})).toBeVisible();
  await expect(page.getByText('Ordinary POS receipts are not substitutes for NBR-approved VAT/EFD invoices.',{exact:false})).toBeVisible();
  await page.goto('/security');
  await expect(page.getByRole('heading',{level:1,name:'Shop data within defined access boundaries'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'How access is controlled'})).toBeVisible();
  await page.goto('/privacy');
  await expect(page.getByRole('heading',{level:1,name:'Approved policies are not published yet'})).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,nofollow');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  const w=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
  expect(w.doc).toBeLessThanOrEqual(w.viewport+1);
});
