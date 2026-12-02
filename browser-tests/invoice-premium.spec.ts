import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('five A4 premium invoice layouts preview independently from the saved thermal default',async({page})=>{
  const id=randomUUID().slice(0,8),email='premium-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Premium Invoice QA');
  await page.getByLabel('দোকানের নাম').fill('Premium Shop '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Premium-Invoice-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  const paper=page.getByLabel('কাগজের মাপ');
  await expect(paper).toHaveValue('POS80');
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
  await paper.selectOption('A4');
  const variants=[
    {id:'a4_corporate',label:'A4 Corporate'},
    {id:'a4_emerald',label:'A4 Emerald'},
    {id:'a4_ledger',label:'A4 Ledger'},
    {id:'a4_minimal',label:'A4 Minimal'},
    {id:'a4_modern',label:'A4 Modern'}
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
  await expect(content).toHaveClass(/template-a5_smart/);
  await expect(content.locator('.r-total strong')).toContainText('795.00');
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('THERMAL');
  await paper.selectOption('POS80');
  await expect(page.locator('.invoice-settings-preview .invoice-thermal')).toBeVisible();
  await expect(page.locator('.invoice-settings-preview .invoice-thermal .r-total strong')).toContainText('795.00');
  await paper.selectOption('POS58');
  await expect(page.locator('.invoice-settings-preview .invoice-thermal')).toBeVisible();
  const saved=await page.evaluate(async()=>{const me=await fetch('/api/me').then(r=>r.json());return fetch('/api/shops/'+me.shops[0].id+'/receipt-settings').then(r=>r.json());});
  expect(saved.defaultPaper).toBe('POS80');
  expect(saved.defaultTemplate).toBe('classic');
  await page.reload();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await expect(page.getByLabel('কাগজের মাপ')).toHaveValue('POS80');
});
