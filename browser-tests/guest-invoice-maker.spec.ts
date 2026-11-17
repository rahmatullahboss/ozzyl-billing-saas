import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {newGuestInvoice} from '../shared/guest-invoice-contract.js';

test('free guest invoice uses local drafts and PDF print without POS writes',async({page})=>{
  let financialWrites=0;
  page.on('request',request=>{
    if(/\/api\/shops\/[^/]+\/(?:bills|stock|payments)/.test(request.url())&&
       request.method()!=='GET')financialWrites++;
  });
  await page.addInitScript(()=>{
    (window as Window & {__ozzylGuestPrinted?:number}).__ozzylGuestPrinted=0;
    window.print=()=>{
      const state=window as Window & {__ozzylGuestPrinted?:number};
      state.__ozzylGuestPrinted=(state.__ozzylGuestPrinted??0)+1;
    };
  });
  await page.goto('/invoice-maker');
  await expect(page.getByRole('heading',{name:'ফ্রি ইনভয়েস জেনারেটর'})).toBeVisible();
  await expect(page.locator('.auth-page')).toHaveCount(0);
  await page.getByLabel('ব্যবসার নাম').fill('Test Guest Store');
  await page.getByLabel('গ্রাহকের নাম').fill('QA Buyer');
  await page.getByLabel('বিবরণ').fill('Design Service');
  await page.getByLabel('একক মূল্য').fill('125.50');
  await page.getByLabel('পরিমাণ').fill('2');
  await expect(page.locator('.guest-paper')).toContainText('Test Guest Store');
  await expect(page.locator('.guest-paper')).toContainText('QA Buyer');
  await expect(page.locator('.guest-paper-totals .guest-total')).toContainText('২৫১');
  const pdf=await page.pdf({format:'A4',printBackground:true});
  expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
  expect(pdf.byteLength).toBeGreaterThan(10000);
  expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  await page.getByRole('button',{name:'প্রিন্ট / PDF সেভ'}).click();
  await expect.poll(async()=>page.evaluate(()=>(window as Window & {__ozzylGuestPrinted?:number}).__ozzylGuestPrinted)).toBe(1);

  // Debounced IndexedDB auto-save must survive a page/Capacitor WebView relaunch.
  await expect(page.locator('.guest-history-item')).toHaveCount(1);
  await page.reload();
  await expect(page.getByLabel('ব্যবসার নাম')).toHaveValue('Test Guest Store');
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('QA Buyer');
  await expect(page.getByLabel('একক মূল্য')).toHaveValue('125.50');

  // Local drafts must keep working while the loaded app has no network.
  // The website is not claiming offline first-load/POS posting support.
  await page.context().setOffline(true);
  await page.getByLabel('গ্রাহকের নাম').fill('QA Buyer Offline');
  await expect(page.locator('.guest-history-item')).toContainText('QA Buyer Offline');
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('QA Buyer Offline');

  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'ব্যাকআপ নিন'}).click();
  const saved=await download;
  expect(saved.suggestedFilename()).toMatch(/^ozzyl-guest-invoices-.*\.json$/);

  await page.getByLabel('মুদ্রা').selectOption('JPY');
  await page.getByLabel('একক মূল্য').fill('125');
  await expect(page.locator('.guest-paper-totals .guest-total')).toContainText(/JP¥|￥|¥/);
  // PDF language is independent of the shared application chrome language.
  await page.getByLabel('ইনভয়েসের ভাষা').selectOption('en');
  await expect(page.getByRole('heading',{name:'ফ্রি ইনভয়েস জেনারেটর'})).toBeVisible();
  await expect(page.locator('.guest-paper-title h2')).toContainText('INVOICE');
  await page.getByRole('combobox',{name:'ভাষা',exact:true}).selectOption('en');
  await expect(page.getByRole('heading',{name:'Free Invoice Maker'})).toBeVisible();
  await expect(page.getByLabel('Invoice Language')).toHaveValue('en');
  expect(financialWrites).toBe(0);
});


