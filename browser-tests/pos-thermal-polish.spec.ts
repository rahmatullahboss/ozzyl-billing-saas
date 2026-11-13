import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';



test('Bluetooth raster renders each selected thermal design, with correct 58/80 dot widths',async({page})=>{
  await page.goto('/login');
  const variants=await page.evaluate(async()=>{
    const modulePath='/thermal-receipt.ts';
    const {renderThermalReceipt}=await import(/* @vite-ignore */ modulePath);
    const bill={
      number:'000125',issuedAt:'2026-11-06T11:00:00+06:00',status:'POSTED',totalMinor:79500,
      storeName:'বাংলা রিটেইল দোকান',storeAddress:'বাংলাদেশ',storePhone:'01700000000',
      storeLogoDataUrl:null,footer:'আবার আসবেন',
      lines:[{description:'বাংলা দীর্ঘ পণ্যের নাম ৫০০ গ্রাম',quantity:'2',unitPriceMinor:28000,lineTotalMinor:56000},
        {description:'বিস্কুট',quantity:'3',unitPriceMinor:4500,lineTotalMinor:13500},
        {description:'চিনি',quantity:'1',unitPriceMinor:10000,lineTotalMinor:10000}],
      payments:[{method:'CASH',amountMinor:79500}]
    };
    const checks=[];
    for(const [paper,templates] of [
      ['POS58',['pos58_compact','pos58_minimal','pos58_dense','pos58_bold','pos58_photo_premium','pos58_photo_clean','pos58_photo_bilingual']],
      ['POS80',['pos80_classic','pos80_brand','pos80_modern','pos80_itemized','pos80_photo_premium','pos80_photo_clean','pos80_photo_bilingual']]
    ] as const){
      for(const template of templates){
        const canvas=await renderThermalReceipt(bill,paper,template);
        const blob=canvas.toDataURL('image/png');
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(blob));
        checks.push({paper,template,width:canvas.width,height:canvas.height,
          fingerprint:Array.from(new Uint8Array(hash)).map(b=>b.toString(16).padStart(2,'0')).join('')});
      }
    }
    return checks;
  });
  expect(variants).toHaveLength(14);
  expect(variants.filter(x=>x.paper==='POS58').every(x=>x.width===384&&x.height>120)).toBe(true);
  expect(variants.filter(x=>x.paper==='POS80').every(x=>x.width===576&&x.height>120)).toBe(true);
  expect(new Set(variants.filter(x=>x.paper==='POS58').map(x=>x.fingerprint)).size).toBe(7);
  expect(new Set(variants.filter(x=>x.paper==='POS80').map(x=>x.fingerprint)).size).toBe(7);
});

test('POS 58/80: professional two-line item hierarchy and 14 visually distinct receipts',async({page})=>{
  const stamp=randomUUID().slice(0,10),email='pospolish-'+stamp+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('POS Polish QA');
  await page.getByLabel('দোকানের নাম').fill('Receipt Studio '+stamp);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Receipt-Print-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();

  const preview=page.locator('.invoice-settings-preview .thermal-redesign');
  const gallery=page.locator('.invoice-studio-settings .invoice-template-choice');
  const printer=page.getByLabel('প্রিন্টারের ধরন',{exact:true}),paper=page.getByLabel('কাগজের মাপ',{exact:true});
  await expect(printer).toHaveValue('THERMAL');
  await expect(paper).toHaveValue('POS80');
  await page.setViewportSize({width:1440,height:900});
  const galleryColumns=await page.locator('.invoice-studio-settings .invoice-template-grid')
    .evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);
  expect(galleryColumns).toBe(4);

  for(const [size,choices] of [
    ['POS80',[
      ['pos80_classic','Classic Receipt'],
      ['pos80_brand','Brand Signature'],
      ['pos80_modern','Modern POS'],
      ['pos80_itemized','Itemized Retail']
    ]],
    ['POS58',[
      ['pos58_compact','Compact Essentials'],
      ['pos58_minimal','Minimal Strip'],
      ['pos58_dense','Dense Ledger'],
      ['pos58_bold','Bold Counter']
    ]]
  ] as const){
    await paper.selectOption(size);
    await expect(gallery).toHaveCount(7);
    await expect(page.locator('.invoice-template-choice .thermal-mini')).toHaveCount(7);
    const signatures:string[]=[];
    for(const [id,label] of choices){
      await page.getByRole('button',{name:label+' নির্বাচন করুন'}).click();
      await expect(preview).toHaveClass(new RegExp('template-'+id));
      await expect(preview.locator('.r-line')).toHaveCount(3);
      await expect(preview.locator('.thermal-line-main')).toHaveCount(3);
      await expect(preview.locator('.thermal-line-sub')).toHaveCount(3);
      await expect(preview.locator('.r-th span')).toHaveCount(2);
      await expect(preview.locator('.r-total strong')).toContainText('795.00');
      const metrics=await preview.evaluate(el=>{
        const header=el.querySelector('.r-header')!;
        const band=el.querySelector('.receipt-band')!;
        const th=el.querySelector('.r-th')!;
        const total=el.querySelector('.r-total')!;
        const parent=el.querySelector('.thermal-items')!.getBoundingClientRect();
        const amounts=Array.from(el.querySelectorAll('.thermal-line-amount')) as HTMLElement[];
        return {
          signature:[getComputedStyle(header).textAlign,getComputedStyle(header).borderTopWidth,
            getComputedStyle(header).borderLeftWidth,getComputedStyle(header).paddingTop,
            getComputedStyle(band).borderTopWidth,getComputedStyle(th).backgroundColor,
            getComputedStyle(total).borderTopWidth,getComputedStyle(total).borderLeftWidth].join('|'),
          noClipping:amounts.every(amount=>amount.getBoundingClientRect().right<=parent.right+2),
          rowsBlock:getComputedStyle(el.querySelector('.thermal-line')!).display==='block'
        };
      });
      expect(metrics.noClipping).toBe(true);
      expect(metrics.rowsBlock).toBe(true);
      signatures.push(metrics.signature);
    }
    expect(new Set(signatures).size).toBe(4);
    await preview.screenshot({path:'docs/visual-evidence/'+size.toLowerCase()+'-polished-thermal-receipt.png'});
  }
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.invoice-studio-settings .invoice-template-choice.selected')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)).toBe(false);
  const existing=await page.evaluate(async()=>{
    const user=await fetch('/api/me').then(x=>x.json());
    return fetch('/api/shops/'+user.shops[0].id+'/receipt-settings').then(x=>x.json());
  });
  expect(existing.defaultPaper).toBe('POS80');
  expect(existing.defaultTemplate).toBe('classic');
});
