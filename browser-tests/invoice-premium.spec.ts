import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('six premium invoice layouts preview independently from the saved thermal default',async({page})=>{
  const id=randomUUID().slice(0,8),email='premium-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Premium Invoice QA');
  await page.getByLabel('দোকানের নাম').fill('Premium Shop '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Premium-Invoice-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  const paper=page.getByLabel('ইনভয়েস প্রিভিউয়ের কাগজ');
  await expect(paper).toHaveValue('A4');
  await expect(page.getByLabel('ডিফল্ট বিলের ডিজাইন')).toHaveValue('classic');
  const variants=[
    {id:'classic',label:'Timeless Classic'},
    {id:'minimal',label:'Nordic Minimal'},
    {id:'modern',label:'Midnight Modern'},
    {id:'ledger',label:'Heritage Ledger'},
    {id:'blue',label:'Corporate Blue'},
    {id:'emerald',label:'Emerald Signature'}
  ];
  const content=page.locator('.invoice-settings-preview .invoice-premium');
  const title=page.locator('.invoice-settings-preview .invoice-document-title');
  const signatures:string[]=[];
  for(const v of variants){
    await page.getByRole('button',{name:v.label+' নির্বাচন করুন'}).click();
    await expect(content).toHaveClass(new RegExp('template-'+v.id));
    await expect(content.getByRole('table',{name:'বিক্রির পণ্য ও সেবার বিবরণ'})).toBeVisible();
    await expect(content.locator('.r-line')).toHaveCount(3);
    await expect(content.locator('.r-total strong')).toContainText('795.00');
    await expect(title).toBeVisible();
    const signature=await content.evaluate(el=>{
      const header=el.querySelector('.invoice-masthead')!;
      const rows=el.querySelector('.r-th')!;
      const totals=el.querySelector('.r-total')!;
      return [getComputedStyle(header).flexDirection,getComputedStyle(header).backgroundColor,
        getComputedStyle(header).borderLeftColor,getComputedStyle(rows).backgroundColor,
        getComputedStyle(totals).backgroundColor].join('|');
    });
    signatures.push(signature);
  }
  expect(new Set(signatures).size).toBe(variants.length);
  await paper.selectOption('A5');
  await expect(content).toHaveClass(/template-emerald/);
  await expect(content.locator('.r-total strong')).toContainText('795.00');
  await paper.selectOption('POS80');
  await expect(page.locator('.invoice-settings-preview .invoice-thermal')).toBeVisible();
  await expect(page.locator('.invoice-settings-preview .invoice-thermal .r-total strong')).toContainText('795.00');
  await paper.selectOption('POS58');
  await expect(page.locator('.invoice-settings-preview .invoice-thermal')).toBeVisible();
  await expect(page.getByLabel('ডিফল্ট প্রিন্ট সাইজ')).toHaveValue('POS80');
  await page.reload();
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await expect(page.getByLabel('ডিফল্ট বিলের ডিজাইন')).toHaveValue('classic');
  await expect(page.getByLabel('ইনভয়েস প্রিভিউয়ের কাগজ')).toHaveValue('A4');
});
