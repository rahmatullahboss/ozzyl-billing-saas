import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('direct public signup link opens create-store form',async({page})=>{
  await page.goto('/#signup');
  await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
  await expect(page.getByLabel('দোকানের নাম')).toBeVisible();
});

test('email verification + password reset from real browser',async({page})=>{
  const tag=randomUUID().slice(0,10);
  const address='recovery-'+tag+'@example.invalid';
  const firstPassword=['Initial','Pass','94'].join('');
  const secondPassword=['Updated','Pass','96'].join('');

  await page.goto('/');
  await page.getByRole('button',{name:'নতুন দোকান খুলুন'}).click();
  await page.getByLabel('নাম',{exact:true}).fill('Recovery Owner');
  await page.getByLabel('দোকানের নাম').fill('Recovery QA');
  await page.getByLabel('ইমেইল').fill(address);
  await page.getByLabel('পাসওয়ার্ড').fill(firstPassword);
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await expect(page.getByRole('heading',{name:'ইমেইল দেখুন'})).toBeVisible();
  await page.goto(await mailLink(address,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page).not.toHaveURL(/verify=/);
  await page.getByRole('button',{name:'লগআউট'}).click();

  await page.getByRole('button',{name:'পাসওয়ার্ড ভুলে গেছেন?'}).click();
  await expect(page.getByRole('heading',{name:'পাসওয়ার্ড পুনরুদ্ধার'})).toBeVisible();
  await page.getByLabel('ইমেইল').fill(address);
  await page.getByRole('button',{name:'নির্দেশনা পাঠান'}).click();
  await expect(page.getByRole('heading',{name:'ইমেইল দেখুন'})).toBeVisible();
  await page.goto(await mailLink(address,'reset'));
  await expect(page.getByRole('heading',{name:'পাসওয়ার্ড পরিবর্তন'})).toBeVisible();
  await expect(page).not.toHaveURL(/reset=/);
  await page.getByLabel('নতুন পাসওয়ার্ড').fill(secondPassword);
  await page.getByLabel('পাসওয়ার্ড নিশ্চিত করুন').fill(secondPassword);
  await page.getByRole('button',{name:'পাসওয়ার্ড পরিবর্তন করুন'}).click();
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  await page.getByLabel('ইমেইল').fill(address);
  await page.getByLabel('পাসওয়ার্ড').fill(firstPassword);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('সঠিক নয়');
  await page.getByLabel('পাসওয়ার্ড').fill(secondPassword);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
});
