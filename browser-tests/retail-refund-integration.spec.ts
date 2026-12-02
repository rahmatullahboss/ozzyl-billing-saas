import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('Retail integrated browser: posted + refunded sale, receipt evidence, Owner dashboard analytics',async({page})=>{
  test.setTimeout(75_000);
  const tag=randomUUID().slice(0,10);
  const email='retail-refund-browser-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Refund QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Retail Refund QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('QA-Strict-Password-93');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  const {billId}=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(x=>x.json()) as {shops:Array<{id:string}>};
    const shopId=me.shops[0].id;
    const create=async(path:string,payload:object,idempotency=false)=>{
      const res=await fetch('/api/shops/'+shopId+path,{method:'POST',
        headers:{'content-type':'application/json','x-ozzyl-client':'1',
          ...(idempotency?{'idempotency-key':crypto.randomUUID()}:{})},
        credentials:'same-origin',body:JSON.stringify(payload)});
      const data=await res.json();if(!res.ok)throw Error(JSON.stringify(data));return data;
    };
    const prod=await create('/products',{
      name:'Browser Test Tea',sku:'BT-REFUND',unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:20
    });
    const lines=[{description:'Browser Test Tea',quantity:'2',unitPriceMinor:5000,productId:prod.id}];
    const customer={name:'QA Refund Buyer',phone:['017','49625873'].join('')};
    const bill=await create('/bills',{customer,lines,payments:[{method:'CASH',amountMinor:10000}]},true);
    await create('/bills',{customer,lines:[{...lines[0],quantity:'1'}],payments:[{method:'CASH',amountMinor:5000}]},true);
    return {billId:bill.id as string};
  });
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await expect(page.getByText('আমার বিক্রি')).toBeVisible();
  const firstRow=page.locator('.tablepanel tbody tr').filter({hasText:'৳100.00'});
  await expect(firstRow).toBeVisible();
  await firstRow.getByRole('button',{name:/রসিদ/}).click();
  const receipt=page.getByRole('dialog',{name:'রসিদ'});
  await expect(receipt).toBeVisible();
  await receipt.getByRole('button',{name:'রিফান্ড রেকর্ড'}).click();
  const dialog=page.getByRole('dialog',{name:'পূর্ণ বিক্রির রিফান্ড রেকর্ড'});
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/রিফান্ডের কারণ/).fill('Confirmed customer return in browser QA');
  await dialog.getByRole('checkbox',{name:/আমি নিশ্চিত করছি/}).check();
  await page.evaluate(()=>{
    const draws=new WeakMap<HTMLCanvasElement,string[]>();
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
      const entries=draws.get(this.canvas)??[];
      entries.push(String(text));draws.set(this.canvas,entries);
      if(maxWidth===undefined)original.call(this,text,x,y);else original.call(this,text,x,y,maxWidth);
    };
    const encode=HTMLCanvasElement.prototype.toDataURL;
    const rasters:Record<string,string>={};
    HTMLCanvasElement.prototype.toDataURL=function(type?,quality?){
      const src=encode.call(this,type,quality);
      if(draws.has(this))rasters[src]=draws.get(this)!.join(' ');
      return src;
    };
    Object.assign(window,{__refundRasterQA:rasters});
  });
  const snapshot=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/bills/'+billId+'/receipt'));
  await dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন'}).click();
  const receiptResponse=await snapshot;
  expect(receiptResponse.status()).toBe(200);
  const data=await receiptResponse.json();
  expect(data.refundRecordedMinor).toBe(10000);
  expect(data.refunds??[data.refund]).toEqual(expect.arrayContaining([expect.objectContaining({
    amountMinor:10000,reason:'Confirmed customer return in browser QA',recordedOnly:true
  })]));
  await expect(dialog).toHaveCount(0);
  const image=receipt.locator('img.thermal-raster-preview');
  await expect(image).toBeVisible();
  const rasterText=()=>image.evaluate(img=>(window as unknown as {__refundRasterQA:Record<string,string>}).__refundRasterQA[img.getAttribute('src')!]??'');
  await expect.poll(rasterText).toContain('রিফান্ডের মোট রেকর্ড');
  expect(await rasterText()).toContain('৳100.00');
  expect(await rasterText()).toContain('স্বয়ংক্রিয়ভাবে ফেরত যায়নি');
  expect(await rasterText()).toContain('Confirmed customer return in browser QA');
  await expect(page.locator('.print-only img.thermal-raster-paper')).toHaveAttribute('src',(await image.getAttribute('src'))!);
  await expect(receipt.getByRole('button',{name:'রিফান্ড রেকর্ড'})).toHaveCount(0);
  await receipt.getByRole('button',{name:'বন্ধ',exact:true}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'সম্পূর্ণ রিপোর্ট'}).click();
  await expect(page.getByText('রিফান্ড রেকর্ড সংখ্যা')).toBeVisible();
  await expect(page.locator('main')).toContainText('রিফান্ডের রেকর্ড ৳100.00');
  await expect(page.locator('main')).toContainText('টাকা আদায় ৳150.00');
  // F4: keep the owner-facing recorded net separate from issue-date sales.
  await expect(page.locator('.insight-category').filter({hasText:'আদায় − ফেরত (নিট)'})).toContainText('৳50.00');
  await expect(page.locator('.insight-category').filter({hasText:'নথিভুক্ত ফেরত'})).toContainText('৳100.00');
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'ড্যাশবোর্ড',exact:true}).click();
  const product=page.locator('.retail-insights').first();
  await expect(product.getByRole('heading',{name:'পণ্য বিক্রি ও স্টকের মূল্যায়ন'})).toBeVisible();
  await expect(product.getByText('Browser Test Tea').first()).toBeVisible();
  const response=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json()) as {shops:Array<{id:string}>};
    const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
    const shop=me.shops[0].id;
    return fetch('/api/shops/'+shop+'/retail/analytics/insights?from='+day+'&to='+day)
      .then(r=>r.json()) as Promise<{topProducts:Array<{quantitySold:string}>}>;
  });
  expect(Number(response.topProducts[0].quantitySold)).toBe(1);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'সেটিংস',exact:true}).click();
  await page.locator('.account-permission-details summary').click();
  await expect(page.locator('.account-permission-details').getByRole('heading',{name:/রিফান্ড অনুমতি/})).toBeVisible();
  await expect(page.locator('.account-permission-details').getByRole('checkbox',{name:/নিজের আজকের বিল রিফান্ডের অনুমতি দিন/})).not.toBeChecked();
  expect(billId).toMatch(/^[0-9a-f-]{36}$/);
});
