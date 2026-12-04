import {test,expect,type Page} from '@playwright/test';

async function mountDiagnostic(page:Page){
  // Original dev:web API browser route and the isolated Vite-only QA
  // both use the same actual HardwareSelfTest implementation.
  const isolated=test.info().project.name==='hw-chrome';
  await page.goto(isolated?'/browser-tests/hardware-diagnostic-harness.html':'/');
  await page.evaluate(async standalone=>{
    const module=standalone
      ?'/web/__qa__/hardware-self-test-harness.tsx'
      :'/__qa__/hardware-self-test-harness.tsx';
    const {mountHardwareSelfTestQa}=await import(/* @vite-ignore */ module);
    mountHardwareSelfTestQa();
  },isolated);
}

/** No signup, shop session, invoice, payment, stock or server write. */
test('HW05: scanner diagnostic accepts Enter/Tab, >3 scans and consecutive repeats',async({page})=>{
  let mutatingRequests=0;
  await page.route('**/api/**',async route=>{
    if(!['GET','HEAD','OPTIONS'].includes(route.request().method()))mutatingRequests++;
    await route.continue();
  });
  await mountDiagnostic(page);
  const region=page.getByRole('region',{name:'প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা'});
  await expect(region).toBeVisible();
  const input=region.getByLabel('স্ক্যানারের ইনপুট');
  const scan=async(code:string,suffix:'Enter'|'Tab')=>{
    await input.fill(code);
    await input.press(suffix);
  };
  await scan('O12345678','Enter');
  await expect(region).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ১');
  await expect(region).toContainText('পরপর একই কোডের পুনরাবৃত্তি: ০');
  await scan('O12345678','Tab');
  await expect(region).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ২');
  await expect(region).toContainText('পরপর একই কোডের পুনরাবৃত্তি: ১');
  await expect(input).toBeFocused(); // Tab suffix is consumed, no unintended focus change
  await scan('O00000001','Enter');
  await scan('O00000002','Tab');
  await scan('O00000003','Enter');
  await expect(region).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ৫');
  await expect(region).toContainText('পরপর একই কোডের পুনরাবৃত্তি: ১');
  await expect(region).toContainText('সর্বশেষ ইনপুটের দৈর্ঘ্য: ৯ অক্ষর');
  await region.getByRole('button',{name:'পরিষ্কার করুন'}).click();
  await expect(region).toContainText('প্রাপ্ত স্ক্যান (Enter/Tab): ০');
  await expect(region).toContainText('পরপর একই কোডের পুনরাবৃত্তি: ০');
  await expect(input).toHaveValue('');
  expect(mutatingRequests).toBe(0);
});
test('HW06: operator-only checklist and copyable evidence never post or include a barcode',async({page})=>{
  let mutatingRequests=0;
  await page.route('**/api/**',async route=>{
    if(route.request().method()!=='GET')mutatingRequests++;
    await route.fulfill({status:404,json:{message:'No network needed for local hardware check'}});
  });
  await page.setViewportSize({width:390,height:844});
  await mountDiagnostic(page);
  const region=page.getByRole('region',{name:'প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা'});
  const generate=region.getByRole('button',{name:'লোকাল পরীক্ষার সারাংশ তৈরি করুন'});
  const report=region.getByLabel('শুধু ডিভাইসে তৈরি, সম্পাদনাযোগ্য নয় এমন সারাংশ');
  await generate.click();
  await expect(report).toContainText('NOT HARDWARE CERTIFIED');
  await expect(report).toContainText('NOT_ATTEMPTED');
  await expect(report).toContainText('scanner: NOT_CHECKED');
  const input=region.getByLabel('স্ক্যানারের ইনপুট');
  await input.fill('SECRET-PRIVATE-QR-12345');
  await input.press('Enter');
  await expect(report).toHaveCount(0,'A new scan invalidates any earlier report snapshot');
  await region.getByLabel('আসল প্রিন্টারের কাগজের মাপ যাচাই করেছি').check();
  await region.getByLabel('ছাপায় বাংলা অক্ষর ঠিক আছে').check();
  await generate.click();
  const text=await report.inputValue();
  expect(text).toContain('HID input events (does not prove scanner identity): 1');
  expect(text).toContain('paper: OPERATOR_REPORTED_CHECKED');
  expect(text).toContain('bangla: OPERATOR_REPORTED_CHECKED');
  expect(text).toContain('scanner: NOT_CHECKED');
  expect(text).not.toContain('SECRET-PRIVATE-QR-12345');
  expect(text).not.toContain('DEVICE PASSED');
  await region.getByRole('button',{name:'চেকলিস্ট রিসেট'}).click();
  await expect(report).toHaveCount(0);
  await expect(region.getByLabel('আসল প্রিন্টারের কাগজের মাপ যাচাই করেছি')).not.toBeChecked();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(mutatingRequests).toBe(0);
});
test('HW01 sample print is not a financial bill',async({page})=>{
  await mountDiagnostic(page);
  const region=page.getByRole('region',{name:'প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা'});
  const popupPromise=page.waitForEvent('popup');
  await region.getByRole('button',{name:'নমুনা প্রিন্ট উইন্ডো খুলুন'}).click();
  const popup=await popupPromise;
  await expect(popup.locator('main')).toContainText('এটি কোনো আসল বিল নয়');
  await expect(popup.locator('main')).toContainText('কাগজ, কলম, চা');
  expect(await popup.locator('style').textContent()).toContain('size:58mm 150mm');
  await expect(popup.getByRole('button',{name:'এই নমুনা প্রিন্ট করুন'})).toBeVisible();
  await popup.close();
});
