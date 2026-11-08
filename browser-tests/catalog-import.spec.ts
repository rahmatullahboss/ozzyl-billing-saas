import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('owner CSV product import: preview, atomic stock, generated barcode, invalid file rejection',async({page})=>{
  const tag=randomUUID().slice(0,9),email='csv-import-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('CSV QA Owner');
  await page.getByLabel('দোকানের নাম').fill('CSV Test Shop '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Aa0123456789Abc');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByRole('button',{name:'CSV দিয়ে পণ্য আমদানি করুন'}).click();
  await expect(page.getByRole('heading',{name:'CSV দিয়ে একসঙ্গে পণ্য যোগ করুন'})).toBeVisible();

  const nameA='CSV খাতা '+tag,nameB='CSV কলম '+tag;
  const csv='name,sku,unit_price,track_stock,initial_stock,cost_price,category\n'+
    '"'+nameA+'",SKU-A-'+tag+',12.50,true,6,8.75,\n'+
    '"'+nameB+'",SKU-B-'+tag+',5.00,false,0,,\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'products.csv',mimeType:'text/csv',buffer:Buffer.from('\ufeff'+csv)
  });
  await expect(page.getByRole('heading',{name:/প্রিভিউ: 2 সারি/})).toBeVisible();
  await expect(page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (2)'})).toBeEnabled();
  await page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (2)'}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল: 2টি পণ্য/)).toBeVisible({timeout:12000});
  await expect(page.locator('.catalog-item').filter({hasText:nameA})).toBeVisible();
  await expect(page.locator('.catalog-item').filter({hasText:nameB})).toBeVisible();
  const stock=page.locator('.catalog-item').filter({hasText:nameA});
  await expect(stock).toContainText('6 মজুত');

  const invalid='name,unit_price,track_stock,initial_stock\nInvalid,5.00,false,3\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from(invalid)
  });
  await expect(page.getByText(/প্রাথমিক স্টক থাকলে track_stock=true/)).toBeVisible();
  await expect(page.getByRole('button',{name:/আমদানি নিশ্চিত করুন/})).toHaveCount(0);
  const authoritative=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const shop=me.shops[0].id;
    const list=await fetch('/api/shops/'+shop+'/products?limit=500').then(r=>r.json());
    return list.products;
  });
  expect(authoritative.filter((p:{name:string})=>p.name.includes('CSV খাতা '+tag)||p.name.includes('CSV কলম '+tag))).toHaveLength(2);
  expect(authoritative.find((p:{name:string})=>p.name===nameA).barcodeCode).toMatch(/^O\d{6,12}$/);
  await page.getByRole('button',{name:'ড্যাশবোর্ড'}).click();
  await expect(page.getByRole('heading',{name:'দোকান চালু করার সহজ ধাপ'})).toBeVisible();
  await expect(page.getByText(/1\/৪ ধাপ সম্পন্ন/)).toBeVisible();
  await expect(page.getByText(/প্রিন্টার পরীক্ষার ধাপ সফটওয়্যার স্বয়ংক্রিয়ভাবে সফল দেখায় না/)).toBeVisible();
  await page.getByRole('button',{name:'পণ্য যোগ'}).click();
  await expect(page.getByRole('heading',{name:'সেভ করা পণ্য'})).toBeVisible();
});
