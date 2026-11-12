import {test,expect} from '@playwright/test';

/** No signup, shop session, invoice, payment, stock or server write. */
test('HW05: scanner diagnostic accepts Enter/Tab, >3 scans and consecutive repeats',async({page})=>{
  let mutatingRequests=0;
  await page.route('**/api/**',async route=>{
    if(!['GET','HEAD','OPTIONS'].includes(route.request().method()))mutatingRequests++;
    await route.continue();
  });
  await page.goto('/');
  await page.evaluate(async()=>{
    const {mountHardwareSelfTestQa}=await import(
      /* @vite-ignore */ '/__qa__/hardware-self-test-harness.tsx'
    );
    mountHardwareSelfTestQa();
  });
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
test('HW01 sample print is not a financial bill',async({page})=>{
  await page.goto('/');
  await page.evaluate(async()=>{
    const {mountHardwareSelfTestQa}=await import(
      /* @vite-ignore */ '/__qa__/hardware-self-test-harness.tsx'
    );
    mountHardwareSelfTestQa();
  });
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
