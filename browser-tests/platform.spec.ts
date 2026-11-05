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
  await expect(page.getByRole('button',{name:'SaaS Super Admin'})).toHaveCount(0);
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
  await page.getByRole('button',{name:'SaaS Super Admin'}).click();
  await expect(page.getByRole('heading',{name:'SaaS Super Admin'})).toBeVisible();
  await expect(page.getByText('৭ দিনের মধ্যে শেষ')).toBeVisible();
  await page.getByRole('textbox',{name:'দোকান খুঁজুন'}).fill(shopName);
  await page.getByRole('button',{name:'খুঁজুন'}).click();
  const row=page.locator('.platform-table tbody tr').filter({hasText:shopName});
  await expect(row).toBeVisible();
  await expect(row.getByText('সক্রিয়')).toBeVisible();
  const adminResponse=await page.evaluate(async()=>{
    const [r,o]=await Promise.all([fetch('/api/platform/shops?limit=20'),fetch('/api/platform/overview')]);
    return {status:r.status,body:await r.json(),overviewStatus:o.status,overview:await o.json()};
  });
  expect(adminResponse.status).toBe(200);
  expect(adminResponse.overviewStatus).toBe(200);
  expect(adminResponse.overview.total).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(adminResponse.body)).not.toContain('totalMinor');
  await row.getByRole('button',{name:shopName+' মেয়াদ বাড়ান'}).click();
  const dialog=page.getByRole('dialog',{name:'সাবস্ক্রিপশন মেয়াদ বাড়ান'});
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Renewal দিন').fill('10');
  await dialog.getByLabel('Renewal কারণ').fill('QA manual approval for ten days');
  await expect(dialog.getByText('নতুন সম্ভাব্য মেয়াদ')).toBeVisible();
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button',{name:'মেয়াদ নিশ্চিত করুন'}).click();
  await expect(page.getByText(/মেয়াদ বাড়ানো হয়েছে। নতুন মেয়াদ:/)).toBeVisible();
  await row.getByRole('button',{name:shopName+' হিস্টরি'}).click();
  const historyModal=page.getByRole('dialog',{name:'সাবস্ক্রিপশন হিস্টরি'});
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
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('heading',{name:'SaaS Super Admin'})).toBeVisible();
});
