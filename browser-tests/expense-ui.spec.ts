import {test,expect,type Page} from '@playwright/test';
import {categories,expense,detail,list,report} from './fixtures/expense-responses.js';

async function mockExpenseApi(page:Page){
  await page.route('**/api/shops/fixture-shop/**',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    const path=url.pathname.replace('/api/shops/fixture-shop','');
    const method=request.method();
    if(path==='/expense-categories'&&method==='GET')return route.fulfill({json:{categories}});
    if(path==='/expenses'&&method==='GET')return route.fulfill({json:list});
    if(path==='/expense-reports'&&method==='GET')return route.fulfill({json:report});
    if(path==='/expense-reports/export.csv')return route.fulfill({body:'title,amount\nRent,1000\n',contentType:'text/csv'});
    if(path==='/expenses/'+expense.id&&method==='GET')return route.fulfill({json:detail});
    if(path==='/expenses'&&method==='POST')return route.fulfill({status:201,json:{...detail,replayed:false}});
    if(path==='/expenses/'+expense.id+'/payments'&&method==='POST'){
      const payment=request.postDataJSON() as {amountMinor:number;method:'CASH';paidOn:string};
      const nextPaid=expense.paidMinor+payment.amountMinor;
      return route.fulfill({status:201,json:{...detail,expense:{
        ...expense,paidMinor:nextPaid,dueMinor:expense.amountMinor-nextPaid,
        paymentStatus:nextPaid===expense.amountMinor?'PAID':'PARTIAL'
      },payments:[...detail.payments,{...detail.payments[0],id:'payment-qa-2',amountMinor:payment.amountMinor}]}});
    }
    if(path==='/expense-categories/initialize')return route.fulfill({json:{categories}});
    if(path==='/expense-categories'&&method==='POST')return route.fulfill({status:201,json:{...categories[0],name:request.postDataJSON().name}});
    if(path.startsWith('/expense-categories/')&&method==='PATCH')return route.fulfill({json:{...categories[0],...request.postDataJSON()}});
    if(path==='/expenses/'+expense.id&&method==='PATCH')return route.fulfill({json:detail});
    if(path==='/expenses/'+expense.id+'/void')return route.fulfill({json:detail});
    return route.fulfill({status:404,json:{message:'Unknown synthetic API route'}});
  });
}
async function gotoExpense(page:Page,active=true){
  await mockExpenseApi(page);
  await page.goto('/expense-ui-fixture.html'+(active?'':'?active=0'));
  await expect(page.getByRole('heading',{name:'খরচ ব্যবস্থাপনা'})).toBeVisible();
  await expect(page.getByText('৳1,000.00').first()).toBeVisible();
}
test('desktop and both mobile widths: no horizontal overflow; capture real Chrome screenshots',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await gotoExpense(page);
  await expect(page.getByText('৳300.00').first()).toBeVisible();
  await expect(page.getByText('৳700.00').first()).toBeVisible();
  await page.screenshot({path:'test-results/expense-overview-desktop-1440.png',fullPage:true});
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    await expect(page.locator('.expense-metric-grid .expense-metric')).toHaveCount(3);
    const sizes=await page.evaluate(()=>({content:document.documentElement.scrollWidth,screen:document.documentElement.clientWidth}));
    expect(sizes.content,'document has horizontal overflow at '+width).toBeLessThanOrEqual(sizes.screen+1);
    await page.screenshot({path:'test-results/expense-overview-mobile-'+width+'.png',fullPage:true});
    await page.getByRole('button',{name:'খরচের ইতিহাস'}).click();
    const history=await page.evaluate(()=>({content:document.documentElement.scrollWidth,screen:document.documentElement.clientWidth}));
    expect(history.content,'history horizontal overflow at '+width).toBeLessThanOrEqual(history.screen+1);
    const row=await page.locator('.expense-table tbody tr').first().boundingBox();
    const arrow=await page.getByRole('button',{name:'নভেম্বরের দোকান ভাড়া বিস্তারিত দেখুন'}).boundingBox();
    expect(row).not.toBeNull();expect(arrow).not.toBeNull();
    expect(arrow!.x).toBeGreaterThan(row!.x+row!.width/2);
    await page.screenshot({path:'test-results/expense-history-mobile-'+width+'.png',fullPage:true});
    await page.getByRole('button',{name:'ওভারভিউ'}).click();
  }
});
test('create expense: only integer poisha and retry reuses same idempotency key',async({page})=>{
  await gotoExpense(page);
  const keys:string[]=[];const bodies:any[]=[];
  await page.route('**/api/shops/fixture-shop/expenses',async route=>{
    if(route.request().method()!=='POST')return route.fallback();
    keys.push(route.request().headers()['idempotency-key']);
    bodies.push(route.request().postDataJSON());
    if(keys.length===1)return route.abort('failed');
    return route.fulfill({status:201,json:detail});
  });
  await page.getByRole('button',{name:'নতুন খরচ'}).click();
  const dialog=page.getByRole('dialog',{name:'নতুন খরচ যোগ করুন'});
  await dialog.getByLabel('খরচের ক্যাটাগরি').selectOption('cat-rent');
  await dialog.getByLabel('খরচের নাম').fill('দোকানের ভাড়া');
  await dialog.getByLabel('মোট খরচ').fill('1000');
  await dialog.locator('input[name="expense-payment-choice"][value="partial"]').check();
  await dialog.getByLabel('এখন কত টাকা দেওয়া হলো').fill('300');
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    const dimensions=await page.evaluate(()=>({
      content:document.documentElement.scrollWidth,screen:document.documentElement.clientWidth
    }));
    expect(dimensions.content,'add form overflow at '+width).toBeLessThanOrEqual(dimensions.screen+1);
    await dialog.evaluate(node=>{node.scrollTop=0;});
    await expect.poll(()=>page.evaluate(()=>document.body.style.overflow)).toBe('hidden');
    await page.screenshot({path:'test-results/expense-add-mobile-'+width+'.png',fullPage:false});
  }
  await page.setViewportSize({width:1280,height:800});
  await dialog.getByRole('button',{name:'খরচ সেভ করুন'}).click();
  await expect(dialog.getByRole('button',{name:'একই অনুরোধ আবার পাঠান'})).toBeVisible();
  await dialog.getByRole('button',{name:'একই অনুরোধ আবার পাঠান'}).click();
  await expect(page.getByRole('dialog',{name:'নভেম্বরের দোকান ভাড়া'})).toBeVisible();
  expect(bodies[0].amountMinor).toBe(100000);
  expect(bodies[0].initialPayment.amountMinor).toBe(30000);
  expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{16,100}$/);
});
test('detail: pay due, voucher A4/A5 print and category management',async({page})=>{
  await gotoExpense(page);
  await page.getByRole('button',{name:'নভেম্বরের দোকান ভাড়া বিস্তারিত দেখুন'}).click();
  const drawer=page.getByRole('dialog',{name:'নভেম্বরের দোকান ভাড়া'});
  await expect(drawer.getByText('৳700.00').first()).toBeVisible();
  await drawer.getByRole('button',{name:'বকেয়া পরিশোধ'}).click();
  await drawer.getByLabel('পরিশোধের পরিমাণ').fill('200');
  const [post]=await Promise.all([
    page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/payments')),
    drawer.getByRole('button',{name:'পেমেন্ট সেভ করুন'}).click()
  ]);
  expect(post.postDataJSON().amountMinor).toBe(20000);
  expect(post.headers()['idempotency-key']).toMatch(/^[A-Za-z0-9_-]{16,100}$/);
  await expect(drawer.getByText('৳500.00').first()).toBeVisible();
  await drawer.getByRole('button',{name:'ভাউচার'}).click();
  const voucher=page.getByRole('dialog',{name:'খরচের ভাউচার'});
  await expect(voucher).toBeVisible();
  await voucher.getByLabel('কাগজের মাপ',{exact:true}).selectOption('A5');
  await page.emulateMedia({media:'print'});
  const print=page.locator('#expense-voucher-print');
  await expect(print).toBeVisible();
  await expect(print).toHaveClass(/expense-paper-a5/);
  const printPage=await print.evaluate(el=>getComputedStyle(el).page);
  expect(printPage).toBe('expense-a5');
  await page.emulateMedia({media:'screen'});
  await page.screenshot({path:'test-results/expense-voucher-desktop.png',fullPage:true});
  await voucher.getByRole('button',{name:'ভাউচার বন্ধ করুন'}).click();
  await drawer.getByRole('button',{name:'বিস্তারিত বন্ধ করুন'}).click();
  await page.getByRole('button',{name:'ক্যাটাগরি'}).click();
  await expect(page.getByText('ইউটিলিটি বিল')).toBeVisible();
  await page.screenshot({path:'test-results/expense-categories-desktop.png',fullPage:true});
});
test('expired subscription keeps reads and disables financial writes',async({page})=>{
  await gotoExpense(page,false);
  await expect(page.getByRole('button',{name:'নতুন খরচ'})).toBeDisabled();
  await page.getByRole('button',{name:'খরচের ইতিহাস'}).click();
  await expect(page.getByText('নভেম্বরের দোকান ভাড়া')).toBeVisible();
});

