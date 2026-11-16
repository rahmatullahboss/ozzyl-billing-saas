import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
let vite:ViteDevServer,base='';
test.beforeAll(async()=>{
  vite=await createServer({configFile:false,root:process.cwd(),
    server:{host:'127.0.0.1',port:0,strictPort:false}});
  await vite.listen();
  const addr=vite.httpServer?.address() as AddressInfo;
  base='http://127.0.0.1:'+addr.port;
});
test.afterAll(async()=>{await vite?.close();});

test('M2 390px owner draft previews aggregate only and never sends messages',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const external:string[]=[];
  page.on('request',r=>{if(!r.url().startsWith(base))external.push(r.url());});
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html');
  await expect(page.getByRole('heading',{name:'ক্যাম্পেইন ড্রাফট ও প্রিভিউ'})).toBeVisible();
  await expect(page.getByText('Sending OFF', {exact:false})).toBeVisible();
  await page.getByRole('textbox',{name:'শিরোনাম'}).fill('Seasonal Savings');
  await page.getByRole('textbox',{name:'বার্তার খসড়া'}).fill('Limited seasonal savings today in our shop.');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await expect(page.getByText('যাচাইকৃত যোগ্য')).toBeVisible();
  await expect(page.locator('.g11-metrics span').nth(1)).toContainText('0');
  await expect(page.locator('.g11-metrics span').nth(2)).toContainText('2');
  const note=page.getByRole('note');
  await expect(note).toContainText('কোনো মেসেজ পাঠানো হয়নি');
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByText('Test-only product')).toHaveCount(1);
});

test('M3 390px owner saves synthetic draft; list is draft-only and never sends',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const external:string[]=[];
  page.on('request',r=>{if(!r.url().startsWith(base))external.push(r.url());});
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html');
  await page.getByRole('textbox',{name:'শিরোনাম'}).fill('Synthetic Seasonal Offer');
  await page.getByRole('textbox',{name:'বার্তার খসড়া'}).fill('This is a safe synthetic campaign only.');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await page.getByRole('button',{name:'সেভ ড্রাফট (Sending OFF)'}).click();
  await expect(page.getByRole('button',{name:'ড্রাফট সেভ হয়েছে (Sending OFF)'})).toBeDisabled();
  await page.getByRole('button',{name:'সময়সূচি ও কিউ প্রস্তুত (Sending OFF)'}).click();
  await expect(page.getByText('সময়সূচি সংরক্ষিত, Sending OFF',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'সেভ করা ড্রাফট দেখুন'}).click();
  await expect(page.getByText('Synthetic Seasonal Offer',{exact:false})).toBeVisible();
  await expect(page.getByText('DRAFT',{exact:false})).toBeVisible();
  await expect(page.getByRole('note')).toContainText('কোনো মেসেজ পাঠানো হয়নি');
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('M2 320px never exposes customer preview to cashier',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html?role=cashier');
  await expect(page.getByRole('heading',{name:'ক্যাম্পেইন ড্রাফট ও প্রিভিউ'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('M2 no product for new arrival fails closed and can recover with catalog choice',async({page})=>{
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html');
  await page.getByRole('combobox',{name:'অফারের ধরন'}).selectOption('NEW_ARRIVAL');
  await page.getByRole('textbox',{name:'শিরোনাম'}).fill('New Arrival');
  await page.getByRole('textbox',{name:'বার্তার খসড়া'}).fill('New test-only product available now.');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('combobox',{name:/পণ্য ও ছবি/}).selectOption('00000000-0000-4000-8000-000000000002');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await expect(page.getByText('যাচাইকৃত যোগ্য')).toBeVisible();
});

test('M2 changing draft before preview response invalidates stale aggregate',async({page})=>{
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html');
  const title=page.getByRole('textbox',{name:'শিরোনাম'});
  await title.fill('Stale Preview Test');
  await page.getByRole('textbox',{name:'বার্তার খসড়া'}).fill('This message exists for synthetic QA only.');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await title.fill('Edited Preview Test');
  await page.waitForTimeout(350);
  await expect(page.getByText('যাচাইকৃত যোগ্য')).toHaveCount(0);
});

test('M5 owner mobile report distinguishes UNKNOWN and cancel retains in-flight',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const external:string[]=[];
  page.on('request',r=>{if(!r.url().startsWith(base))external.push(r.url());});
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html?mode=report');
  await page.getByRole('textbox',{name:'শিরোনাম'}).fill('Safe M5 Campaign');
  await page.getByRole('textbox',{name:'বার্তার খসড়া'}).fill('Synthetic campaign report with ambiguous outcomes only.');
  await page.getByRole('button',{name:'নিরাপদ অডিয়েন্স প্রিভিউ'}).click();
  await page.getByRole('button',{name:'সেভ ড্রাফট (Sending OFF)'}).click();
  await page.getByRole('button',{name:'সময়সূচি ও কিউ প্রস্তুত (Sending OFF)'}).click();
  await page.getByRole('button',{name:'সেভ করা ড্রাফট দেখুন'}).click();
  await page.getByRole('button',{name:'ডেলিভারি রিপোর্ট'}).click();
  await expect(page.getByText('Unknown outcome')).toContainText('1');
  await expect(page.getByText('প্রকৃত provider খরচ যাচাই হয়নি')).toBeVisible();
  await page.getByRole('button',{name:'ক্যাম্পেইন বাতিল'}).click();
  await expect(page.getByText('চলমান provider request ফেরানো যায় না।',{exact:false})).toBeVisible();
  await expect(page.getByText('CANCELLED',{exact:false})).toBeVisible();
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('M2 English UI keeps send OFF; small screen has no overflow',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await page.goto(base+'/browser-tests/g11-campaign-draft-harness.html');
  await page.evaluate(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
  await page.reload();
  await expect(page.getByRole('heading',{name:'Campaign draft & preview'})).toBeVisible();
  await expect(page.getByText('Sending OFF',{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
