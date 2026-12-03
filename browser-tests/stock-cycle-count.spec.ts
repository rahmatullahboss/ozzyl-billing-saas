import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createDisposableOwnerBrowserSession} from './helpers/disposable-owner-session.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('G07 owner counted variance is pending then approved; stock and barcode catalog remain compatible',async({page})=>{
  const tag=randomUUID().slice(0,10);
  const {shopId}=await createDisposableOwnerBrowserSession(page,'Cycle Count Owner');
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByRole('button',{name:'CSV দিয়ে পণ্য আমদানি করুন'}).click();
  const product='Cycle QA Notebook '+tag;
  const csv='name,sku,unit_price,track_stock,initial_stock,cost_price,category,unit_code\n'
    +product+',CC-'+tag+',35.00,true,6,15.00,,PCS\n';
  await page.locator('.catalog-csv-file input[type=file]').setInputFiles({
    name:'count-products.csv',mimeType:'text/csv',buffer:Buffer.from(csv)
  });
  await expect(page.getByRole('button',{name:/আমদানি নিশ্চিত করুন/})).toBeEnabled();
  await page.getByRole('button',{name:/আমদানি নিশ্চিত করুন/}).click();
  await expect(page.getByText(/পণ্য আমদানি সফল/)).toBeVisible();
  const row=page.locator('.catalog-item').filter({hasText:product});
  await expect(row).toContainText('6 পিস মজুত');
  await row.getByRole('button',{name:/Cycle Count|স্টক গণনা/}).click();
  const dialog=page.getByRole('dialog',{name:'Cycle Count'});
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('সিস্টেমে মোট মজুত');
  await expect(dialog).toContainText('6 পিস');
  await dialog.getByRole('spinbutton',{name:'শারীরিক গণনায় পাওয়া'}).fill('5');
  await dialog.getByRole('textbox',{name:'গণনার পার্থক্যের কারণ'}).fill('One physically damaged');
  await dialog.getByRole('button',{name:'গণনা জমা দিন'}).click();
  await expect(dialog.getByText(/গণনা জমা হয়েছে/)).toBeVisible();
  await expect(dialog.getByText(/অনুমোদনের অপেক্ষায়/)).toBeVisible();
  const physicalBefore=await page.evaluate(async shopId=>{
    const response=await fetch('/api/shops/'+shopId+'/products?search=CC-');
    const payload=await response.json();
    return payload.products;
  },shopId);
  expect(physicalBefore.find((p:{name:string})=>p.name===product).stockOnHand).toBe(6);
  await dialog.getByRole('button',{name:'গণনা অনুমোদন করুন'}).click();
  await expect(dialog.getByText(/গণনা অনুমোদিত হয়েছে/)).toBeVisible();
  await expect(dialog.getByText('অনুমোদিত',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await expect(row).toContainText('5 পিস মজুত');
  // More than twenty valid count records on this one product must stay visible
  // through server-side paging, without leaking unrelated shop-product counts.
  const productId=(physicalBefore as Array<{id:string;name:string}>).find(p=>p.name===product)!.id;
  await page.evaluate(async({shopId,productId})=>{
    const s=await fetch('/api/shops/'+shopId+'/stock-counts/products/'+productId+'/snapshot').then(r=>r.json());
    for(let i=0;i<23;i++){
      const response=await fetch('/api/shops/'+shopId+'/stock-counts',{
        method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1',
          'idempotency-key':crypto.randomUUID()},
        body:JSON.stringify({productId,countedQuantity:'5',
          observedBaseUnits:s.physicalBaseUnits,
          observedStockRevision:s.stockRevision,
          reservedBaseUnits:s.reservedBaseUnits,varianceReason:null})
      });
      if(response.status!==201)throw Error('G07 paging fixture failed '+response.status);
    }
  },{shopId,productId});
  const cycleCountBtn = row.getByRole('button',{name:/Cycle Count|স্টক গণনা/});
  await cycleCountBtn.scrollIntoViewIfNeeded();
  await expect(cycleCountBtn).toBeVisible();
  await cycleCountBtn.click();
  const history=page.getByRole('dialog',{name:'Cycle Count'});
  await expect(history.locator('article.panel')).toHaveCount(20);
  await history.getByRole('button',{name:'আরও গণনা দেখুন'}).click();
  await expect(history.locator('article.panel')).toHaveCount(24);
  await expect(history.getByRole('button',{name:'আরও গণনা দেখুন'})).toHaveCount(0);
  await history.getByRole('button',{name:'বন্ধ'}).click();
  // One shared React layout must remain usable inside the Capacitor-sized width.
  await page.setViewportSize({width:390,height:844});
  const mobileCycleBtn = row.getByRole('button',{name:/Cycle Count|স্টক গণনা/});
  await mobileCycleBtn.scrollIntoViewIfNeeded();
  await expect(mobileCycleBtn).toBeVisible();
  await mobileCycleBtn.click();
  await expect(page.getByRole('dialog',{name:'Cycle Count'})).toContainText('5 পিস');
  const geometry=await page.getByRole('dialog',{name:'Cycle Count'}).boundingBox();
  expect(geometry).toBeTruthy();
  expect(geometry!.width).toBeLessThanOrEqual(400);
  await page.setViewportSize({width:320,height:700});
  const narrow=await page.getByRole('dialog',{name:'Cycle Count'}).boundingBox();
  expect(narrow).toBeTruthy();
  expect(narrow!.width).toBeLessThanOrEqual(320);
  await page.getByRole('dialog',{name:'Cycle Count'}).getByRole('button',{name:'বন্ধ'}).click();
  await page.setViewportSize({width:1366,height:768});
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  const enCycleBtn = row.getByRole('button',{name:/Cycle Count|স্টক গণনা/});
  await enCycleBtn.scrollIntoViewIfNeeded();
  await expect(enCycleBtn).toBeVisible();
  await enCycleBtn.click();
  const english=page.getByRole('dialog',{name:'Cycle Count'});
  await expect(english).toContainText('Physical stock in system');
  await expect(english).toContainText('5 pcs');
  await expect(english).not.toContainText('পিস');
  await expect(english).toContainText('Count history and approvals');
  await expect(english.getByRole('button',{name:'Submit count'})).toBeVisible();
  await expect(english.getByRole('button',{name:'Approve count'}).first()).toBeVisible();
  await expect(english.getByRole('button',{name:'Reject'}).first()).toBeVisible();
  await english.getByRole('button',{name:'Close'}).click();
});