test('metadata correction never changes amounts or spent date; paid expense cannot be voided',async({page})=>{
  await gotoExpense(page);
  await page.getByRole('button',{name:'নভেম্বরের দোকান ভাড়া বিস্তারিত দেখুন'}).click();
  const drawer=page.getByRole('dialog',{name:'নভেম্বরের দোকান ভাড়া'});
  await expect(drawer.getByRole('button',{name:'এই অপরিশোধিত খরচ বাতিল করুন'})).toHaveCount(0);
  await drawer.getByRole('button',{name:'সংশোধন'}).click();
  await drawer.getByLabel('সংশোধিত খরচের নাম').fill('দোকানের ভাড়া (সংশোধিত)');
  await drawer.getByLabel('সংশোধনের কারণ').fill('ভাউচার অনুযায়ী সঠিক নাম');
  const [request]=await Promise.all([
    page.waitForRequest(r=>r.method()==='PATCH'&&r.url().endsWith('/expenses/'+expense.id)),
    drawer.getByRole('button',{name:'সংশোধন সেভ'}).click()
  ]);
  const payload=request.postDataJSON();
  expect(payload.title).toBe('দোকানের ভাড়া (সংশোধিত)');
  expect(payload.amountMinor).toBeUndefined();
  expect(payload.spentOn).toBeUndefined();
  expect(payload.payments).toBeUndefined();
});

