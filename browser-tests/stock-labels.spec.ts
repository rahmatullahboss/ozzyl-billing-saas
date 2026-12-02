import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect,devices,type Page} from '@playwright/test';
import {observeThermalRaster,expectThermalRaster} from './helpers/thermal-raster-evidence.js';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

async function ownerSetup(page:Page){
  const tag=randomUUID().slice(0,10),email='labels-'+tag+'@example.invalid';
  // Use the canonical public Landing Page signup flow (not the retired home button).
  await page.goto('/signup#signup');
  await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
  await page.getByLabel('নাম',{exact:true}).fill('Stock Owner');
  await page.getByLabel('দোকানের নাম').fill('QA Labels '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('a'.repeat(16));
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
}
async function makeProduct(page:Page,name:string,sku:string,pieces:number){
  await page.getByLabel('পণ্যের নাম').fill(name);
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill(sku);
  // Current catalog form includes unit-specific sale price in the label.
  await page.locator('.catalog-pricing-fields input').nth(1).fill('45.50');
  await page.getByLabel('পিস হিসেবে স্টক ট্র্যাক করুন').check();
  await page.getByLabel('প্রাথমিক স্টক').fill(String(pieces));
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.locator('.catalog-item').filter({hasText:name})).toBeVisible();
}
function getDimensions(pdf:Buffer){
  return [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/g)]
    .map(m=>({w:Number(m[1]),h:Number(m[2])}));
}
const pt=mm=>mm*72/25.4;
test('Desktop owner: 6-piece 38×25 labels, custom 50×30, batch, scanner and exact stock',async({page,context,browser})=>{
  test.setTimeout(80_000); // Full desktop print + billing + mobile journey is longer than a focused test.
  await ownerSetup(page);
  await makeProduct(page,'টেস্ট পানি ১ লিটার','WATER-PW',6);
  await makeProduct(page,'টেস্ট বিস্কুট','BISCUIT-PW',10);
  await expect(page.getByText('স্টক 6 পিস')).toBeVisible();
  await expect(page.locator('.catalog-overview-card')).toHaveCount(3);
  await expect(page.locator('.catalog-item')).toHaveCount(2);
  const layout=await page.evaluate(()=>{
    const form=document.querySelector('.catalog-form-panel')!.getBoundingClientRect();
    const list=document.querySelector('.catalog-list-panel')!.getBoundingClientRect();
    const content=document.querySelector('.catalog-list-panel')! as HTMLElement;
    return {formWidth:form.width,listWidth:list.width,overflow:content.scrollWidth>content.clientWidth+2};
  });
  expect(layout.listWidth).toBeGreaterThan(layout.formWidth);
  expect(layout.overflow).toBe(false);
  const status=page.locator('.catalog-filter-row');
  await status.getByRole('button',{name:/বন্ধ/}).click();
  await expect(page.locator('.catalog-item')).toHaveCount(0);
  await status.getByRole('button',{name:/সব/}).click();
  await expect(page.locator('.catalog-item')).toHaveCount(2);
  await page.screenshot({path:test.info().outputPath('ozzyl-catalog-refresh-desktop.png'),fullPage:true});
  const productA=page.locator('.catalog-item').filter({hasText:'টেস্ট পানি ১ লিটার'});
  const code=(await productA.locator('.stock-product-meta').innerText()).match(/O\d{6,12}/)?.[0];
  expect(code).toMatch(/^O\d{6,12}$/);
  await productA.getByRole('button',{name:'বারকোড / লেবেল প্রিন্ট'}).click();
  const modal=page.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'});
  await expect(modal).toContainText(/মোট\s*[৬6]\s*টি লেবেল/);
  await expect(modal.getByText('38 × 25 মিমি · Code 128')).toBeVisible();
  await expect(modal.getByLabel('লেবেলের মাপ')).toHaveCount(0);
  await modal.getByRole('button',{name:'সেটিংস পরিবর্তন'}).click();
  await expect(modal.getByLabel('লেবেলের মাপ')).toHaveValue('38x25');
  const trueSize=modal.locator('.stock-true-size');
  const box=await trueSize.evaluate(el=>({width:getComputedStyle(el).width,height:getComputedStyle(el).height,inlineWidth:(el as HTMLElement).style.width,inlineHeight:(el as HTMLElement).style.height}));
  expect(box.inlineWidth).toBe('38mm');expect(box.inlineHeight).toBe('25mm');
  const pop=page.waitForEvent('popup');
  await modal.getByRole('button',{name:'HTML প্রিন্ট (ফলোব্যাক)'}).click();
  const labelPage=await pop;
  await labelPage.waitForLoadState();
  expect(await labelPage.locator('.label').count()).toBe(6);
  const pdf=await labelPage.pdf({preferCSSPageSize:true,printBackground:true});
  const pages=getDimensions(pdf);
  expect(pages.length).toBeGreaterThan(0);
  expect(Math.abs(pages[0].w-pt(38))).toBeLessThan(2);
  expect(Math.abs(pages[0].h-pt(25))).toBeLessThan(2);
  await labelPage.close();
  await modal.getByRole('spinbutton',{name:'প্রস্থ (মিমি)'}).fill('50');
  await modal.getByRole('spinbutton',{name:'উচ্চতা (মিমি)'}).fill('30');
  await modal.getByLabel('টেস্ট পানি ১ লিটার লেবেল সংখ্যা').fill('10');
  page.once('dialog',d=>d.accept());
  const customPopup=page.waitForEvent('popup');
  await modal.getByRole('button',{name:'HTML প্রিন্ট (ফলোব্যাক)'}).click();
  const custom=await customPopup;await custom.waitForLoadState();
  expect(await custom.locator('.label').count()).toBe(10);
  const boxes=getDimensions(await custom.pdf({preferCSSPageSize:true,printBackground:true}));
  expect(Math.abs(boxes[0].w-pt(50))).toBeLessThan(2);
  expect(Math.abs(boxes[0].h-pt(30))).toBeLessThan(2);
  await custom.close();
  await modal.getByLabel('কোডের ধরন').selectOption('QR');
  await modal.getByLabel('প্রিন্টার DPI').selectOption('300');
  await modal.getByRole('checkbox',{name:'SKU'}).check();
  await modal.getByRole('checkbox',{name:/বিক্র[য়য়] মূল্য/}).uncheck();
  await modal.getByRole('button',{name:'দোকানের সেটিংস সেভ করুন'}).click();
  await expect(modal.getByLabel('লেবেলের মাপ')).toHaveCount(0);
  await expect(modal).toContainText('50 × 30 মিমি · QR');
  await modal.getByRole('button',{name:'বন্ধ',exact:true}).click();
  await productA.getByRole('button',{name:'বারকোড / লেবেল প্রিন্ট'}).click();
  const reopened=page.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'});
  await expect(reopened).toContainText('50 × 30 মিমি · QR');
  await expect(reopened.getByLabel('লেবেলের মাপ')).toHaveCount(0);
  await reopened.getByRole('button',{name:'সেটিংস পরিবর্তন'}).click();
  await expect(reopened.getByLabel('কোডের ধরন')).toHaveValue('QR');
  await expect(reopened.getByLabel('প্রিন্টার DPI')).toHaveValue('300');
  await expect(reopened.getByRole('checkbox',{name:'SKU'})).toBeChecked();
  await expect(reopened.getByRole('checkbox',{name:/বিক্র[য়য়] মূল্য/})).not.toBeChecked();
  await reopened.getByRole('button',{name:'বন্ধ',exact:true}).click();
  const second=page.locator('.catalog-item').filter({hasText:'টেস্ট বিস্কুট'});
  await productA.getByLabel('টেস্ট পানি ১ লিটার নির্বাচন').check();
  await second.getByLabel('টেস্ট বিস্কুট নির্বাচন').check();
  await page.getByRole('button',{name:'নির্বাচিত পণ্যের লেবেল ব্যাচ'}).click();
  await expect(page.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'})).toContainText(/মোট\s*[১1][৬6]\s*টি লেবেল/);
  await page.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'}).getByRole('button',{name:'বন্ধ',exact:true}).click();
  // Printing the same barcode never affects on-hand stock.
  await expect(productA).toContainText('স্টক 6 পিস');
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  await page.getByLabel('বারকোড স্ক্যান').fill(code!);
  await page.getByLabel('বারকোড স্ক্যান').press('Enter');
  await expect(page.getByLabel('পণ্যের নাম').first()).toHaveValue('টেস্ট পানি ১ লিটার');
  await page.getByLabel('বারকোড স্ক্যান').fill(code!);
  await page.getByLabel('বারকোড স্ক্যান').press('Enter');
  await expect(page.getByLabel('পরিমাণ').first()).toHaveValue('2');
  await page.getByLabel('গ্রাহকের নাম').fill('Stock Buyer');
  await page.getByLabel(/গ্রাহকের মোবাইল/).fill(['017','39284657'].join(''));
  await observeThermalRaster(page);
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  await expectThermalRaster(page,['টেস্ট পানি ১ লিটার','৳91.00']);
  await page.getByRole('dialog',{name:'রসিদ'}).getByRole('button',{name:'বন্ধ',exact:true}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await expect(page.locator('.catalog-item').filter({hasText:'টেস্ট পানি ১ লিটার'})).toContainText('স্টক 4 পিস');
  // Explicit, owner-confirmed resumption avoids an accidental reliance on a stale balance.
  await productA.getByRole('button',{name:'টেস্ট পানি ১ লিটার সম্পাদনা'}).click();
  await page.getByLabel('পিস হিসেবে স্টক ট্র্যাক করুন').uncheck();
  await expect(page.getByText(/4 পিস\. স্টক OFF করলে আগের পরিমাণ সংরক্ষিত থাকবে/)).toBeVisible();
  await page.getByRole('button',{name:'পরিবর্তন সেভ করুন'}).click();
  await expect(productA).toContainText(/স্টক ট্র্যাক হ[য়য়] না/);
  await productA.getByRole('button',{name:'টেস্ট পানি ১ লিটার সম্পাদনা'}).click();
  await page.getByLabel('পিস হিসেবে স্টক ট্র্যাক করুন').check();
  await expect(page.getByRole('alert').filter({hasText:/স্টক আবার চালু/})).toContainText(/4 পিস/);
  await expect(page.getByRole('button',{name:'পরিবর্তন সেভ করুন'})).toBeDisabled();
  await page.getByLabel(/বাস্তব স্টক মিল/).check();
  await page.getByRole('button',{name:'পরিবর্তন সেভ করুন'}).click();
  await expect(productA).toContainText('স্টক 4 পিস');
  await expect(page.getByText(/স্টক ট্র্যাকিং চালু হ[য়য়]েছে/)).toBeVisible();
  // Reuse the VERIFIED owner session on an independent Chromium mobile-device context.
  // Creating a new shop per mobile check would incorrectly exhaust public signup rate limits.
  const mobile=await browser.newContext({...devices['Pixel 7'],storageState:await context.storageState()});
  const mobilePage=await mobile.newPage();
  try{
    await mobilePage.goto('/');
    await mobilePage.locator('.mobile-bottom-nav button').last().click(); // Current responsive More tab
    await mobilePage.getByRole('dialog',{name:'মোবাইল মেনু'}).getByRole('button',{name:'পণ্য তালিকা'}).click();
    await expect(mobilePage.locator('.catalog-form-panel form')).toHaveCount(0);
    await expect(mobilePage.getByRole('button',{name:'নতুন পণ্য যোগ করুন'})).toBeVisible();
    const mobileSize=await mobilePage.evaluate(()=>({viewport:document.documentElement.clientWidth,content:document.documentElement.scrollWidth}));
    expect(mobileSize.content).toBeLessThanOrEqual(mobileSize.viewport+1);
    await mobilePage.screenshot({path:test.info().outputPath('ozzyl-catalog-refresh-mobile.png')});
    await mobilePage.getByRole('button',{name:'নতুন পণ্য যোগ করুন'}).click();
    await expect(mobilePage.locator('.catalog-form-panel form')).toBeVisible();
    await mobilePage.locator('.catalog-form-toggle').click();
    await expect(mobilePage.locator('.catalog-form-panel form')).toHaveCount(0);
    await mobilePage.locator('.catalog-item').filter({hasText:'টেস্ট বিস্কুট'}).getByRole('button',{name:'বারকোড / লেবেল প্রিন্ট'}).click();
    const modal=mobilePage.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'});
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel('টেস্ট বিস্কুট লেবেল সংখ্যা')).toHaveValue('10');
    await expect(modal.getByRole('spinbutton',{name:'প্রস্থ (মিমি)'})).toHaveCount(0);
    await modal.getByRole('button',{name:'সেটিংস পরিবর্তন'}).click();
    await modal.getByRole('spinbutton',{name:'প্রস্থ (মিমি)'}).fill('50');
    await modal.getByRole('spinbutton',{name:'উচ্চতা (মিমি)'}).fill('30');
    await expect(modal.getByText(/লেবেলের মাপ 50 × 30 মিমি/)).toBeVisible();
    await expect(modal.getByRole('button',{name:'HTML প্রিন্ট (ফলোব্যাক)'})).toBeEnabled();
  }finally{await mobile.close();}
});