test('immediate local backup and New Invoice preserve the latest unsaved edits',async({page})=>{
  await page.goto('/invoice-maker');
  await page.getByLabel('ব্যবসার নাম').fill('Immediate Backup Business');
  await page.getByLabel('গ্রাহকের নাম').fill('Buyer Before Backup');
  await page.getByLabel('বিবরণ').fill('Fast Invoice Item');
  // Do NOT wait for the 800ms auto-save; manual export must include live editor.
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'ব্যাকআপ নিন'}).click();
  const download=await downloadPromise;
  const backup=JSON.parse(await readFile((await download.path())!)) as {
    drafts:Array<{customerName:string;businessName:string;lines:Array<{description:string}>}>;
  };
  expect(backup.drafts).toHaveLength(1);
  expect(backup.drafts[0]).toMatchObject({
    businessName:'Immediate Backup Business',customerName:'Buyer Before Backup'
  });
  expect(backup.drafts[0].lines[0].description).toBe('Fast Invoice Item');
  // Switching to a new document immediately after typing must flush old edits.
  await page.getByLabel('গ্রাহকের নাম').fill('Buyer Before New');
  await page.getByRole('button',{name:'নতুন ইনভয়েস'}).click();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('');
  await expect(page.locator('.guest-history-item')).toContainText('Buyer Before New');
  await page.locator('.guest-history-item button').first().click();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('Buyer Before New');
  await expect(page.locator('.guest-paper-legal')).toContainText('POS');
  await expect(page.locator('.guest-paper-legal')).not.toContainText('IndexedDB');
  await expect(page.locator('.guest-privacy')).toContainText('এনক্রিপ্টেড নয়');
  // A history selection must also flush the current draft before replacing it.
  await page.getByRole('button',{name:'নতুন ইনভয়েস'}).click();
  await page.getByLabel('ব্যবসার নাম').fill('Secondary Draft');
  await page.getByLabel('গ্রাহকের নাম').fill('Buyer Before History');
  await page.locator('.guest-history-item').filter({hasText:'Immediate Backup Business'}).getByRole('button').first().click();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('Buyer Before New');
  await expect(page.locator('.guest-history-item').filter({hasText:'Secondary Draft'})).toHaveCount(1);
  await page.locator('.guest-history-item').filter({hasText:'Secondary Draft'}).getByRole('button').first().click();
  await expect(page.getByLabel('গ্রাহকের নাম')).toHaveValue('Buyer Before History');
});

test('paid and due preview works for BDT USD EUR GBP and prevents overpaid PDF',async({page})=>{
  await page.goto('/invoice-maker');
  await page.getByLabel('ব্যবসার নাম').fill('Local Service');
  await page.getByLabel('গ্রাহকের নাম').fill('Private Customer');
  await page.getByLabel('বিবরণ').fill('Consulting');
  await page.getByLabel('একক মূল্য').fill('251');
  await page.getByLabel('পরিমাণ').fill('1');
  await page.getByLabel('পরিশোধিত').fill('100.25');
  for(const code of ['BDT','USD','EUR','GBP']){
    await page.getByLabel('মুদ্রা').selectOption(code);
    await expect(page.locator('.guest-paper-totals')).toContainText('১৫০');
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  }
  await page.getByLabel('পরিশোধিত').fill('251.01');
  await page.getByRole('button',{name:'প্রিন্ট / PDF সেভ'}).click();
  await expect(page.getByRole('alert')).toContainText('পরিশোধিত');
});

test('shared English UI translates validation and backup errors while PDF remains Bangla',async({page})=>{
  await page.goto('/invoice-maker');
  await page.getByRole('combobox',{name:'ভাষা',exact:true}).selectOption('en');
  await expect(page.getByRole('heading',{name:'Free Invoice Maker'})).toBeVisible();
  await expect(page.getByLabel('Invoice Language')).toHaveValue('bn');
  await page.getByRole('button',{name:'Print / Save as PDF'}).click();
  await expect(page.getByRole('alert')).toContainText('Business and customer names are required.');
  await expect(page.locator('.guest-paper-title h2')).toContainText('ইনভয়েস');
  await page.locator('input[type=file]').setInputFiles({
    name:'invalid-backup.json',mimeType:'application/json',buffer:Buffer.from('not-json')
  });
  await expect(page.getByRole('alert')).toContainText('Invalid backup JSON.');
});

