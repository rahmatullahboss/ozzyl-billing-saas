import {test,expect} from '@playwright/test';
import {observeThermalRaster,expectThermalRaster} from './helpers/thermal-raster-evidence.js';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('owner imports fractional-KG CSV, sells 100 grams and stock decreases exactly',async({page})=>{
  const tag=randomUUID().slice(0,10),email='weightcsv-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('CSV Weight Owner');
  await page.getByLabel('দোকানের নাম').fill('CSV Weight '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('B'.repeat(16));
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByRole('button',{name:'CSV দিয়ে পণ্য আমদানি করুন'}).click();
  const csv='name,sku,unit_price,track_stock,initial_stock,cost_price,category,unit_code\n'+
    'খেজুর '+tag+',DATES-'+tag+',800.00,true,5.500,510.00,,KG\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'measured.csv',mimeType:'text/csv',buffer:Buffer.from(csv)
  });
  await expect(page.getByRole('heading',{name:/প্রিভিউ: [1১] সারি/})).toBeVisible();
  await expect(page.locator('.catalog-csv-preview')).toContainText('5.5 কেজি');
  await expect(page.locator('.catalog-csv-preview')).toContainText('৳800.00 / কেজি');
  await page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (১)'}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল: ১ টি পণ্য/)).toBeVisible();
  await expect(page.locator('.catalog-item').filter({hasText:'খেজুর '+tag})).toContainText('স্টক 5.5 কেজি');
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  const chosen=page.getByLabel('সেভ করা পণ্য').first();
  const productId=await chosen.locator('option',{hasText:'খেজুর '+tag}).getAttribute('value');
  expect(productId).toBeTruthy();
  await chosen.selectOption(productId!);
  await page.getByLabel('দ্রুত পরিমাণ').first().selectOption('0.100');
  await page.getByLabel('গ্রাহকের নাম').fill('Weight CSV Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
  await observeThermalRaster(page);
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const receipt=page.getByRole('dialog',{name:'রসিদ'});
  await expectThermalRaster(page,['100 গ্রাম','৳80.00']);
  await receipt.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await expect(page.locator('.catalog-item').filter({hasText:'খেজুর '+tag})).toContainText('স্টক 5.4 কেজি');
});
