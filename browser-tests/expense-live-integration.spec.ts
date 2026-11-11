import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

function bdToday(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=(type:string)=>parts.find(p=>p.type===type)?.value||'';
  return [get('year'),get('month'),get('day')].join('-');
}

test('Owner real API: categories → 1000 expense + 300 paid → 200 due settlement → CSV → mobile view',async({page})=>{
  test.setTimeout(55_000);
  const tag=randomUUID().replaceAll('-','').slice(0,12),email='expense-real-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Expense Real Owner');
  await page.getByLabel('দোকানের নাম').fill('QA Expense '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('expenseTestPassword93');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'খরচ ব্যবস্থাপনা',exact:true}).click();
  await expect(page.getByRole('heading',{name:'খরচ ব্যবস্থাপনা'})).toBeVisible();

  const shopId=await page.evaluate(async()=>{
    const res=await fetch('/api/me',{credentials:'same-origin'});
    const data=await res.json() as {shops:Array<{id:string}>};
    return data.shops[0].id;
  });
  const apiBase='/api/shops/'+shopId;

  await page.getByRole('button',{name:'ক্যাটাগরি',exact:true}).click();
  await page.getByRole('button',{name:'ডিফল্ট ক্যাটাগরি তৈরি করুন'}).click();
  await expect(page.getByText('দোকান ভাড়া')).toBeVisible();
  await page.getByRole('button',{name:'ওভারভিউ'}).click();

  await page.getByRole('button',{name:'নতুন খরচ'}).click();
  const add=page.getByRole('dialog',{name:'নতুন খরচ যোগ করুন'});
  await add.getByLabel('খরচের ক্যাটাগরি').selectOption({label:'দোকান ভাড়া'});
  await add.getByLabel('খরচের নাম').fill('QA নভেম্বর দোকান ভাড়া');
  await add.getByLabel('মোট খরচ *').fill('1000');
  await add.locator('input[name="expense-payment-choice"][value="partial"]').check();
  await add.getByLabel('এখন কত টাকা দেওয়া হলো *').fill('300');
  await add.getByRole('button',{name:'খরচ সেভ করুন'}).click();
  const detail=page.getByRole('dialog',{name:'QA নভেম্বর দোকান ভাড়া'});
  await expect(detail).toBeVisible();
  await expect(detail.locator('.expense-detail-total')).toContainText('৳1,000.00');
  await expect(detail.locator('.expense-detail-total')).toContainText('৳300.00');
  await expect(detail.locator('.expense-detail-total')).toContainText('৳700.00');
  await detail.getByRole('button',{name:'বকেয়া পরিশোধ'}).click();
  await detail.getByLabel('পরিশোধের পরিমাণ').fill('200');
  await detail.getByRole('button',{name:'পেমেন্ট সেভ করুন'}).click();
  await expect(detail.locator('.expense-detail-total')).toContainText('৳500.00');
  await detail.getByRole('button',{name:'ভাউচার'}).click();
  const voucher=page.getByRole('dialog',{name:'খরচের ভাউচার'});
  await expect(voucher).toContainText('QA নভেম্বর দোকান ভাড়া');
  await voucher.getByRole('combobox',{name:'কাগজের মাপ',exact:true}).selectOption('A5');
  await page.emulateMedia({media:'print'});
  await expect(page.locator('#expense-voucher-print')).toBeVisible();
  await page.emulateMedia({media:'screen'});
  await voucher.getByRole('button',{name:'ভাউচার বন্ধ করুন'}).click();
  await detail.getByRole('button',{name:'বিস্তারিত বন্ধ করুন'}).click();

  await expect(page.locator('.expense-metric-grid')).toContainText('৳1,000.00');
  await expect(page.locator('.expense-metric-grid')).toContainText('৳500.00');
  const date=bdToday();
  const report=await page.evaluate(async({base,date})=>{
    const response=await fetch(base+'/expense-reports?from='+date+'&to='+date);
    return {status:response.status,data:await response.json()};
  },{base:apiBase,date});
  expect(report.status).toBe(200);
  expect(report.data.incurredMinor).toBe(100000);
  expect(report.data.paidMinor).toBe(50000);
  expect(report.data.outstandingAllTimeMinor).toBe(50000);
  const [download]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('button',{name:'CSV'}).click()
  ]);
  expect(download.suggestedFilename()).toContain('ozzyl-expenses-');

  await page.setViewportSize({width:390,height:844});
  const metrics=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,content:document.documentElement.scrollWidth}));
  expect(metrics.content).toBeLessThanOrEqual(metrics.viewport+1);
  await page.screenshot({path:'test-results/expense-real-mobile-390.png'});
  await page.getByRole('button',{name:'আরও মোবাইল মেনু'}).click();
  await expect(page.getByRole('dialog',{name:'মোবাইল মেনু'}).getByRole('button',{name:'খরচ ব্যবস্থাপনা'})).toBeVisible();
});
