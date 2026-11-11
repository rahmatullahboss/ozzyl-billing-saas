import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile} from 'node:fs/promises';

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

  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'ব্যাকআপ নিন'}).click();
  const saved=await download;
  expect(saved.suggestedFilename()).toMatch(/^ozzyl-guest-invoices-.*\.json$/);

  await page.getByLabel('মুদ্রা').selectOption('JPY');
  await page.getByLabel('একক মূল্য').fill('125');
  await expect(page.locator('.guest-paper-totals .guest-total')).toContainText(/JP¥|￥|¥/);
  await page.getByLabel('ইনভয়েসের ভাষা').selectOption('en');
  await expect(page.getByRole('heading',{name:'Free Invoice Maker'})).toBeVisible();
  expect(financialWrites).toBe(0);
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
