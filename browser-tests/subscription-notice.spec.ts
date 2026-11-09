import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';
import {mailLink} from '../tests/mailpit.js';

test('Settings shows trial countdown and contact; expired/disabled billing still blocks checkout',async({page})=>{
  const tag=randomUUID().slice(0,8),email='trial-banner-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('QA Trial Merchant');
  await page.getByLabel('দোকানের নাম').fill('Trial Shop '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('QA-Session-Password-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  const shopId=await page.evaluate(async()=>(await fetch('/api/me').then(r=>r.json())).shops[0].id as string);
  const notice=page.locator('.subscription-notice');
  const openBilling=async()=>{
    await page.locator('.sidebar nav').getByRole('button',{name:'নতুন বিল',exact:true}).click();
    await expect(page).toHaveURL(/\/app\/billing$/);
  };
  const openSettings=async()=>{
    await exitBillingForNavigation(page);
    await page.locator('.sidebar nav').getByRole('button',{name:'সেটিংস',exact:true}).click();
  };
  await expect(notice).toHaveCount(0);
  await openSettings();
  await expect(notice).toContainText('ফ্রি ট্রায়াল চলছে');
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  try{
    await db.query("UPDATE shops SET active_until=now()+interval '2 days' WHERE id=$1",[shopId]);
    await page.reload();
    await openSettings();
    await expect(notice).toContainText('ট্রায়াল শেষ হতে যাচ্ছে');
    await expect(notice.getByRole('link',{name:/Admin-এর সঙ্গে যোগাযোগ/})).toHaveAttribute('href',/mailto:contact@ozzyl\.com/);

    await db.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[shopId]);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(notice).toContainText('আপনার ফ্রি ট্রায়াল শেষ হয়েছে');
    await openBilling();
    await expect(notice).toContainText('নতুন বিল তৈরি বন্ধ আছে');
    await expect(page.getByLabel('পণ্যের নাম')).toBeDisabled();
    await openSettings();
    await expect(notice).toContainText('আপনার ফ্রি ট্রায়াল শেষ হয়েছে');

    await db.query("UPDATE shops SET subscription_mode='ONGOING',subscription_kind='MANAGED' WHERE id=$1",[shopId]);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(notice).toContainText('আপনার সাবস্ক্রিপশন চলমান');
    await openBilling();
    await expect(notice).toHaveCount(0);
    await expect(page.getByLabel('পণ্যের নাম')).toBeEnabled();
    await openSettings();
    await expect(notice).toContainText('আপনার সাবস্ক্রিপশন চলমান');

    await db.query("UPDATE shops SET subscription_disabled_at=now() WHERE id=$1",[shopId]);
    await page.reload();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(notice).toContainText('দোকানের অ্যাক্সেস সাময়িক বন্ধ');
    await openBilling();
    await expect(page.getByLabel('পণ্যের নাম')).toBeDisabled();
    await openSettings();
    await expect(notice).toContainText('দোকানের অ্যাক্সেস সাময়িক বন্ধ');
  }finally{await db.end();}
});
