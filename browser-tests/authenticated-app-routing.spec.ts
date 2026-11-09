import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('authenticated POS pages have correct URLs, preserve direct links and back navigation',async({page})=>{
  test.setTimeout(75_000);
  const token=randomUUID().slice(0,8),email='app-route-'+token+'@example.invalid';
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('App Route QA Owner');
  await page.getByLabel('দোকানের নাম').fill('App Route QA '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Route-2026-Password');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page).toHaveURL(/\/app\/billing$/);
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();

  // Browser refresh/deep link must restore the intended authenticated view.
  await page.reload();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();
  await page.getByRole('button',{name:'নতুন বিল'}).first().click();
  await expect(page).toHaveURL(/\/app\/billing$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();

  // A stale /login tab while the session is active should canonicalize to the app.
  await page.goto('/login');
  await expect(page).toHaveURL(/\/app\/billing$/);
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  // Logout remains the explicit transition back to the login URL.
  await page.getByRole('button',{name:'লগআউট'}).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  await page.goto('/app/billing');
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toHaveCount(0);
});
