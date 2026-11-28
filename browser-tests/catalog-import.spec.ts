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
  await expect(page.getByRole('heading',{name:/প্রিভিউ: ২ সারি · ২ বৈধ/})).toBeVisible();
  await expect(page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (২)'})).toBeEnabled();
  await page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (২)'}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল: ২ টি পণ্য/)).toBeVisible({timeout:12000});
  await expect(page.locator('.catalog-item').filter({hasText:nameA})).toBeVisible();
  await expect(page.locator('.catalog-item').filter({hasText:nameB})).toBeVisible();
  const stock=page.locator('.catalog-item').filter({hasText:nameA});
  await expect(stock).toContainText('6 পিস মজুত');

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
  await expect(page.getByText(/১\/৩ ধাপ সম্পন্ন/)).toBeVisible();
  await expect(page.getByText(/প্রিন্টার পরীক্ষার ধাপ সফটওয়্যার স্বয়ংক্রিয়ভাবে সফল দেখায় না/)).toBeVisible();
  await page.getByRole('button',{name:'পণ্য যোগ'}).click();
  await expect(page.getByRole('heading',{name:'সেভ করা পণ্য'})).toBeVisible();

  // Paging must not hide products beyond the first 100; searches query the full shop.
  await page.getByRole('button',{name:'CSV দিয়ে পণ্য আমদানি করুন'}).click();
  const bulkCsv='name,sku,unit_price,track_stock,initial_stock,cost_price,category\n'+
    Array.from({length:140},(_,i)=>'CSV PAGE '+String(i).padStart(3,'0')+' '+tag+
      ',PAGE-'+tag+'-'+i+',10.00,false,0,,').join('\n')+'\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'bulk.csv',mimeType:'text/csv',buffer:Buffer.from(bulkCsv)
  });
  await expect(page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (১৪০)'})).toBeEnabled();
  await page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (১৪০)'}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল: ১৪০ টি পণ্য/)).toBeVisible({timeout:20000});
  await expect(page.locator('.catalog-item')).toHaveCount(100);
  await expect(page.getByRole('button',{name:'আরও পণ্য দেখুন'})).toBeVisible();
  await page.getByRole('button',{name:'আরও পণ্য দেখুন'}).click();
  await expect(page.locator('.catalog-item')).toHaveCount(142);
  await page.getByLabel('পণ্য খুঁজুন').fill('PAGE-'+tag+'-139');
  await expect(page.locator('.catalog-item')).toHaveCount(1,{timeout:12000});
  await expect(page.locator('.catalog-item').first()).toContainText('PAGE-'+tag+'-139');

  // Produce a catalog larger than the cashier's default 200 rows; search by a deep SKU in checkout.
  const deepCsv='name,sku,unit_price,track_stock,initial_stock,cost_price,category\n'+
    Array.from({length:120},(_,i)=>'ZZZ CSV DEEP '+String(i).padStart(3,'0')+' '+tag+
      ',END-'+tag+'-'+i+',10.00,false,0,,').join('\n')+'\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'deep-products.csv',mimeType:'text/csv',buffer:Buffer.from(deepCsv)
  });
  await expect(page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (১২০)'})).toBeEnabled();
  await page.getByRole('button',{name:'আমদানি নিশ্চিত করুন (১২০)'}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল: ১২০ টি পণ্য/)).toBeVisible({timeout:20000});
  const absentFromFirstPage=await page.evaluate(async lastSku=>{
    const shop=(await fetch('/api/me').then(r=>r.json())).shops[0].id;
    const first=(await fetch('/api/shops/'+shop+'/products').then(r=>r.json())).products;
    return first.every((p:{sku:string})=>p.sku!==lastSku);
  },'END-'+tag+'-119');
  expect(absentFromFirstPage).toBe(true);

  await page.getByRole('button',{name:'নতুন বিল'}).click();
  await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).waitFor();
  const search=page.locator('.pos-search-box input');
  await search.fill('END-'+tag+'-119');
  await expect(page.locator('.pos-product-card').filter({hasText:'ZZZ CSV DEEP 119 '+tag})).toBeVisible({timeout:12000});
  await search.press('Enter');
  await expect(page.getByLabel('পণ্যের নাম').first()).toHaveValue('ZZZ CSV DEEP 119 '+tag);
  await search.fill('END-'+tag+'-118');
  await page.locator('.pos-product-card').filter({hasText:'ZZZ CSV DEEP 118 '+tag}).click();
  await expect(page.getByLabel('পণ্যের নাম')).toHaveCount(2);
  await expect(page.getByLabel('পণ্যের নাম').nth(1)).toHaveValue('ZZZ CSV DEEP 118 '+tag);
});
