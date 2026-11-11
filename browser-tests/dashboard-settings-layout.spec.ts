import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('dashboard keeps only a compact subscription shortcut; account and subscription details live in Settings',async({page})=>{
  const tag=randomUUID().slice(0,10),email='settings-layout-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Settings QA Merchant');
  await page.getByLabel('দোকানের নাম').fill('Settings QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('QA-settings-password-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  // Checkout must use the full viewport without the desktop sidebar.
  await expect(page.locator('.app.billing-fullscreen > .sidebar')).toBeHidden();
  const checkoutBounds=await page.locator('.app.billing-fullscreen > .content').evaluate(node=>{
    const box=node.getBoundingClientRect();
    return {left:box.left,right:box.right,viewport:document.documentElement.clientWidth};
  });
  expect(checkoutBounds.left).toBeGreaterThanOrEqual(-1);
  expect(checkoutBounds.right).toBeGreaterThanOrEqual(checkoutBounds.viewport-2);
  await expect(page.locator('body')).not.toContainText(/SaaS/i);

  // Do not reserve permanent screen space for two legacy banners on normal billing views.
  await expect(page.locator('.page>.subscription-notice')).toHaveCount(0);
  await expect(page.locator('.page>.account-security')).toHaveCount(0);

  await exitBillingForNavigation(page);
  await page.locator('.sidebar nav').getByRole('button',{name:'ড্যাশবোর্ড'}).click();
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();
  const chip=page.getByRole('button',{name:/সাবস্ক্রিপশন অবস্থা:.*বিস্তারিত সেটিংসে/});
  await expect(chip).toBeVisible();
  await expect(chip).toContainText('ট্রায়াল');
  await expect(page.locator('.subscription-notice')).toHaveCount(0);
  await expect(page.locator('.account-security')).toHaveCount(0);
  const top=await page.locator('.saas-dashboard-heading').evaluate(node=>{
    const heading=node.querySelector('h1')!.getBoundingClientRect();
    const shortcut=node.querySelector('.dashboard-subscription-chip')!.getBoundingClientRect();
    return {headingTop:heading.top,chipTop:shortcut.top,headingHeight:node.getBoundingClientRect().height};
  });
  expect(Math.abs(top.headingTop-top.chipTop)).toBeLessThan(70);
  expect(top.headingHeight).toBeLessThan(130);
  await page.locator('.saas-dashboard').screenshot({path:'test-results/dashboard-compact-subscription.png'});

  await chip.click();
  await expect(page.getByRole('heading',{name:'সেটিংস',exact:true})).toBeVisible();
  const subscription=page.getByRole('region',{name:'সাবস্ক্রিপশন',exact:true});
  const login=page.getByRole('region',{name:'লগইন ও পাসওয়ার্ড',exact:true});
  await expect(subscription.locator('.subscription-notice')).toContainText('ফ্রি ট্রায়াল চলছে');
  await expect(login.getByText(email)).toBeVisible();
  await expect(login.getByText('পাসওয়ার্ড আছে')).toBeVisible();
  await expect(login.getByText('Google যুক্ত নেই')).toBeVisible();
  await expect(login.getByRole('heading',{name:'অ্যাকাউন্ট ও লগইন পদ্ধতি'})).toBeVisible();
  await page.locator('.account-settings-page').screenshot({path:'test-results/account-settings-desktop.png'});

  // Existing owner-accessible printer design settings remain one click away.
  await page.getByRole('button',{name:'বিল ও প্রিন্ট সেটিংস খুলুন'}).click();
  await expect(page.getByRole('heading',{name:'দোকান ও বিল ডিজাইন'})).toBeVisible();

  // Mobile drawer must also expose Settings (including for cashier accounts).
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'আরও মোবাইল মেনু'}).click();
  const menu=page.getByRole('dialog',{name:'মোবাইল মেনু'});
  await expect(menu.getByRole('button',{name:'সেটিংস'})).toBeVisible();
  await menu.getByRole('button',{name:'সেটিংস'}).click();
  await expect(page.getByRole('heading',{name:'সেটিংস',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)).toBe(false);
});
