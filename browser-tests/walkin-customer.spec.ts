import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('owner enables walk-in; anonymous full-paid receipt needs no fake customer',async({page})=>{
  const token=randomUUID().slice(0,9),email='walkin-'+token+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Walkin QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Walkin QA '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Walkin-2026-Pass123');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page.getByLabel('Walk-in বিক্রি অনুমোদন')).not.toBeChecked();
  await expect(page.getByLabel('নাম ছাড়া Walk-in Customer')).toHaveCount(0);
  await page.getByLabel('Walk-in বিক্রি অনুমোদন').click();
  await expect(page.getByLabel('Walk-in বিক্রি অনুমোদন')).toBeChecked();
  await expect(page.getByLabel('নাম ছাড়া Walk-in Customer')).toBeVisible();
  await page.getByLabel('নাম ছাড়া Walk-in Customer').check();
  await expect(page.getByText('Walk-in Customer',{exact:true})).toBeVisible();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveCount(0);
  await page.getByLabel('পণ্যের নাম').first().fill('Walkin service '+token);
  await page.getByLabel('দাম').first().fill('125');
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).first().click();
  await expect(page.getByText(/বিল #[0-9]+ নিরাপদে সেভ হয়েছে/)).toBeVisible();
});
