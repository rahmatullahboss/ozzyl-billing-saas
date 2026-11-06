import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('credit checkout cashier may issue own memo but may not read full ledger, collect payments or deliver',async({page})=>{
  test.setTimeout(90_000);
  const tag=randomUUID().slice(0,9);
  const owner='owner-due-'+tag+'@example.invalid';
  const cashier='cash-due-'+tag+'@example.invalid';
  const passwd=['QA','Order','Pass','2026'].join('');
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Role QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Role QA Shop '+tag);
  await page.getByLabel('ইমেইল').fill(owner);
  await page.getByLabel('পাসওয়ার্ড').fill(passwd);
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(owner,'verify'));
  await page.getByRole('button',{name:'কর্মচারী',exact:true}).click();
  await page.getByRole('button',{name:'যোগ করুন'}).click();
  await page.getByLabel('নাম',{exact:true}).fill('Cashier Credit QA');
  await page.getByLabel('ইমেইল').fill(cashier);
  await page.locator('.modal').getByRole('button',{name:'যোগ করুন'}).click();
  await expect(page.getByText(cashier)).toBeVisible();
  await page.getByRole('button',{name:'লগআউট'}).click();
  // Avoid racing pending logout's history replacement against the invite hash.
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  await page.goto(await mailLink(cashier,'invite'));
  await expect(page.getByRole('heading',{name:'কর্মচারীর আমন্ত্রণ'})).toBeVisible();
  await page.getByLabel('নতুন পাসওয়ার্ড').fill(passwd);
  await page.getByLabel('পাসওয়ার্ড নিশ্চিত করুন').fill(passwd);
  await page.getByRole('button',{name:'আমন্ত্রণ গ্রহণ করুন'}).click();
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await page.getByLabel('পণ্যের নাম').fill('Cashier Credit Item');
  await page.getByLabel('দাম').fill('150');
  await page.getByRole('button',{name:'বাকি / পরে ডেলিভারি (ঐচ্ছিক)'}).click();
  const dialog=page.getByRole('dialog',{name:'বাকি বা পরবর্তী ডেলিভারির বিল'});
  await dialog.getByLabel('গ্রাহকের নাম').fill('Cashier Debtor');
  await dialog.getByLabel('মোবাইল নম্বর').fill('01722334455');
  await dialog.getByRole('radio',{name:'এখন টাকা নয়'}).check();
  await dialog.getByRole('button',{name:'মেমো তৈরি করুন'}).click();
  await expect(dialog.getByText('বিল সফলভাবে তৈরি হয়েছে')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'বাকি / ডেলিভারি দেখুন'})).toHaveCount(0);
  const roleStatus=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json()),shop=me.shops[0].id;
    const mine=await fetch('/api/shops/'+shop+'/my/today').then(r=>r.json());
    const id=mine.bills.find((b:{totalMinor:number})=>b.totalMinor===15000).id;
    const get=await fetch('/api/shops/'+shop+'/orders/'+id);
    const list=await fetch('/api/shops/'+shop+'/orders');
    const headers={'x-ozzyl-client':'1','content-type':'application/json','idempotency-key':crypto.randomUUID()};
    const pay=await fetch('/api/shops/'+shop+'/orders/'+id+'/payments',{method:'POST',headers,
      body:JSON.stringify({amountMinor:100,method:'CASH',receivedOn:new Date().toISOString().slice(0,10)})});
    const hand=await fetch('/api/shops/'+shop+'/orders/'+id+'/handovers',{method:'POST',headers:{...headers,'idempotency-key':crypto.randomUUID()},
      body:JSON.stringify({items:[],handedOverOn:new Date().toISOString().slice(0,10)})});
    return {shop,id,get:get.status,list:list.status,pay:pay.status,hand:hand.status};
  });
  expect(roleStatus.get).toBe(200);
  expect(roleStatus.list).toBe(403);
  expect(roleStatus.pay).toBe(403);
  expect(roleStatus.hand).toBe(403);
  await dialog.getByRole('button',{name:'পরের বিল'}).click();
  await page.getByRole('button',{name:'লগআউট'}).click();
  await page.getByLabel('ইমেইল').fill(owner);
  await page.getByLabel('পাসওয়ার্ড').fill(passwd);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await page.getByRole('button',{name:'বাকি ও ডেলিভারি'}).click();
  await expect(page.getByRole('heading',{name:'বাকি টাকা ও ডেলিভারি'})).toBeVisible();
  await expect(page.locator('.tracked-list-item').first()).toContainText('Cashier Debtor');
});
