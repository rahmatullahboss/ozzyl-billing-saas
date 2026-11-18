import {test,expect} from '@playwright/test';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

async function registerSyntheticShop(page:import('@playwright/test').Page){
  const id=randomUUID().replaceAll('-','').slice(0,12);
  const email='r10-browser-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('R10 QA Owner');
  await page.getByLabel('দোকানের নাম').fill('R10 Isolated '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('R10-Isolated-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
}

test('R10 real browser: 320px and 390px checkout, accessible controls and receipt print state',async({page})=>{
  test.setTimeout(90_000);
  await registerSyntheticShop(page);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:820});
    await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
    const metrics=await page.evaluate(()=>({
      body:document.documentElement.scrollWidth,
      viewport:document.documentElement.clientWidth
    }));
    expect(metrics.body,'Unexpected horizontal overflow at '+width).toBeLessThanOrEqual(metrics.viewport+1);
    await expect(page.getByRole('button',{name:'বিল কনফার্ম করুন'})).toBeVisible();
    await expect(page.getByLabel('পণ্যের নাম').first()).toBeVisible();
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('পণ্যের নাম').first().fill('R10 Accessible Item');
  await page.getByLabel('দাম').first().fill('37.25');
  await expect(page.locator('.grand-total')).toContainText('৳37.25');
  await page.getByLabel('গ্রাহকের নাম').fill('Retail QA Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','34596872'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const receipt=page.getByRole('dialog',{name:'রসিদ'});
  await expect(receipt).toBeVisible();
  // POS80 now renders the *actual* 203-dpi thermal bitmap, not receipt DOM
  // rows. Preserve amount proof at checkout and verify print/preview parity.
  const raster=receipt.locator('.thermal-raster-preview');
  await expect(raster).toBeVisible();
  await expect.poll(()=>raster.evaluate((img:HTMLImageElement)=>
    img.complete&&img.naturalWidth>0&&img.src.startsWith('data:image/'))).toBe(true);
  const previewSrc=await raster.getAttribute('src');
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.print-only')).toBeVisible();
  await expect(page.locator('.thermal-raster-paper')).toHaveAttribute('src',previewSrc!);
  await page.emulateMedia({media:'screen'});
  await expect(receipt.getByRole('button',{name:'বন্ধ'})).toBeVisible();
  expect(errors).toEqual([]);
  await receipt.getByRole('button',{name:'বন্ধ'}).click();
  await page.setViewportSize({width:1280,height:800});
  // Same authenticated synthetic tenant: avoid flaky second signup/page startup.
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  const selection=page.getByLabel('কাগজের মাপ');
  await expect(selection).toBeVisible();
  await expect(page.getByLabel('কাগজের মাপ')).toHaveValue('POS80');
  for(const [paper,selector] of [
    ['POS58','.invoice-settings-preview .invoice-thermal'],
    ['POS80','.invoice-settings-preview .invoice-thermal'],
    ['A4','.invoice-settings-preview .invoice-premium'],
    ['A5','.invoice-settings-preview .invoice-premium']
  ] as const){
    if(paper==='A4')await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
    await selection.selectOption(paper);
    const preview=page.locator(selector);
    await expect(preview,paper+' preview should render').toBeVisible();
    await expect(preview.locator('.r-total strong')).toBeVisible();
    const amount=await preview.locator('.r-total strong').first().innerText();
    expect(amount).toContain('795.00');
  }
  await page.reload();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await expect(page.getByLabel('কাগজের মাপ')).toHaveValue('POS80');
});
