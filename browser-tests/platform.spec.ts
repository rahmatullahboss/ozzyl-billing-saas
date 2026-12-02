import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';
import {mailLink} from '../tests/mailpit.js';

test('Platform Super Admin is explicit and can extend subscription with audit',async({page})=>{
  const tag=randomUUID().replaceAll('-','').slice(0,8);
  const email='platform-'+tag+'@example.invalid';
  const password=['QA','Owner','Pass','93'].join('');
  const shopName='Platform QA '+tag;
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('QA Platform Operator');
  await page.getByLabel('দোকানের নাম').fill(shopName);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill(password);
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page.getByRole('button',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toHaveCount(0);
  const before=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const denied=await fetch('/api/platform/shops');
    return {admin:me.isPlatformAdmin,shopId:me.shops[0].id,status:denied.status};
  });
  expect(before.admin).toBe(false);
  expect(before.status).toBe(403);
  // The privileged grant is performed ONLY from local QA owner DB credentials,
  // never from an exposed HTTP route or browser code.
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  try{
    await db.query('INSERT INTO platform_admins(user_id,note) SELECT id,$2 FROM users WHERE email=$1',[email,'Synthetic Playwright grant']);
  }finally{await db.end();}
  await page.reload();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'প্ল্যাটফর্ম অ্যাডমিন'}).click();
  await expect(page.getByRole('heading',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toBeVisible();
  await expect(page.getByText('৭ দিনের মধ্যে শেষ')).toBeVisible();
  await page.getByRole('textbox',{name:'দোকান খুঁজুন'}).fill(shopName);
  await page.getByRole('button',{name:'খুঁজুন'}).click();
  const row=page.locator('.platform-table tbody tr').filter({hasText:shopName});
  await expect(row).toBeVisible();
  await expect(row.locator('.platform-status').getByText('ফ্রি ট্রায়াল',{exact:true})).toBeVisible();
  const adminResponse=await page.evaluate(async()=>{
    const [r,o]=await Promise.all([fetch('/api/platform/shops?limit=20'),fetch('/api/platform/overview')]);
    return {status:r.status,body:await r.json(),overviewStatus:o.status,overview:await o.json()};
  });
  expect(adminResponse.status).toBe(200);
  expect(adminResponse.overviewStatus).toBe(200);
  expect(adminResponse.overview.total).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(adminResponse.body)).not.toContain('totalMinor');
  await row.getByRole('button',{name:shopName+' মেয়াদ বাড়ান'}).click();
  const dialog=page.getByRole('dialog',{name:'সাবস্ক্রিপশনের মেয়াদ বাড়ান'});
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('কত দিন বাড়াবেন?').fill('10');
  await dialog.getByLabel('অনুমোদনের কারণ / পেমেন্ট রেফারেন্স').fill('QA manual approval for ten days');
  await expect(dialog.getByText('নতুন সম্ভাব্য মেয়াদ')).toBeVisible();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button',{name:'মেয়াদ নিশ্চিত করুন'}).click();
  await expect(page.getByText(/মেয়াদ বাড়ানো হয়েছে। নতুন মেয়াদ:/)).toBeVisible();
  await row.getByRole('button',{name:shopName+' হিস্টরি'}).click();
  const historyModal=page.getByRole('dialog',{name:'মেয়াদ পরিবর্তনের ইতিহাস'});
  await expect(historyModal).toBeVisible();
  await expect(historyModal.getByText('QA manual approval for ten days')).toBeVisible();
  await historyModal.getByRole('button',{name:'বন্ধ'}).click();
  const history=await page.evaluate(async(shopId)=>{
    const r=await fetch('/api/platform/shops/'+shopId+'/subscription/history');
    return {status:r.status,body:await r.json()};
  },before.shopId);
  expect(history.status).toBe(200);
  expect(history.body.events.length).toBe(1);
  expect(history.body.events[0].actor_name).toBe('QA Platform Operator');
  expect(history.body.events[0].days_added).toBe(10);
  expect(new Date(history.body.events[0].new_until).getTime()).toBeGreaterThan(new Date(history.body.events[0].old_until).getTime());
  // Simple settings are live configuration, not hardcoded marketing text.
  await page.getByRole('button',{name:'সেটিংস বদলান'}).click();
  await page.getByLabel('ডিফল্ট ট্রায়াল দিন').fill('11');
  await page.getByLabel('সেটিংস পরিবর্তনের কারণ').fill('QA verified onboarding campaign duration');
  await page.getByRole('checkbox',{name:/আমি এই পরিবর্তন অনুমোদন করছি/}).check();
  await page.getByRole('button',{name:'সেটিংস সেভ করুন'}).click();
  await expect(page.getByText(/সেটিংস সেভ হয়েছে/)).toBeVisible();
  const changedTrial=await page.evaluate(async()=>(await fetch('/api/public-config')).json());
  expect(changedTrial.trialDays).toBe(11);
  await page.getByRole('button',{name:'সেটিংস বদলান'}).click();
  await page.getByLabel('ডিফল্ট ট্রায়াল দিন').fill('15');
  await page.getByLabel('সেটিংস পরিবর্তনের কারণ').fill('Restore QA trial setting to fifteen days');
  await page.getByRole('checkbox',{name:/আমি এই পরিবর্তন অনুমোদন করছি/}).check();
  await page.getByRole('button',{name:'সেটিংস সেভ করুন'}).click();
  await expect(page.getByText(/সেটিংস সেভ হয়েছে/)).toBeVisible();
  // Grant ongoing access with confirmation and an auditable reason.
  await row.getByRole('button',{name:shopName+' অ্যাক্সেস সেটিংস'}).click();
  const access=page.getByRole('dialog',{name:'দোকানের অ্যাক্সেস নিয়ন্ত্রণ'});
  await expect(access).toBeVisible();
  await access.getByRole('radio',{name:/চলমান/}).check();
  await access.getByLabel('অ্যাক্সেস পরিবর্তনের কারণ').fill('QA manual payment reviewed for ongoing membership');
  await access.getByRole('checkbox',{name:/আমি এই পরিবর্তন অনুমোদন করছি/}).check();
  await access.getByRole('button',{name:'পরিবর্তন নিশ্চিত করুন'}).click();
  await expect(row.locator('.platform-status').getByText('চলমান',{exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('heading',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toBeVisible();
  await expect(page.locator('.platform-mobile-cards .platform-shop-card').first()).toBeVisible();
});
