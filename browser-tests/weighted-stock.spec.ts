import {test,expect,type Page} from '@playwright/test';
import {observeThermalRaster,expectThermalRaster} from './helpers/thermal-raster-evidence.js';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

async function setup(page:Page){
  const tag=randomUUID().slice(0,10),email='weight-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
  await page.getByLabel('নাম',{exact:true}).fill('Weight QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Weight QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('v'.repeat(16));
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
}

test('shop owner creates 5 kg loose dates, sells 100 g and sees 4.9 kg stock',async({page})=>{
  await setup(page);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByLabel('পণ্যের নাম').fill('মরিয়ম খেজুর QA');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('DATES-WEIGHT-QA');
  await page.getByLabel('বিক্রয়ের ইউনিট').selectOption('KG');
  await page.getByLabel('বিক্রয় মূল্য (৳) / কেজি').fill('800');
  await page.getByLabel('ইউনিট অনুযায়ী স্টক ট্র্যাক করুন').check();
  await page.getByLabel('প্রাথমিক স্টক').fill('5');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.getByText('পণ্য সেভ হয়েছে; এখন বিলে ব্যবহার করা যাবে।')).toBeVisible();
  const product=page.locator('.catalog-item').filter({hasText:'মরিয়ম খেজুর QA'});
  await expect(product).toContainText('স্টক 5 কেজি');
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  const select=page.getByLabel('সেভ করা পণ্য').first();
  const productId=await select.locator('option',{hasText:'মরিয়ম খেজুর QA'}).getAttribute('value');
  expect(productId).toBeTruthy();
  await select.selectOption(productId!);
  await page.getByLabel('দ্রুত পরিমাণ').first().selectOption('0.100');
  await expect(page.getByLabel('পরিমাণ').first()).toHaveValue('0.100');
  await page.getByLabel('গ্রাহকের নাম').fill('Weight Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
  await observeThermalRaster(page);
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const receipt=page.getByRole('dialog',{name:'রসিদ'});
  await expectThermalRaster(page,['100 গ্রাম','৳80.00']);
  await receipt.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await expect(page.locator('.catalog-item').filter({hasText:'মরিয়ম খেজুর QA'})).toContainText('স্টক 4.9 কেজি');
});
