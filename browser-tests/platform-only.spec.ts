import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import {config} from '../src/config.js';

test('verified standalone platform admin has admin console without creating a merchant shop',async({page})=>{
  const tag=randomUUID().replaceAll('-','').slice(0,10);
  const email='platform-only-'+tag+'@example.invalid';
  const credential=randomUUID()+randomUUID();
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  try{
    const digest=await argon2.hash(credential,{type:argon2.argon2id});
    const user=await db.query(
      "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id",
      [email,'Ozzyl Platform QA',digest]);
    await db.query(
      "INSERT INTO platform_admins(user_id,note) VALUES($1,'Synthetic standalone platform QA')",
      [user.rows[0].id]);
  }finally{await db.end();}
  await page.goto('/login');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill(credential);
  await page.getByRole('button',{name:'লগইন',exact:true}).click();
  await expect(page.getByRole('heading',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toBeVisible();
  const me=await page.evaluate(()=>fetch('/api/me').then(r=>r.json()));
  expect(me.shops).toEqual([]);
  expect(me.isPlatformAdmin).toBe(true);
  const result=await page.evaluate(()=>fetch('/api/platform/overview').then(r=>r.status));
  expect(result).toBe(200);
  await expect(page.getByRole('button',{name:'নতুন বিল'})).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('heading',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toBeVisible();
  await page.getByRole('button',{name:'লগআউট'}).last().click();
  await expect(page.getByRole('heading',{name:'প্ল্যাটফর্ম অ্যাডমিন'})).toHaveCount(0);
});