test('unpaid void requires a reason and records audit-safe mutation',async({page})=>{
  await gotoExpense(page);
  const unpaid={...expense,paidMinor:0,dueMinor:100000,paymentStatus:'UNPAID' as const};
  await page.route('**/api/shops/fixture-shop/expenses/'+expense.id,route=>
    route.fulfill({json:{...detail,expense:unpaid,payments:[]}})
  );
  let body:{reason:string}|null=null;
  await page.route('**/api/shops/fixture-shop/expenses/'+expense.id+'/void',async route=>{
    body=route.request().postDataJSON();
    await route.fulfill({json:{...detail,expense:{...unpaid,status:'VOIDED',voidReason:body?.reason||null}}});
  });
  await page.getByRole('button',{name:'নভেম্বরের দোকান ভাড়া বিস্তারিত দেখুন'}).click();
  const drawer=page.getByRole('dialog',{name:'নভেম্বরের দোকান ভাড়া'});
  await drawer.getByRole('button',{name:'এই অপরিশোধিত খরচ বাতিল করুন'}).click();
  await drawer.getByLabel('বাতিলের কারণ').fill('ভুল এন্ট্রি সংশোধন');
  await drawer.getByRole('button',{name:'খরচ বাতিল নিশ্চিত করুন'}).click();
  await expect(drawer.getByText('বাতিল',{exact:true}).first()).toBeVisible();
  expect(body?.reason).toBe('ভুল এন্ট্রি সংশোধন');
});

test('Dhaka today/week/month/year presets update real expense filters without changing money or breaking mobile layout',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-11-23T01:00:00.000Z'));
  await gotoExpense(page);
  const group=page.getByRole('group',{name:'খরচের রিপোর্টের সময়কাল'});
  const dates=page.locator('.expense-dates input[type="date"]');
  for(const [label,from,to] of [
    ['আজ','2026-11-23','2026-11-23'],
    ['এই সপ্তাহ','2026-11-23','2026-11-23'],
    ['এই মাস','2026-11-01','2026-11-23'],
    ['এই বছর','2026-01-01','2026-11-23']
  ] as const){
    const button=group.getByRole('button',{name:label});
    if(label==='এই মাস'||label==='এই বছর'){
      const requested=page.waitForRequest(request=>{
        const url=new URL(request.url());
        return url.pathname==='/api/shops/fixture-shop/expense-reports'&&
          url.searchParams.get('from')===from&&url.searchParams.get('to')===to;
      });
      await button.click();await requested;
    }else await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(dates.nth(0)).toHaveValue(from);
    await expect(dates.nth(1)).toHaveValue(to);
  }
  await dates.nth(0).fill('2026-05-12');
  await expect(group.getByRole('button',{name:'এই বছর'})).toHaveAttribute('aria-pressed','false');
  await page.setViewportSize({width:320,height:844});
  const measured=await page.evaluate(()=>({content:document.documentElement.scrollWidth,screen:document.documentElement.clientWidth}));
  expect(measured.content).toBeLessThanOrEqual(measured.screen+1);
  await expect(group.getByRole('button',{name:'এই সপ্তাহ'})).toBeVisible();
});
