import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('owner catalog, branded invoice, print formats and sticky sidebar',async({page})=>{
  const tag=randomUUID().slice(0,10),email='catalog-'+tag+'@example.invalid';
  const sample=Array.from({length:16},()=> 'a').join('');
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Shop Owner');
  await page.getByLabel('দোকানের নাম').fill('QA Grocery '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill(sample);
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByLabel('পণ্যের নাম').fill('প্রিমিয়াম চা');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('TEA-101');
  await page.getByLabel('বিক্রয় মূল্য (৳)').fill('45.50');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.getByText('পণ্য সেভ হয়েছে; এখন বিলে ব্যবহার করা যাবে।')).toBeVisible();

  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('দোকানের নাম').fill('ওজিল টেস্ট স্টোর');
  await page.getByLabel('দোকানের ঠিকানা').fill('প্রধান সড়ক, বরগুনা');
  await page.getByLabel('ফোন / যোগাযোগ').fill('01700000000');
  await page.getByLabel('বিলের শেষে বার্তা').fill('আবার আসবেন, ধন্যবাদ!');
  await page.getByLabel('প্রিন্টারের ধরন').selectOption('PAGE');
   await page.getByLabel('কাগজের মাপ').selectOption('A5');
  const imageBase64=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=70;canvas.height=50;
    const ctx=canvas.getContext('2d')!;ctx.fillStyle='#149a8a';ctx.fillRect(0,0,70,50);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({name:'test-logo.png',mimeType:'image/png',buffer:Buffer.from(imageBase64,'base64')});
  await expect(page.locator('.logo-control img')).toBeVisible();
  await page.getByRole('button',{name:'দোকানের তথ্য সেভ করুন'}).click();
  await expect(page.getByText('দোকানের তথ্য ও প্রিন্ট সেটিংস সেভ হয়েছে।')).toBeVisible();
  await page.getByRole('button',{name:'A5 Smart Invoice নির্বাচন করুন'}).click();
  await expect(page.locator('.invoice-studio-settings .invoice-template-choice.selected')).toContainText('A5 Smart Invoice');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await expect(page.locator('.invoice-studio-settings .invoice-template-choice.selected')).toContainText('সেভ করা');

  await page.getByRole('button',{name:'নতুন বিল'}).click();
  await expect(page.locator('.pos-workspace')).toBeVisible();
  await expect(page.locator('.pos-checkout')).toBeVisible();
  await page.getByLabel('পণ্য খুঁজুন').fill('প্রিমিয়াম');
  await expect(page.locator('.pos-product-card')).toHaveCount(1);
  await page.locator('.pos-product-card').click();
  await expect(page.getByLabel('পণ্যের নাম')).toHaveValue('প্রিমিয়াম চা');
  await expect(page.locator('.grand-total')).toContainText('৳45.50');
  await page.getByRole('button',{name:'আইটেম 1 বাড়ান'}).click();
  await expect(page.locator('.grand-total')).toContainText('৳91.00');
  await page.getByRole('button',{name:'আইটেম 1 কমান'}).click();
  await expect(page.locator('.grand-total')).toContainText('৳45.50');
  await page.screenshot({path:'docs/visual-evidence/ozzyl-billing-redesign-desktop.png',fullPage:true});
  await page.getByRole('button',{name:'নতুন করে শুরু'}).click();
  await page.getByLabel('সেভ করা পণ্য').selectOption({index:1});
  await expect(page.getByLabel('পণ্যের নাম')).toHaveValue('প্রিমিয়াম চা');
  await expect(page.getByLabel('দাম')).toHaveValue('45.50');
  await page.getByLabel('পরিমাণ').fill('2');
  await expect(page.locator('.grand-total')).toContainText('৳91.00');
  await page.getByLabel('গ্রাহকের নাম').fill('Catalog Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','34527869'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const dialog=page.getByRole('dialog',{name:'রসিদ'});
  await expect(dialog.locator('.r-header')).toContainText('ওজিল টেস্ট স্টোর');
  await expect(dialog.locator('.receipt-paper')).toHaveClass(/template-a5_smart/);
  await expect(dialog.locator('.r-header')).toContainText('প্রধান সড়ক, বরগুনা');
  await expect(dialog.locator('.receipt-logo')).toBeVisible();
  await expect(dialog.locator('.r-total')).toContainText('৳91.00');
  await expect(dialog.locator('.r-footer')).toContainText('আবার আসবেন, ধন্যবাদ!');
  await expect(dialog).not.toContainText('NBR অনুমোদিত');
  await dialog.locator('.receipt-paper').screenshot({path:'docs/visual-evidence/receipt-branded-preview.png'});
  const choices={a5_smart:'A5 Smart Invoice',a5_clean:'A5 Clean',a5_retail:'A5 Retail'} as const;
  for(const [style,label] of Object.entries(choices)){
    await dialog.getByRole('button',{name:label+' নির্বাচন করুন'}).click();
    await expect(dialog.locator('.receipt-paper')).toHaveClass(new RegExp('template-'+style));
    await dialog.locator('.receipt-paper').screenshot({path:'docs/visual-evidence/invoice-'+style+'-preview.png'});
  }
  await dialog.getByRole('button',{name:'A5 Smart Invoice নির্বাচন করুন'}).click();
  await page.getByLabel('প্রিন্টারের ধরন').selectOption('THERMAL');
  await page.getByLabel('প্রিন্টের কাগজ').selectOption('POS58');
  await page.emulateMedia({media:'print'});
  const thermal=await page.locator('.print-only .invoice-paper').evaluate(node=>{
    const band=node.querySelector('.receipt-band')!;
    const total=node.querySelector('.r-total')!;
    return {background:getComputedStyle(band).backgroundColor,totalBackground:getComputedStyle(total).backgroundColor,totalColor:getComputedStyle(total).color};
  });
  expect(thermal.background).toBe('rgb(255, 255, 255)');
  expect(thermal.totalBackground).toBe('rgb(255, 255, 255)');
  expect(thermal.totalColor).toBe('rgb(17, 17, 17)');
  await page.emulateMedia({media:'screen'});
  await page.getByLabel('প্রিন্টারের ধরন').selectOption('PAGE');
  await page.getByLabel('প্রিন্টের কাগজ').selectOption('A5');
  await dialog.getByRole('button',{name:'A5 Clean নির্বাচন করুন'}).click();
  const savedTemplate=await page.evaluate(async()=>{const me=await fetch('/api/me').then(r=>r.json());return (await fetch('/api/shops/'+me.shops[0].id+'/receipt-settings')).json();});
  expect(savedTemplate.defaultTemplate).toBe('a5_smart');
  const picker=page.getByLabel('প্রিন্টের কাগজ');
  await expect(picker).toHaveValue('A5');
  for(const [paper,pageName] of [['A4','receipt-a4'],['A5','receipt-a5'],['LETTER','receipt-letter'],['POS80','receipt-pos80'],['POS58','receipt-pos58']] as const){
    await page.getByLabel('প্রিন্টারের ধরন').selectOption(paper.startsWith('POS')?'THERMAL':'PAGE');
    await picker.selectOption(paper);
    await page.emulateMedia({media:'print'});
    const info=await page.locator('.print-only').evaluate(e=>({className:e.className,page:getComputedStyle(e).page,text:e.textContent||''}));
    expect(info.className).toContain('print-'+paper);
    expect(info.page).toBe(pageName);
    expect(info.text).toContain('প্রিমিয়াম চা');
    expect(info.text).not.toContain('NBR');
    if(paper==='A5')await page.locator('.print-only .receipt-paper').screenshot({path:'docs/visual-evidence/print-a5-browser.png'});
    if(paper==='A4'||paper==='A5'||paper==='LETTER'){
      const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
      const pattern=new RegExp(String.raw`/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)`,'g');
      const boxes=Array.from(pdf.toString('latin1').matchAll(pattern))
        .map(x=>({w:Number(x[1]),h:Number(x[2])}));
      expect(boxes.length).toBeGreaterThan(0);
      const required=paper==='A4'?{w:595,h:842}:paper==='A5'?{w:420,h:595}:{w:612,h:792};
      expect(Math.abs(boxes[0].w-required.w)).toBeLessThan(3);
      expect(Math.abs(boxes[0].h-required.h)).toBeLessThan(3);
    }
    await page.emulateMedia({media:'screen'});
  }
  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await page.getByRole('button',{name:'সম্পূর্ণ রিপোর্ট'}).click();
  await page.setViewportSize({width:1280,height:560});
  const info=await page.locator('.sidebar').evaluate(e=>{
    window.scrollTo(0,document.body.scrollHeight);
    const box=e.getBoundingClientRect(),bottom=e.querySelector('.sidebar-bottom')!.getBoundingClientRect();
    return {top:box.top,height:box.height,roleBottom:bottom.bottom,viewport:window.innerHeight};
  });
  expect(info.top).toBe(0);
  expect(info.height).toBeLessThanOrEqual(info.viewport+1);
  expect(info.roleBottom).toBeLessThanOrEqual(info.viewport+1);
});