test('phone-only incomplete guest draft is saved before switching documents',async({page})=>{
  await page.goto('/invoice-maker');
  await page.getByLabel('ফোন / ইমেইল').first().fill('test-business@example.invalid');
  await page.getByRole('button',{name:'নতুন ইনভয়েস'}).click();
  await expect(page.getByLabel('ফোন / ইমেইল').first()).toHaveValue('');
  await expect(page.locator('.guest-history-item')).toHaveCount(1);
  await page.locator('.guest-history-item button').first().click();
  await expect(page.getByLabel('ফোন / ইমেইল').first()).toHaveValue('test-business@example.invalid');
  await expect(page.getByRole('button',{name:'প্রিন্ট / PDF সেভ'})).toBeVisible();
});

test('50 Bengali invoice lines paginate correctly across A4, A5 and Letter',async({page})=>{
  test.setTimeout(120000);
  await page.goto('/invoice-maker');
  const draft={
    ...newGuestInvoice(),businessName:'বরগুনা ডিজিটাল সার্ভিসেস',
    customerName:'আব্দুর রহমান ও সহযোগী প্রতিষ্ঠান',
    issueDate:'2026-11-11',dueDate:'2026-11-12',
    notes:'এই বিলের সব পণ্যের নাম ও মূল্য যাচাই করুন। '.repeat(20),
    lines:Array.from({length:50},(_,i)=>({
      id:'line-'+(i+1),description:'পণ্য এবং সেবা — ক্রমিক '+String(i+1).padStart(2,'0')+
        ' · বাংলা ইউনিকোড বিবরণসহ একটি দীর্ঘ সার্ভিস লাইন',
      unit:'pcs',quantity:'1',unitPrice:'120.50'
    }))
  };
  // Use the real SHA-256-verified backup importer to seed a large invoice in
  // one bounded action instead of 150 slow UI keystroke/form operations.
  const data={version:1,kind:'ozzyl-guest-invoice-backup',
    exportedAt:'2026-11-11T10:00:00.000Z',drafts:[draft]};
  const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  await page.locator('input[type=file]').setInputFiles({
    name:'guest-50-lines.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...data,sha256}))
  });
  await expect(page.locator('.guest-history-item')).toContainText('বরগুনা');
  await page.locator('.guest-history-item button').first().click();
  await expect(page.locator('.guest-line')).toHaveCount(50);
  await expect(page.locator('.guest-paper-table tbody tr')).toHaveCount(50);
  await expect(page.locator('.guest-paper')).toContainText('ক্রমিক 50');
  const sizes=[
    {paper:'A4',w:595,h:842,min:2,max:10},
    {paper:'A5',w:420,h:595,min:3,max:15},
    {paper:'LETTER',w:612,h:792,min:2,max:10}
  ];
  for(const size of sizes){
    await page.getByLabel('কাগজের মাপ').selectOption(size.paper);
    await page.emulateMedia({media:'print'});
    await expect.poll(async()=>page.locator('.guest-paper').evaluate(
      el=>getComputedStyle(el).position)).toBe('static');
    await expect.poll(async()=>page.locator('.guest-paper-table thead').evaluate(
      el=>getComputedStyle(el).display)).toBe('table-header-group');
    // Synthetic visual evidence for manual Bengali glyph/line-wrap review.
    if(size.paper==='A4')await page.locator('.guest-paper').screenshot({
      path:'test-results/guest-50-bengali-print-preview-a4.png',animations:'disabled'
    });
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    await page.emulateMedia({media:'screen'});
    const document=await PDFDocument.load(pdf);
    const pages=document.getPages();
    expect(pages.length,size.paper+' multi-page layout').toBeGreaterThanOrEqual(size.min);
    expect(pages.length,size.paper+' must not create runaway blank pages').toBeLessThanOrEqual(size.max);
    for(const [n,p] of pages.entries()){
      expect(Math.round(p.getWidth()),size.paper+' width on page '+(n+1)).toBe(size.w);
      expect(Math.round(p.getHeight()),size.paper+' height on page '+(n+1)).toBe(size.h);
    }
    expect(pdf.byteLength,size.paper+' PDF data').toBeGreaterThan(25000);
  }
});



