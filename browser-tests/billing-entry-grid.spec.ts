import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('customer and product search share top row, quick-add strip leaves maximum room for bill lines',async({page})=>{
  test.setTimeout(85_000);
  const token=randomUUID().slice(0,9);
  const email='top-grid-'+token+'@example.invalid';
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Top Grid QA');
  await page.getByLabel('দোকানের নাম').fill('Billing Layout '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('TopGrid-2026-Password');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  const products=Array.from({length:12},(_,i)=>({
    id:'00000000-0000-4000-8000-'+String(160000000000+i),
    name:'Quick Test Product '+(i+1),sku:'TOP-'+(100+i),
    barcodeCode:'Q'+(120000+i),unitPriceMinor:(i+1)*1250,
    trackStock:false,stockOnHand:0,availablePieces:0,active:true
  }));
  await page.route(/\/api\/shops\/[^/]+\/products(?:\?.*)?$/,async route=>{
    if(route.request().method()!=='GET')return route.continue();
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({products})});
  });
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  await page.getByRole('button',{name:'নতুন বিল'}).first().click();
  await expect(page.locator('.pos-product-card')).toHaveCount(8);
  await expect(page.locator('.pos-entry-row .pos-customer-panel')).toBeVisible();
  await expect(page.locator('.pos-entry-row .pos-catalog-panel')).toBeVisible();
  await expect(page.locator('.pos-entry-row > *')).toHaveCount(2);
  await expect(page.locator('.pos-catalog-panel .document-scan-assist-compact')).toBeVisible();
  await expect(page.locator('.pos-quick-panel .pos-products-section')).toBeVisible();
  await expect(page.locator('.pos-catalog-panel .pos-products-section')).toHaveCount(0);
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
  await page.getByLabel('গ্রাহকের নাম').fill('Layout Checkout Customer');
  await page.locator('.pos-quick-panel .pos-product-card').first().click();

  for(const [width,height] of [[1440,900],[1366,768],[1120,740],[1024,768],[960,740],[768,1024],[390,844],[320,700]]){
    await page.setViewportSize({width,height});
    const rects=await page.evaluate(()=>{
      const rect=(selector:string)=>document.querySelector(selector)!.getBoundingClientRect();
      const customer=rect('.pos-customer-panel'), search=rect('.pos-catalog-panel');
      const quick=rect('.pos-quick-panel'),bill=rect('.pos-bill-items');
      const first=rect('.pos-quick-panel .pos-product-card');
      const quickViewport=rect('.pos-quick-panel .pos-products-section');
      const confirm=rect('.pos-checkout-button');
      return {docOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        bodyOverflow:document.documentElement.scrollHeight-window.innerHeight,
        customer:{x:customer.x,y:customer.y,w:customer.width,bottom:customer.bottom},
        search:{x:search.x,y:search.y,w:search.width,bottom:search.bottom},
        quick:{y:quick.y,bottom:quick.bottom,height:quick.height},
        bill:{y:bill.y,height:bill.height},
        firstCardBottom:first.bottom,quickViewportBottom:quickViewport.bottom,
        confirmBottom:confirm.bottom};
    });
    expect(rects.docOverflow,'no horizontal document overflow '+width).toBeLessThanOrEqual(1);
    if(width>=961&&height>=740){
      expect(rects.customer.x+rects.customer.w,'customer stays beside search '+width)
        .toBeLessThanOrEqual(rects.search.x+3);
      expect(Math.abs(rects.customer.y-rects.search.y),'top row aligned '+width).toBeLessThan(3);
      expect(rects.quick.y,'quick add is after top row '+width).toBeGreaterThanOrEqual(Math.max(rects.customer.bottom,rects.search.bottom)-2);
      expect(rects.bill.y,'bill list is below quick strip '+width).toBeGreaterThanOrEqual(rects.quick.bottom-2);
      expect(rects.bill.height,'larger cart editing area at '+width).toBeGreaterThanOrEqual(190);
      expect(rects.bodyOverflow,'desktop document must not scroll '+width).toBeLessThanOrEqual(2);
      expect(rects.confirmBottom,'confirm visible at '+width).toBeLessThanOrEqual(height+2);
      expect(rects.firstCardBottom,'first quick-add button not clipped at '+width).toBeLessThanOrEqual(rects.quickViewportBottom+2);
    }
    if(width<681){
      expect(rects.search.y,'mobile search below customer').toBeGreaterThanOrEqual(rects.customer.bottom-2);
      expect(rects.quick.y,'mobile quick add after search').toBeGreaterThanOrEqual(rects.search.bottom-2);
      await expect(page.getByLabel('গ্রাহকের মোবাইল নম্বর')).toBeVisible();
      await expect(page.getByLabel('পণ্য খুঁজুন')).toBeVisible();
    }
    if(width===1024||width===390){
      await page.screenshot({path:'test-results/pos-new-entry-'+width+'.png',fullPage:width<961,animations:'disabled'});
    }
  }

  // A long bill must scroll in its own pane, while checkout remains in view.
  await page.setViewportSize({width:1024,height:768});
  for(let i=0;i<9;i++)await page.getByRole('button',{name:'আরেকটি আইটেম যোগ করুন'}).click();
  const heights=await page.locator('.pos-lines-scroll').evaluate(el=>({
    scroll:el.scrollHeight,visible:el.clientHeight,
    document:document.documentElement.scrollHeight,screen:innerHeight
  }));
  expect(heights.scroll).toBeGreaterThan(heights.visible);
  expect(heights.document).toBeLessThanOrEqual(heights.screen+2);
  await expect(page.locator('.pos-checkout-button')).toBeVisible();
});
