import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';
import {PRINT_PAPERS,templatesForPaper,defaultPrinterForPaper} from '../shared/print-profile-contract.js';

test('owner dashboard, invoice gallery and responsive visual evidence',async({page})=>{
  const id=randomUUID().slice(0,8),email='design-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Design QA');
  await page.getByLabel('দোকানের নাম').fill('Ozzyl Design '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('visual-design-qa-99');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  const brandColors=await page.evaluate(()=>{
    const root=getComputedStyle(document.documentElement);
    return {
      teal:root.getPropertyValue('--brand-teal').trim(),
      deep:root.getPropertyValue('--brand-deep').trim(),
      primary:getComputedStyle(document.querySelector('.app .primary')!).backgroundColor,
      sidebar:getComputedStyle(document.querySelector('.app .sidebar')!).backgroundColor,
      nav:getComputedStyle(document.querySelector('.app .sidebar nav button.active')!).backgroundColor
    };
  });
  expect(brandColors).toEqual({teal:'#078875',deep:'#123944',primary:'rgb(7, 136, 117)',sidebar:'rgb(18, 57, 68)',nav:'rgb(39, 197, 165)'});

  await page.getByLabel('পণ্যের নাম').fill('বিশেষ বাংলা চা ৫০০ গ্রাম');
  await page.getByLabel('দাম').fill('250');
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:test.info().outputPath('ozzyl-pos-billing-desktop.png'),fullPage:true});
  await page.getByLabel('গ্রাহকের নাম').fill('Invoice Studio Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','43692785'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  await expect(page.getByRole('dialog',{name:'রসিদ'})).toBeVisible();
  await page.locator('.invoice-studio-modal').screenshot({path:test.info().outputPath('ozzyl-invoice-preview-desktop.png')});
  await page.getByRole('dialog',{name:'রসিদ'}).getByRole('button',{name:'বন্ধ'}).click();

  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'ড্যাশবোর্ড'}).click();
  await expect(page.getByRole('heading',{name:'ড্যাশবোর্ড'})).toBeVisible();
  await expect(page.locator('.saas-kpi-grid')).toContainText('৳250.00');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('.saas-dashboard').screenshot({path:test.info().outputPath('ozzyl-dashboard-desktop.png')});
  await page.screenshot({path:test.info().outputPath('ozzyl-dashboard-full-desktop.png'),fullPage:true});
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'সম্পূর্ণ রিপোর্ট'}).click();
  await expect(page.getByRole('heading',{name:'দোকানের সম্পূর্ণ হিসাব'})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('ozzyl-reports-desktop.png'),fullPage:true});
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'কর্মচারী',exact:true}).click();
  await page.screenshot({path:test.info().outputPath('ozzyl-staff-desktop.png'),fullPage:true});
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.screenshot({path:test.info().outputPath('ozzyl-products-desktop.png'),fullPage:true});
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'ড্যাশবোর্ড'}).click();
  await page.setViewportSize({width:820,height:1000});
  await page.locator('.saas-dashboard').screenshot({path:test.info().outputPath('ozzyl-dashboard-tablet.png')});
  await page.setViewportSize({width:390,height:844});
  const view=await page.locator('.saas-dashboard').evaluate(node=>({right:node.getBoundingClientRect().right,window:window.innerWidth}));
  expect(view.right).toBeLessThanOrEqual(view.window+1);
  await page.locator('.saas-dashboard').screenshot({path:test.info().outputPath('ozzyl-dashboard-mobile.png')});
  await page.setViewportSize({width:1440,height:900});

  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await expect(page.locator('.invoice-template-choice')).toHaveCount(7);
  let rendered=0;
  for(const paper of PRINT_PAPERS){
    await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption(defaultPrinterForPaper(paper));
    await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption(paper);
    const templates=templatesForPaper(paper);
    await expect(page.locator('.invoice-studio-settings .invoice-template-choice')).toHaveCount(templates.length);
    for(const template of templates){
      await page.getByRole('button',{name:template.name+' নির্বাচন করুন'}).click();
      await expect(page.locator('.invoice-settings-preview .receipt-paper')).toHaveClass(new RegExp('template-'+template.id));
      rendered++;
    }
  }
  expect(rendered).toBe(25);
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('THERMAL');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS80');
  await page.getByRole('button',{name:'Brand Signature নির্বাচন করুন'}).click();
  await expect(page.locator('.invoice-settings-preview .receipt-paper')).toHaveClass(/template-pos80_brand/);
  // Live preview is a draft only; no server save until the OWNER clicks Save.
  const profileChecks=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const url='/api/shops/'+me.shops[0].id+'/receipt-settings';
    const saved=await fetch(url).then(r=>r.json());
    const put=(body:object)=>fetch(url,{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
    const wrongPrinter=await put({...saved,printerType:'PAGE',defaultPaper:'POS80'});
    const wrongTemplate=await put({...saved,defaultTemplate:'a4_ledger'});
    const wrongPreference=await put({...saved,templatePreferences:{A4:'pos58_dense'}});
    const unchanged=await fetch(url).then(r=>r.json());
    return {before:saved.defaultTemplate,after:unchanged.defaultTemplate,
      printer:wrongPrinter.status,template:wrongTemplate.status,preference:wrongPreference.status};
  });
  expect(profileChecks).toEqual({before:'classic',after:'classic',printer:422,template:422,preference:422});
  // Save A4 first, then POS80: the other paper's saved selection must survive.
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('A4');
  await page.getByRole('button',{name:'A4 Emerald নির্বাচন করুন'}).click();
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('THERMAL');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS80');
  await page.getByRole('button',{name:'Brand Signature নির্বাচন করুন'}).click();
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  const savedProfiles=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    return fetch('/api/shops/'+me.shops[0].id+'/receipt-settings').then(r=>r.json());
  });
  expect(savedProfiles.defaultTemplate).toBe('pos80_brand');
  expect(savedProfiles.templatePreferences.A4).toBe('a4_emerald');
  expect(savedProfiles.templatePreferences.POS80).toBe('pos80_brand');
  await page.locator('.invoice-studio-settings').screenshot({path:test.info().outputPath('ozzyl-template-studio-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('.invoice-studio-settings').screenshot({path:test.info().outputPath('ozzyl-template-studio-mobile.png')});
  await page.reload();
  await page.getByRole('button',{name:'আরও মোবাইল মেনু'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('dialog',{name:'মোবাইল মেনু'}).getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await expect(page.getByLabel('কাগজের মাপ',{exact:true})).toHaveValue('POS80');
  await expect(page.locator('.invoice-studio-settings .invoice-template-choice.selected')).toContainText('Brand Signature');
});

test('50-line Bengali invoice prints with Settings-saved A4, A5 and POS58 profiles',async({page})=>{
  const id=randomUUID().slice(0,8),email='longprint-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Large Invoice QA');
  await page.getByLabel('দোকানের নাম').fill('Long Print '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('visual-design-qa-99');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  // Authentication completes asynchronously after the verification token is consumed.
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('A4');
  await page.getByRole('button',{name:'A4 Ledger নির্বাচন করুন'}).click();
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  const bill=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json());
    const lines=Array.from({length:50},(_,i)=>({description:'দীর্ঘ বাংলা পণ্যের নাম – Premium bulk invoice item '+String(i+1)+' / বিশেষ পণ্য ২০২৬',quantity:'1',unitPriceMinor:12345}));
    const result=await fetch('/api/shops/'+me.shops[0].id+'/bills',{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':crypto.randomUUID()},body:JSON.stringify({customer:{name:'Long Print Buyer',phone:['017','68253947'].join('')},lines,payments:[{method:'CASH',amountMinor:617250}]})});
    return {id:(await result.json()).id,status:result.status};
  });
  expect(bill.status).toBe(201);
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await page.locator('.tablepanel').getByRole('button',{name:'রসিদ'}).first().click();
  const dialog=page.getByRole('dialog',{name:'রসিদ'});
  await expect(dialog.getByLabel('প্রিন্টের কাগজ')).toHaveCount(0);
  await expect(dialog.locator('.invoice-modal-gallery')).toHaveCount(0);
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.print-only .r-line')).toHaveCount(50);
  const pageSize=await page.locator('.print-only').evaluate(node=>getComputedStyle(node).page);
  expect(pageSize).toBe('receipt-a4');
  const pdf=await page.pdf({path:test.info().outputPath('ozzyl-50-lines-ledger-a4.pdf'),preferCSSPageSize:true,printBackground:true});
  const count=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
  expect(count).toBeGreaterThan(1);
  await page.emulateMedia({media:'screen'});
  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('A5');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await page.locator('.tablepanel').getByRole('button',{name:'রসিদ'}).first().click();
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.print-only .r-line')).toHaveCount(50);
  expect(await page.locator('.print-only').evaluate(node=>getComputedStyle(node).page)).toBe('receipt-a5');
  await page.evaluate(async()=>{await document.fonts.ready;});
  const pdfA5=await page.pdf({path:test.info().outputPath('50-lines-a5.pdf'),preferCSSPageSize:true,printBackground:true});
  expect((pdfA5.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length).toBeGreaterThan(1);
  await page.emulateMedia({media:'screen'});
  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('THERMAL');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS58');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  // Observe the actual final receipt canvas, not a legacy HTML thermal template.
  await page.evaluate(()=>{
    const draws=new WeakMap<HTMLCanvasElement,{text:string;y:number}[]>();
    const fill=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
      const entries=draws.get(this.canvas)??[];
      entries.push({text:String(text),y});
      draws.set(this.canvas,entries);
      if(maxWidth===undefined)fill.call(this,text,x,y);
      else fill.call(this,text,x,y,maxWidth);
    };
    const encode=HTMLCanvasElement.prototype.toDataURL;
    const receipts:{src:string;width:number;height:number;draws:{text:string;y:number}[]}[]=[];
    HTMLCanvasElement.prototype.toDataURL=function(type?,quality?){
      const src=encode.call(this,type,quality);
      if(this.width===384&&draws.has(this))receipts.push({src,width:this.width,height:this.height,draws:draws.get(this)!});
      return src;
    };
    Object.assign(window,{__longReceiptQA:receipts});
  });
  await page.locator('.tablepanel').getByRole('button',{name:'রসিদ'}).first().click();
  const preview=dialog.locator('img.thermal-raster-preview');
  await expect(preview).toBeVisible();
  await expect.poll(()=>preview.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(384);
  const bitmap=await preview.getAttribute('src');
  const drawn=await page.evaluate(src=>{
    const records=(window as unknown as {__longReceiptQA:{src:string;width:number;height:number;draws:{text:string;y:number}[]}[]}).__longReceiptQA;
    const receipt=records.find(r=>r.src===src);
    return receipt?{width:receipt.width,height:receipt.height,draws:receipt.draws}:null;
  },bitmap);
  expect(drawn).not.toBeNull();
  const text=drawn!.draws.map(op=>op.text).join(' ');
  expect(Array.from(text.matchAll(/invoice item\s+(\d+)\s*\//g),m=>Number(m[1]))).toEqual(Array.from({length:50},(_,i)=>i+1));
  expect(drawn!.draws.every(op=>op.y>=0&&op.y<drawn!.height)).toBe(true);
  await page.emulateMedia({media:'print'});
  const paper=page.locator('.print-only img.thermal-raster-paper');
  await expect(paper).toBeVisible();
  await expect(paper).toHaveAttribute('src',bitmap!);
  expect(await paper.evaluate((img:HTMLImageElement)=>img.naturalHeight)).toBe(drawn!.height);
  expect(await page.locator('.print-only').evaluate(node=>getComputedStyle(node).width)).toMatch(/219/);
  await page.emulateMedia({media:'screen'});
  const me=await page.evaluate(async()=>{const x=await fetch('/api/me').then(r=>r.json());return (await fetch('/api/shops/'+x.shops[0].id+'/receipt-settings')).json();});
  expect(me.defaultPaper).toBe('POS58');
});
