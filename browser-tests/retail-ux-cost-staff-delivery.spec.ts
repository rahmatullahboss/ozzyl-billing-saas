import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

async function newShop(page:import('@playwright/test').Page,prefix:string){
  const tag=randomUUID().slice(0,10),email=prefix+'-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('UX Owner');
  await page.getByLabel('দোকানের নাম').fill('UX Test '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('UX-Test-Only-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
}

test('owner: cost + stock same product save, compact staff, owner permissions in Settings, customer-to-checkout',async({page})=>{
  test.setTimeout(90_000);
  await newShop(page,'retail-ux');
  await exitBillingForNavigation(page);
  await page.locator('.sidebar nav').getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByRole('button',{name:'ক্যাটাগরি ও কস্ট প্রাইস'}).click();
  await page.locator('.retail-category-form input').fill('Personal Care');
  await page.locator('.retail-category-form').getByRole('button',{name:'যোগ'}).click();
  await expect(page.locator('.retail-category-options')).toContainText('Personal Care');
  await page.getByRole('button',{name:'পণ্য ও স্টক'}).click();
  await page.getByLabel('পণ্যের ক্যাটাগরি').selectOption({label:'Personal Care'});
  await page.getByLabel('পণ্যের নাম',{exact:true}).fill('Retail Cost QA');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('SKU-U01');
  await page.getByLabel('ক্রয় মূল্য (৳) — ঐচ্ছিক',{exact:true}).fill('80.25');
  await page.getByLabel('বিক্রয় মূল্য (৳) / পিস',{exact:true}).fill('100.50');
  await expect(page.locator('.catalog-margin-hint')).toContainText('20.1%');
  await page.locator('.catalog-form-panel').screenshot({path:'test-results/retail-ux-product-form.png'});
  await page.getByLabel('পিস হিসেবে স্টক ট্র্যাক করুন').check();
  await page.getByLabel('প্রাথমিক স্টক').fill('24');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.getByText('পণ্য সেভ হয়েছে; এখন বিলে ব্যবহার করা যাবে।')).toBeVisible();
  await page.getByRole('button',{name:'পণ্য ও লাভের বিশ্লেষণ'}).click();
  await expect(page.locator('.pi-panel')).toBeVisible();
  await expect(page.locator('.pi-panel')).toContainText('Retail Cost QA');
  await expect(page.locator('.pi-panel')).toContainText('পুনরায় অর্ডারের পূর্বানুমান');
  await expect(page.locator('.pi-panel')).toContainText('অনুমানভিত্তিক অর্ডার সাজেস্ট করা হয়নি');
  const cogs=page.locator('.cogs-coverage');
  await expect(cogs).toBeVisible();
  await expect(cogs).toContainText('Retail Cost QA');
  await expect(cogs).toContainText('UNKNOWN');
  await cogs.getByRole('button',{name:'Opening cost অনুমোদন'}).click();
  await page.locator('.cogs-opening input:not([type=checkbox])').nth(0).fill('1926.00');
  await page.locator('.cogs-opening input:not([type=checkbox])').nth(1).fill('QA physical count receipt A00');
  await page.locator('.cogs-opening input[type=checkbox]').check();
  await page.locator('.cogs-opening').getByRole('button',{name:'প্রমাণ নথিভুক্ত করুন'}).click();
  await expect(cogs).toContainText('প্রমাণিত inventory asset');
  const margin=page.locator('.ri06-margin');
  await expect(margin).toBeVisible();
  await expect(margin).toContainText('গ্রস মার্জিন যাচাই');
  await expect(margin).toContainText('এটি নিট লাভ নয়');
  await margin.getByRole('combobox',{name:'সময়সীমা',exact:true}).selectOption('90');
  await expect(margin).toContainText('শেষ ৯০');
  const product=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const list=await fetch('/api/shops/'+me.shops[0].id+'/products').then(r=>r.json());
    return list.products.find((x:{sku:string})=>x.sku==='SKU-U01') as
      {id:string;costPriceMinor:number;unitPriceMinor:number;stockOnHand:number;categoryId:string};
  });
  expect(product.costPriceMinor).toBe(8025);
  expect(product.unitPriceMinor).toBe(10050);
  expect(product.stockOnHand).toBe(24);
  const categories=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    return (await fetch('/api/shops/'+me.shops[0].id+'/retail/categories').then(r=>r.json())).categories as {id:string;name:string}[];
  });
  expect(product.categoryId).toBe(categories.find(c=>c.name==='Personal Care')?.id);

  await page.getByRole('button',{name:'পণ্য ও স্টক'}).click();
  await page.getByRole('button',{name:'Retail Cost QA সম্পাদনা'}).click();
  await expect(page.getByLabel('পণ্যের ক্যাটাগরি')).toHaveValue(product.categoryId);
  await expect(page.getByLabel('ক্রয় মূল্য (৳) — ঐচ্ছিক',{exact:true})).toHaveValue('80.25');
  await page.getByLabel('ক্রয় মূল্য (৳) — ঐচ্ছিক',{exact:true}).fill('65.00');
  await page.getByRole('button',{name:'পরিবর্তন সেভ করুন'}).click();
  const changed=await page.evaluate(async(id)=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const data=await fetch('/api/shops/'+me.shops[0].id+'/products').then(r=>r.json());
    return data.products.find((x:{id:string})=>x.id===id).costPriceMinor as number;
  },product.id);
  expect(changed).toBe(6500);
  await page.getByRole('button',{name:'ক্যাটাগরি ও কস্ট প্রাইস'}).click();
  await expect(page.getByRole('region',{name:'ক্যাটাগরি ও কস্ট প্রাইস',exact:true})).toBeVisible();

  await exitBillingForNavigation(page);
  await page.locator('.sidebar nav').getByRole('button',{name:'কর্মচারী',exact:true}).click();
  await expect(page.getByRole('heading',{name:'কর্মচারী',exact:true})).toBeVisible();
  await expect(page.locator('.retail-staff-stats')).toHaveCount(0);
  await expect(page.getByRole('group',{name:'কর্মীর অবস্থা অনুযায়ী ফিল্টার'})).toBeVisible();
  await page.locator('.retail-staff').screenshot({path:'test-results/retail-ux-staff-panel.png'});
  await expect(page.getByRole('heading',{name:'ক্যাশিয়ার রিফান্ড অনুমতি'})).toHaveCount(0);
  await exitBillingForNavigation(page);
  await page.locator('.sidebar nav').getByRole('button',{name:'সেটিংস',exact:true}).click();
  await page.locator('.account-permission-details summary').click();
  await expect(page.getByRole('heading',{name:'ক্যাশিয়ার রিফান্ড অনুমতি'})).toBeVisible();

  await exitBillingForNavigation(page);
  await page.locator('.sidebar nav').getByRole('button',{name:'গ্রাহক ব্যবস্থাপনা'}).click();
  await page.locator('.customer-editor input').first().fill('UX Buyer');
  await page.locator('.customer-editor input').nth(1).fill('01734567891');
  await page.locator('.customer-editor').getByRole('button',{name:'সেভ করুন'}).click();
  await expect(page.getByText('নতুন গ্রাহক সেভ হয়েছে')).toBeVisible();
  await page.locator('.customer-row-info').filter({hasText:'UX Buyer'}).click();
  await expect(page.locator('.customer-statement')).toContainText('শেষ কেনাকাটা');
  await page.getByRole('button',{name:'এই গ্রাহকের নতুন বিল'}).click();
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await expect(page.getByLabel('গ্রাহকের মোবাইল নম্বর')).toHaveValue('+8801734567891');
  await expect(page.locator('.customer-match')).toBeVisible();
  // On retyping an existing customer's identity, do not silently replace that stored name.
  await page.getByLabel('গ্রাহকের নাম').fill('Different Identity');
  await expect(page.locator('.customer-existing-warning')).toContainText('UX Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').press('Enter');
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('UX Buyer');
});

