import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('cashier can apply optional fixed or percent bill discount, receipt is read-only with saved design',async({page})=>{
  test.setTimeout(75000);
  const email='discount-ui-'+randomUUID().slice(0,12)+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Discount QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Discount QA Shop');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('QA-Discount-Password-993');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  // Both quick-discount fields are always visible; both start empty.
  const percent=page.getByLabel('শতাংশে ডিসকাউন্ট');
  const fixed=page.getByLabel('টাকায় ডিসকাউন্ট');
  await expect(percent).toBeVisible();await expect(fixed).toBeVisible();
  await expect(percent).toHaveValue('');await expect(fixed).toHaveValue('');
  await page.getByLabel('পণ্যের নাম').fill('QA Paper');
  await page.getByLabel('দাম',{exact:true}).fill('100.00');
  await fixed.fill('10.50');
  await expect(page.locator('.grand-total')).toContainText('৳89.50');
  await percent.fill('10');
  await expect(fixed).toHaveValue(''); // no stacked percentage+fixed discount
  await expect(page.locator('.grand-total')).toContainText('৳90.00');
  await fixed.fill('10.50');
  await expect(percent).toHaveValue('');
  await expect(page.locator('.grand-total')).toContainText('৳89.50');
  await page.getByLabel('গ্রাহকের নাম').fill('Discount Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','24586973'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();

  const receipt=page.getByRole('dialog',{name:'রসিদ'});
  await expect(receipt).toBeVisible();
  const preview=receipt.getByRole('img',{name:/প্রিন্টারে যা যাবে/});
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('alt',/ডিসকাউন্ট: ৳10\.50/);
  await expect(preview).toHaveAttribute('alt',/সর্বমোট ৳89\.50/);
  await expect.poll(()=>preview.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(receipt.locator('.invoice-modal-gallery')).toHaveCount(0);
  await expect(receipt.getByLabel('প্রিন্টের কাগজ')).toHaveCount(0);
  await expect(receipt.getByLabel('প্রিন্টারের ধরন')).toHaveCount(0);
  await expect(receipt.getByRole('button',{name:'প্রিন্ট / PDF'})).toBeVisible();
  const printRaster=page.locator('.print-only .thermal-raster-paper');
  await expect(printRaster).toHaveCount(1);
  await expect(printRaster).toHaveAttribute('src',await preview.getAttribute('src')??'');

  const shopData=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json()) as {shops:Array<{id:string}>};
    const shopId=me.shops[0].id;
    const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
    const results=await fetch('/api/shops/'+shopId+'/reports?from='+day+'&to='+day).then(r=>r.json()) as {bills:Array<{id:string}>};
    const invoice=await fetch('/api/shops/'+shopId+'/bills/'+results.bills[0].id+'/receipt').then(r=>r.json());
    return invoice;
  });
  expect(shopData.discountMinor).toBe(1050);
  expect(shopData.discountMode).toBe('FIXED');
  expect(shopData.totalMinor).toBe(8950);
  expect(shopData.lines[0].lineTotalMinor).toBe(10000);
  await receipt.getByRole('button',{name:'পরের বিল'}).click();

  await page.getByLabel('পণ্যের নাম').fill('QA Percent');
  await page.getByLabel('দাম',{exact:true}).fill('100.00');
  await percent.fill('12.5');
  await expect(fixed).toHaveValue('');
  await expect(page.locator('.grand-total')).toContainText('৳87.50');
  await percent.fill('120');
  await expect(page.getByRole('alert')).toContainText('১০০%');
  await expect(page.getByRole('button',{name:'বিল কনফার্ম করুন'})).toBeDisabled();
  await percent.fill('');
  await expect(page.locator('.grand-total')).toContainText('৳100.00');
  await percent.fill('12.5');
  await page.getByLabel('গ্রাহকের নাম').fill('Percent Discount Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','45386297'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  await expect(receipt).toBeVisible();
  const percentPreview=receipt.getByRole('img',{name:/প্রিন্টারে যা যাবে/});
  await expect(percentPreview).toHaveAttribute('alt',/ডিসকাউন্ট: ৳12\.50 \(12\.50%\)/);
  await expect(percentPreview).toHaveAttribute('alt',/সর্বমোট ৳87\.50/);
  await expect.poll(()=>percentPreview.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});
