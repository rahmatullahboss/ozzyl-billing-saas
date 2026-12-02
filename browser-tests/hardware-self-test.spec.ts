import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('owner hardware setup self-test runs entirely in browser without an invoice or payment',async({page})=>{
  const tag=randomUUID().slice(0,9);
  let financialPosts=0;
  await page.route('**/api/shops/*/bills',async route=>{
    if(route.request().method()==='POST')financialPosts++;
    await route.continue();
  });
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Self Test QA');
  await page.getByLabel('দোকানের নাম').fill('Device Test Shop '+tag);
  await page.getByLabel('ইমেইল').fill('device-test-'+tag+'@example.invalid');
  await page.getByLabel('পাসওয়ার্ড').fill('Device-Test-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink('device-test-'+tag+'@example.invalid','verify'));
  await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();

  const selfTest=page.getByRole('region',{name:'প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা'});
  await expect(selfTest).toBeVisible();
  await selfTest.getByLabel('স্ক্যানারের ইনপুট').fill('O12345678');
  await selfTest.getByLabel('স্ক্যানারের ইনপুট').press('Enter');
  await expect(selfTest.getByRole('status').first()).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ১');
  await expect(selfTest).toContainText('সর্বশেষ ইনপুটের দৈর্ঘ্য: ৯ অক্ষর');
  await expect(selfTest.getByLabel('স্ক্যানারের ইনপুট')).toHaveValue('');
  await selfTest.getByLabel('স্ক্যানারের ইনপুট').fill('O12345678');
  await selfTest.getByLabel('স্ক্যানারের ইনপুট').press('Tab');
  await expect(selfTest.getByRole('status').first()).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ২');
  await expect(selfTest.getByLabel('স্ক্যানারের ইনপুট')).toHaveValue('');
  await selfTest.getByRole('button',{name:'পরিষ্কার করুন'}).click();
  await expect(selfTest.getByRole('status').first()).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ০');

  for (const [paper,cssSize] of [['POS80','80mm 150mm'],['POS58','58mm 150mm'],['A5','A5']] as const){
    if(paper==='A5')await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
    await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption(paper);
    const popupPromise=page.waitForEvent('popup');
    await selfTest.getByRole('button',{name:'নমুনা প্রিন্ট উইন্ডো খুলুন'}).click();
    const popup=await popupPromise;
    await expect(popup.locator('main')).toContainText('এটি কোনো আসল বিল নয়');
    await expect(popup.locator('main')).toContainText('কাগজ, কলম, চা');
    await expect(popup.locator('main')).toContainText('Sample / NOT A SALE');
    expect(await popup.locator('style').evaluate(element=>element.textContent)).toContain('size:'+cssSize);
    await expect(popup.getByRole('button',{name:'এই নমুনা প্রিন্ট করুন'})).toBeVisible();
    await popup.close();
  }
  expect(financialPosts).toBe(0);
  await expect(selfTest).toContainText('কোনো বিল, পেমেন্ট বা স্টক পরিবর্তন হবে না');
});