test('delivery: quick filters use server pagination, progress indicators and mobile no overflow',async({page})=>{
  test.setTimeout(90_000);
  await newShop(page,'delivery-ux');
  await page.getByLabel('পণ্যের নাম').fill('Tomorrow Delivery');
  await page.getByLabel('দাম').fill('100');
  await page.getByLabel('পরিমাণ').fill('2');
  await page.getByRole('button',{name:'বাকি / পরে ডেলিভারি (ঐচ্ছিক)'}).click();
  const dialog=page.getByRole('dialog',{name:'বাকি / পরে ডেলিভারির বিল'});
  await dialog.getByLabel('গ্রাহকের নাম').fill('Delivery UX Buyer');
  await dialog.getByLabel('মোবাইল নম্বর').fill('01712341234');
  await dialog.getByRole('radio',{name:'বাকি বিক্রি',exact:true}).check();
  await dialog.getByLabel('অগ্রিম (ঐচ্ছিক)').fill('50');
  await dialog.getByRole('radio',{name:'পরে নেবে'}).check();
  await dialog.getByLabel('পণ্য দেওয়ার তারিখ').fill(new Date(Date.now()+6*3600_000+86400_000*2).toISOString().slice(0,10));
  await dialog.getByRole('button',{name:'মেমো তৈরি করুন'}).click();
  await expect(dialog.getByText('বিল সফলভাবে তৈরি হয়েছে')).toBeVisible();
  await dialog.getByRole('button',{name:'বাকি / ডেলিভারি দেখুন'}).click();
  await expect(page.locator('.tracked-kpis .tracked-kpi')).toHaveCount(4);
  await page.getByRole('button',{name:'টাকা বাকি',exact:true}).click();
  await expect(page.locator('.tracked-list-item')).toHaveCount(1);
  await page.locator('.tracked-list-item').first().click();
  await expect(page.getByRole('progressbar',{name:'টাকা আদায়ের অগ্রগতি'})).toHaveAttribute('value','25');
  await expect(page.getByRole('progressbar',{name:'পণ্য ডেলিভারির অগ্রগতি'})).toHaveAttribute('value','0');
  await page.locator('.tracked-page').screenshot({path:'test-results/retail-ux-delivery-panel.png'});
  await page.getByRole('button',{name:'ডেলিভারি বাকি',exact:true}).click();
  await expect(page.locator('.tracked-list-item')).toHaveCount(1);
  await page.getByRole('button',{name:'সম্পূর্ণ',exact:true}).click();
  await expect(page.locator('.tracked-list-item')).toHaveCount(0);
  await page.getByRole('button',{name:'সব অর্ডার',exact:true}).click();
  await expect(page.locator('.tracked-list-item')).toHaveCount(1);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)).toBe(false);
});
