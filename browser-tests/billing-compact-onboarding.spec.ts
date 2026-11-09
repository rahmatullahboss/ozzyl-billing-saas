import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('Owner onboarding ignores optional extra cashier; desktop POS fits viewport without page scroll',async({page})=>{
  test.setTimeout(75_000);
  const token=randomUUID().slice(0,9),email='compact-'+token+'@example.invalid';
  await page.setViewportSize({width:1360,height:900});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Compact QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Compact QA '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Compact-Testing-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  // Shop is ready for owner-operated checkout; no invited CASHIER membership needed.
  let profileReady=true;
  await page.route(/\/api\/shops\/[^/]+\/onboarding(?:\?.*)?$/,async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      profileReady,productsReady:true,cashierReady:false,firstInvoiceReady:true,
      printerVerified:false,printerVerificationManual:true
    })});
  });
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();
  await expect(page.getByRole('region',{name:'নতুন দোকান চালুর নির্দেশনা'})).toHaveCount(0);

  profileReady=false;
  await page.getByRole('button',{name:'নতুন বিল'}).first().click();
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  const setup=page.getByRole('region',{name:'নতুন দোকান চালুর নির্দেশনা'});
  await expect(setup).toBeVisible();
  await expect(setup).toContainText('২/৩ ধাপ সম্পন্ন');
  await expect(setup).not.toContainText('ক্যাশিয়ার সক্রিয় করুন');
  await expect(setup).toContainText('আলাদা ক্যাশিয়ার যোগ করা ঐচ্ছিক');

  // A larger quick catalog should use compact multi-column tiles, not tall cards.
  const quickProducts=Array.from({length:8},(_,i)=>({
    id:'00000000-0000-4000-8000-'+String(100000000000+i),
    name:'Quick Item '+(i+1),sku:'Q-'+(i+1),barcodeCode:'O'+String(100000+i),
    unitPriceMinor:1000,trackStock:false,stockOnHand:0,availablePieces:0,active:true
  }));
  await page.route(/\/api\/shops\/[^/]+\/products(?:\?.*)?$/,async route=>{
    if(route.request().method()!=='GET')return route.continue();
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({products:quickProducts})});
  });
  await page.getByRole('button',{name:'নতুন বিল'}).first().click();
  await expect(page.locator('.pos-product-card')).toHaveCount(8);
  for(const width of [1360,1280,1120]){
    await page.setViewportSize({width,height:900});
    const metrics=await page.evaluate(()=>{
      const doc=document.documentElement,layout=document.querySelector('.pos-layout')!.getBoundingClientRect();
      const catalog=document.querySelector('.pos-catalog-panel')!.getBoundingClientRect();
      const customer=document.querySelector('.pos-customer-panel')!.getBoundingClientRect();
      const checkout=document.querySelector('.pos-checkout')!.getBoundingClientRect();
      const firstCard=document.querySelector('.pos-product-card')!.getBoundingClientRect();
      const secondCard=document.querySelectorAll('.pos-product-card')[1]!.getBoundingClientRect();
      const confirm=document.querySelector('.pos-checkout-button')!.getBoundingClientRect();
      const h=window.innerHeight;
      return {width:doc.scrollWidth,viewport:doc.clientWidth,scrollHeight:doc.scrollHeight,
        h,layoutTop:layout.top,customerTop:customer.top,catalogTop:catalog.top,
        customerRight:customer.right,checkoutLeft:checkout.left,
        cardHeight:firstCard.height,firstCardTop:firstCard.top,secondCardTop:secondCard.top,
        checkoutBottom:checkout.bottom,confirmBottom:confirm.bottom,
        checkoutScroll:document.querySelector('.pos-checkout')!.scrollHeight,
        checkoutHeight:document.querySelector('.pos-checkout')!.clientHeight};
    });
    expect(metrics.width,'horizontal overflow at '+width).toBeLessThanOrEqual(metrics.viewport+1);
    expect(metrics.scrollHeight,'body must stay inside viewport at '+width).toBeLessThanOrEqual(metrics.h+2);
    expect(metrics.layoutTop,'work starts near top at '+width).toBeLessThan(165);
    expect(metrics.customerTop).toBeLessThan(165);
    expect(metrics.customerRight).toBeLessThanOrEqual(metrics.checkoutLeft+2);
    expect(metrics.catalogTop).toBeLessThan(295);
    expect(metrics.cardHeight,'compact quick tile at '+width).toBeLessThanOrEqual(66);
    expect(Math.abs(metrics.secondCardTop-metrics.firstCardTop),'quick products share a row at '+width).toBeLessThan(3);
    expect(metrics.checkoutBottom).toBeLessThanOrEqual(metrics.h+2);
    expect(metrics.confirmBottom,'cashier confirm visible without scrolling at '+width).toBeLessThanOrEqual(metrics.h+2);
  }

  await expect(page.locator('.pos-checkout .customer-picker')).toHaveCount(0);
  await expect(page.locator('.pos-customer-panel .customer-picker')).toHaveCount(1);
  await expect(page.getByLabel('শতাংশে ডিসকাউন্ট')).toBeVisible();
  await expect(page.getByLabel('টাকায় ডিসকাউন্ট')).toBeVisible();
  await page.getByRole('button',{name:'আরেকটি আইটেম যোগ করুন'}).click();
  for(let i=0;i<8;i++)await page.getByRole('button',{name:'আরেকটি আইটেম যোগ করুন'}).click();
  const panes=await page.evaluate(()=>({
    doc:document.documentElement.scrollHeight,screen:window.innerHeight,
    rows:document.querySelector('.pos-lines-scroll')!.scrollHeight,
    visible:document.querySelector('.pos-lines-scroll')!.clientHeight
  }));
  expect(panes.doc).toBeLessThanOrEqual(panes.screen+2);
  expect(panes.rows).toBeGreaterThan(panes.visible);

  await page.setViewportSize({width:390,height:844});
  await expect(page.getByLabel('গ্রাহকের মোবাইল নম্বর')).toBeVisible();
  const mobile=await page.evaluate(()=>({wide:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
  expect(mobile.wide).toBeLessThanOrEqual(mobile.viewport+1);
});
