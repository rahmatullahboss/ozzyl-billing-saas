import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createDisposableOwnerBrowserSession} from './helpers/disposable-owner-session.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('G08 Chromium: paged parent groups and variants are never silently hidden',async({page})=>{
  const tag=randomUUID().slice(0,9);
  const {shopId}=await createDisposableOwnerBrowserSession(page,'Variant Paging Owner');
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  const info=await page.evaluate(async({shopId,tag})=>{
    const request=async(path:string,payload:unknown)=>{
      const r=await fetch('/api/shops/'+shopId+'/variant-groups'+path,{
        method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1',
          'idempotency-key':crypto.randomUUID()},
        body:JSON.stringify(payload)
      });
      if(!r.ok)throw Error('G08 browser fixture '+r.status+': '+await r.text());
      return r.json();
    };
    const family='AAA Variant Group '+tag;
    const g=await request('',{name:family,unitCode:'PCS',categoryId:null});
    for(let i=1;i<=23;i++){
      await request('/'+g.parentId+'/variants',{
        size:'S'+String(i).padStart(3,'0'),color:'Blue',sku:'PAG-'+tag+'-'+i,
        unitPriceMinor:15000,costPriceMinor:null,initialStockQuantity:'1',active:true
      });
    }
    for(let i=1;i<=22;i++){
      await request('',{name:'ZZZ Variant Group '+tag+' '+String(i).padStart(3,'0'),
        unitCode:'PCS',categoryId:null});
    }
    return {family};
  },{shopId,tag});
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByRole('button',{name:/Size \/ Color Variants তৈরি করুন|সাইজ \/ রঙের ভ্যারিয়েন্ট/}).click();
  const dialog=page.getByRole('dialog',{name:'Product Variants'});
  const dropdown=dialog.getByRole('combobox',{name:'Parent Group'});
  await expect(dropdown.locator('option')).toHaveCount(20);
  await expect(dialog.getByRole('button',{name:'আরও গ্রুপ দেখুন'})).toBeVisible();
  await expect(dialog.locator('article.panel')).toHaveCount(20);
  await dialog.getByRole('button',{name:'আরও Variant দেখুন'}).click();
  await expect(dialog.locator('article.panel')).toHaveCount(23);
  await expect(dialog).toContainText('PAG-'+tag+'-23');
  await dialog.getByRole('button',{name:'আরও গ্রুপ দেখুন'}).click();
  await expect(dropdown.locator('option')).toHaveCount(23);
  await expect(dropdown).toContainText('ZZZ Variant Group '+tag+' 022');
  // Creating a parent after the first page must focus it through the
  // dedicated tenant-scoped GET route, not lose it behind pagination.
  const focused='ZZZZ Focus '+tag;
  await dialog.getByRole('textbox',{name:'গ্রুপের নাম'}).fill(focused);
  await dialog.getByRole('button',{name:'গ্রুপ তৈরি করুন'}).click();
  await expect(dialog.getByText('Parent Group তৈরি হয়েছে।')).toBeVisible();
  await expect(dropdown).toContainText(focused);
  await expect(dropdown.locator('option:checked')).toContainText(focused);
  await expect(dialog.getByRole('button',{name:'আরও গ্রুপ দেখুন'})).toBeVisible();
  await page.setViewportSize({width:320,height:700});
  const box=await dialog.boundingBox();
  expect(box).toBeTruthy();expect(box!.width).toBeLessThanOrEqual(320);
  expect(info.family).toContain('AAA Variant Group');
});