test('public landing and signed-out login expose a language-aware guest invoice entry',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('link',{name:'লগইন ছাড়া ইনভয়েস বানান'})).toHaveAttribute('href','/invoice-maker');
  await page.goto('/login');
  await expect(page.getByRole('link',{name:'লগইন ছাড়া ফ্রি Invoice Maker'})).toHaveAttribute('href','/invoice-maker');
  await page.getByRole('combobox',{name:'ভাষা',exact:true}).selectOption('en');
  await expect(page.getByRole('link',{name:'Free Invoice Maker without login'})).toHaveAttribute('href','/invoice-maker');
  await page.getByRole('link',{name:'Free Invoice Maker without login'}).click();
  await expect(page.locator('.guest-invoice')).toBeVisible();
  await expect(page.locator('.auth-page')).toHaveCount(0);
});

test('free guest invoice works across 320/390/1024/1366px BN/EN viewports',async({page})=>{
  for(const width of [320,390,1024,1366]){
    await page.setViewportSize({width,height:740});
    await page.goto('/invoice-maker');
    // Reuse one browser context without leaking the previous viewport's UI locale.
    await page.getByRole('combobox',{name:/^(ভাষা|Language)$/}).selectOption('bn');
    await expect(page.getByRole('heading',{name:'ফ্রি ইনভয়েস জেনারেটর'})).toBeVisible();
    await page.getByLabel('ইনভয়েসের ভাষা').selectOption('bn');
    await expect(page.getByLabel('ব্যবসার নাম')).toBeVisible();
    await expect(page.getByLabel('গ্রাহকের নাম')).toBeVisible();
    await expect(page.locator('.guest-paper')).toBeVisible();
    const dimensions=await page.evaluate(()=>({
      clientWidth:document.documentElement.clientWidth,
      scrollWidth:document.documentElement.scrollWidth
    }));
    expect(dimensions.scrollWidth, 'viewport '+width+'px should not scroll sideways')
      .toBeLessThanOrEqual(dimensions.clientWidth+1);
    await page.getByRole('combobox',{name:'ভাষা',exact:true}).selectOption('en');
    await expect(page.getByRole('heading',{name:'Free Invoice Maker'})).toBeVisible();
    // The stored invoice locale is independent of the UI language selector.
    await expect(page.getByLabel('Invoice Language')).toHaveValue('bn');
    await page.getByLabel('Invoice Language').selectOption('en');
    await expect(page.locator('.guest-paper-title h2')).toContainText('INVOICE');
    await expect(page.getByRole('link',{name:'Sign in'})).toHaveAttribute('href','/login');
  }
});

test('guest invoice draft in a new browser context has no access to the previous guest draft',async({browser})=>{
  const first=await browser.newContext();
  const second=await browser.newContext();
  try{
    const one=await first.newPage();
    await one.goto('/invoice-maker');
    await one.getByLabel('ব্যবসার নাম').fill('Private Guest A');
    await one.getByRole('button',{name:'ড্রাফট সেভ'}).first().click();
    const two=await second.newPage();
    await two.goto('/invoice-maker');
    await expect(two.getByLabel('ব্যবসার নাম')).toHaveValue('');
    await expect(two.locator('.guest-invoice')).not.toContainText('Private Guest A');
    // A deliberate local backup/import is the ONLY guest transfer between devices.
    const saved=one.waitForEvent('download');
    await one.getByRole('button',{name:'ব্যাকআপ নিন'}).click();
    const backup=await saved;
    const file=await backup.path();
    expect(file).toBeTruthy();
    const contents=await readFile(file!);
    await two.locator('input[type=file]').setInputFiles({
      name:'guest-backup.json',mimeType:'application/json',
      buffer:Buffer.from(contents.toString('utf8').replace('Private Guest A','Tampered Guest'))
    });
    await expect(two.getByRole('alert')).toContainText('SHA-256');
    await expect(two.locator('.guest-history-item')).toHaveCount(0);
    await two.locator('input[type=file]').setInputFiles({
      name:'guest-backup.json',mimeType:'application/json',buffer:contents
    });
    await expect(two.locator('.guest-history-item')).toContainText('Private Guest A');
    await two.locator('.guest-history-item').getByRole('button').first().click();
    await expect(two.getByLabel('ব্যবসার নাম')).toHaveValue('Private Guest A');
    // Reimport must not silently overwrite the existing local customer/issuer snapshot.
    await two.locator('input[type=file]').setInputFiles({
      name:'guest-backup.json',mimeType:'application/json',buffer:contents
    });
    await expect(two.getByRole('alert')).toContainText('আগে থেকে ড্রাফট');
  }finally{await first.close();await second.close();}
});
