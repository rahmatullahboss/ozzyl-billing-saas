import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('Scanner HID adds repeated products without requiring search focus, and protects customer entry',async({page})=>{
  const tag=randomUUID().slice(0,9);
  const email='scan-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('HID QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Scanner QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Scan-QA-Owner-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByLabel('পণ্যের নাম').fill('Scanner Test Brick');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('SCAN-BRICK');
  await page.locator('.catalog-pricing-fields input').nth(1).fill('13.30');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.locator('.catalog-item').filter({hasText:'Scanner Test Brick'})).toBeVisible();
  const item=page.locator('.catalog-item').filter({hasText:'Scanner Test Brick'});
  const code=(await item.locator('.stock-product-meta').innerText()).match(/O\d{6,12}/)?.[0];
  expect(code).toMatch(/^O\d{6,12}$/);

  await page.getByRole('button',{name:'নতুন বিল'}).click();
  const title=page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'});
  await title.click();
  await page.keyboard.type(code!,{delay:12});
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('পণ্যের নাম').first()).toHaveValue('Scanner Test Brick');
  await title.click();
  await page.keyboard.type(code!,{delay:12});
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('পরিমাণ').first()).toHaveValue('2');

  const customerName=page.getByLabel('গ্রাহকের নাম');
  await customerName.focus();
  await page.keyboard.type(code!,{delay:12});
  await page.keyboard.press('Enter');
  await expect(customerName).toHaveValue(code);
  await expect(page.getByLabel('পরিমাণ').first()).toHaveValue('2');

  await title.click();
  await page.keyboard.press('F8');
  await expect(page.getByLabel('বারকোড স্ক্যান')).toBeFocused();
  await page.getByLabel('বারকোড স্ক্যান').fill(code!);
  await page.getByLabel('বারকোড স্ক্যান').press('Enter');
  await expect(page.getByLabel('পরিমাণ').first()).toHaveValue('3');
});
