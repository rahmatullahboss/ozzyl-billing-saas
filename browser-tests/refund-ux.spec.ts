import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {refundDetail,trackedReturnRecord} from './fixtures/refund-responses.js';

async function fixture(page:Page,query=''){
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  const staticMode=process.env.A02_STATIC_FIXTURE==='1';
  const script=staticMode?`<script>${(await readFile('test-results/a02-refund-fixture.js','utf8')).replaceAll('</script','<\\/script')}</script>`:
    `<script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script><script type="module" src="/@fs/${process.cwd()}/browser-tests/fixtures/refund-ui.tsx"></script>`;
  const css=staticMode?`<style>${await readFile('test-results/a02-refund-fixture.css','utf8')}</style>`:'';
  await page.route('**/__a02_refund_fixture*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="bn"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:Arial,sans-serif}*{box-sizing:border-box}</style>${css}</head><body><div id="root"></div>${script}</body></html>`}));
  await page.goto('/__a02_refund_fixture'+query);
}
async function ordinary(page:Page){
  await fixture(page,'?ordinary');
  await page.getByRole('button',{name:'পূর্ণ রিফান্ড খুলুন'}).click();
  const dialog=page.getByRole('dialog',{name:'পূর্ণ বিক্রির রিফান্ড রেকর্ড'});
  await dialog.getByLabel(/রিফান্ডের কারণ/).fill('Synthetic confirmed customer return');
  await dialog.getByRole('checkbox').check();
  return dialog;
}
const recorded={id:'refund-fixture',invoiceId:'ordinary-invoice',status:'REFUNDED',amountMinor:10000,
  method:'CASH',reason:'Synthetic confirmed customer return',reference:null,recordedAt:'2026-11-07T01:00:00Z',
  recordedOnly:true,externalReversalExecuted:false};
test('ordinary full refund: unknown commit freezes payload/key; replay, double-click and focus',async({page})=>{
  const calls:Array<{key:string;body:unknown}>=[];
  await page.route('**/api/shops/fixture-shop/bills/ordinary-invoice/refund',async route=>{
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    if(calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic unknown commit'}});
    await new Promise(resolve=>setTimeout(resolve,150));
    return route.fulfill({json:{...recorded,replayed:true}});
  });
  const dialog=await ordinary(page);
  await dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('ফল অনিশ্চিত');
  await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeDisabled();
  await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  const retry=dialog.getByRole('button',{name:'একই রিফান্ড রিট্রাই করুন'});
  await retry.focus();await page.keyboard.press('Tab');await expect(retry).toBeFocused();
  await retry.dblclick();
  await expect(dialog).toHaveCount(0);
  expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
  expect(calls[0].body).toEqual({confirmed:true,reason:recorded.reason,method:'CASH',expectedAmountMinor:10000});
  await expect(page.getByRole('status')).toContainText('পুনরাবৃত্ত অনুরোধ');
  await expect(page.getByRole('button',{name:'পূর্ণ রিফান্ড খুলুন'})).toBeFocused();
});
test('ordinary inconsistent 2xx never claims financial success and replays the same request',async({page})=>{
  for(const mismatch of [{invoiceId:'other-invoice'},{amountMinor:9999},{externalReversalExecuted:true},{recordedAt:'invalid'}]){
    const calls:Array<{key:string;body:unknown}>=[];
    await page.route('**/api/shops/fixture-shop/bills/ordinary-invoice/refund',route=>{
      calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
      return route.fulfill({json:calls.length===1?{...recorded,...mismatch}:{...recorded,replayed:true}});
    });
    const dialog=await ordinary(page);
    await dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true}).click();
    await expect(dialog.getByRole('alert')).toContainText('ফল অনিশ্চিত');
    await expect(dialog.getByRole('alert')).toContainText('নিশ্চিত ফল পাওয়া যায়নি');
    await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'বন্ধ করুন'})).toBeDisabled();
    await expect(page.getByRole('status')).not.toContainText('refund-fixture');
    await dialog.getByRole('button',{name:'একই রিফান্ড রিট্রাই করুন'}).dblclick();
    await expect(dialog).toHaveCount(0);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    await page.unroute('**/api/shops/fixture-shop/bills/ordinary-invoice/refund');
  }
});
test('ordinary validation rejection permits correction with a new key; money and method remain full-only',async({page})=>{
  const keys:string[]=[];
  await page.route('**/api/shops/fixture-shop/bills/ordinary-invoice/refund',route=>{
    keys.push(route.request().headers()['idempotency-key']);
    return route.fulfill(keys.length===1?{status:409,json:{message:'Synthetic stale state; refresh invoice'}}:{json:{...recorded,reason:'Corrected synthetic return reason'}});
  });
  const dialog=await ordinary(page);
  await expect(dialog.getByText('৳100.00',{exact:true})).toBeVisible();
  await expect(dialog).toContainText('স্বয়ংক্রিয় রিভার্সাল হবে না');
  await dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true}).click();
  await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeEnabled();
  await dialog.getByLabel(/রিফান্ডের কারণ/).fill('Corrected synthetic return reason');
  await dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true}).click();
  await expect(dialog).toHaveCount(0);expect(keys).toHaveLength(2);expect(keys[0]).not.toBe(keys[1]);
});
test('ordinary dialog at 320/390: no overflow, keyboard focus trap and Escape restore',async({page})=>{
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    await fixture(page,'?ordinary');
    const entry=page.getByRole('button',{name:'পূর্ণ রিফান্ড খুলুন'});await entry.click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeFocused();
    const close=dialog.getByRole('button',{name:'বন্ধ করুন'});await close.focus();
    await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'বাতিল',exact:true})).toBeFocused();
    const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.screenshot({path:`test-results/a02-refund/ordinary-${width}.png`,fullPage:true});
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(entry).toBeFocused();
  }
});

async function tracked(page:Page,detail=structuredClone(refundDetail),query=''){
  await page.route('**/api/shops/fixture-shop/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/receipt-settings'))return route.fulfill({json:{defaultPaper:'POS80'}});
    if(path.endsWith('/summary'))return route.fulfill({json:{from:'2026-11-07',to:'2026-11-07',generatedAt:'2026-11-07T01:00:00Z',
      invoicedMinor:10000,receivedMinor:10000,outstandingMinor:0,overdueOutstandingMinor:0,awaitingDeliveryCount:1,overdueDeliveryCount:0,partiallyDeliveredCount:0,deliveredWithDueCount:0}});
    if(path.endsWith('/orders'))return route.fulfill({json:{items:[detail.order],page:1,limit:25,total:1,hasNext:false}});
    if(path.endsWith('/orders/tracked-invoice'))return route.fulfill({json:detail});
    return route.fulfill({status:404,json:{message:'Unknown synthetic route'}});
  });
  await fixture(page,query);
  if(!query.includes('cashier'))await page.locator('.tracked-list-item').click();
}
async function returnForm(page:Page){
  await page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'রিফান্ড / রিটার্ন',exact:true});
  await dialog.getByLabel('রিটার্নের কারণ *').fill('Synthetic full undelivered return');
  await dialog.getByRole('checkbox').check();
  return dialog;
}
test('tracked legacy/missing adjustment fields: disabled actionable guidance, zero mutation',async({page})=>{
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST')writes.push(r.url());});
  for(const field of ['creditAdjustmentMinor','refundedMinor','netReceivedMinor','adjustedTotalMinor'] as const){
    const detail=structuredClone(refundDetail);delete detail.order[field];
    await tracked(page,detail);
    await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toBeDisabled();
    await expect(page.locator('#tracked-return-guidance')).toContainText('মেমো নম্বর');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.unroute('**/api/shops/fixture-shop/**');
  }
  expect(writes).toEqual([]);
});
test('tracked partial payment/delivery/service and expired subscription fail closed',async({page})=>{
  for(const kind of ['partial-paid','partial-delivered','service','expired']){
    const detail=structuredClone(refundDetail);
    if(kind==='partial-paid'){detail.order.receivedMinor=5000;detail.order.dueMinor=5000;detail.payments[0].amountMinor=5000;}
    if(kind==='partial-delivered')detail.order.lineItems[0].deliveredQuantity='1';
    if(kind==='service')detail.order.lineItems[0].requiresDelivery=false;
    await tracked(page,detail,kind==='expired'?'?expired':'');
    await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toBeDisabled();
    await expect(page.locator('#tracked-return-guidance')).toContainText(kind==='expired'?'সাবস্ক্রিপশন':'সমর্থিত');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('tracked full undelivered return: exact endpoint/body, single submit, manual evidence and refresh failure',async({page})=>{
  await tracked(page);
  const calls:Array<{url:string;body:unknown;key:string}>=[];
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',async route=>{
    calls.push({url:new URL(route.request().url()).pathname,body:route.request().postDataJSON(),key:route.request().headers()['idempotency-key']});
    await new Promise(resolve=>setTimeout(resolve,150));return route.fulfill({status:201,json:trackedReturnRecord});
  });
  const dialog=await returnForm(page);
  await expect(dialog.getByRole('definition')).toHaveCount(6);
  await expect(dialog).toContainText('শারীরিক ফেরত / পুনরায় স্টকে যোগ');
  await expect(dialog).toContainText('০ / না');
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice',route=>route.fulfill({status:503,json:{message:'Synthetic refresh failure'}}));
  await dialog.getByRole('button',{name:'পূর্ণ রিটার্ন রেকর্ড করুন',exact:true}).dblclick();
  await expect(dialog.getByRole('status')).toContainText('return-1');
  await expect(dialog.getByRole('status')).toContainText('refund-1');
  await expect(dialog.getByRole('status')).toContainText('2026-11-07T01:30:00Z');
  expect(calls).toHaveLength(1);expect(calls[0].url).toBe('/api/shops/fixture-shop/orders/tracked-invoice/returns');
  expect(calls[0].body).toEqual({confirmed:true,scope:'FULL_UNDELIVERED',reason:'Synthetic full undelivered return',expectedCreditMinor:10000,refundAmountMinor:10000,method:'CASH'});
  await dialog.getByRole('button',{name:'ফিরে যান'}).click();
  await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toBeDisabled();
  await expect(page.locator('.tracked-action-panel')).toHaveCount(0);
});
test('tracked network/5xx/malformed success: same payload/key replay and frozen close',async({page})=>{
  for(const failure of ['network','5xx','malformed']){
    await tracked(page);
    const calls:Array<{key:string;body:unknown}>=[];
    await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',async route=>{
      calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
      if(calls.length===1){
        if(failure==='network')return route.abort('failed');
        return route.fulfill(failure==='5xx'?{status:503,json:{message:'Unknown commit'}}:{json:{...trackedReturnRecord,creditMinor:9999}});
      }
      return route.fulfill({json:{...trackedReturnRecord,replayed:true}});
    });
    const dialog=await returnForm(page);
    await dialog.getByRole('button',{name:'পূর্ণ রিটার্ন রেকর্ড করুন',exact:true}).click();
    await expect(dialog.getByRole('alert')).toContainText('ফল অনিশ্চিত');
    await expect(dialog.getByLabel('রিটার্নের কারণ *')).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'বন্ধ করুন'})).toBeDisabled();
    await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'একই রিটার্ন রিট্রাই করুন'}).click();
    await expect(dialog.getByRole('status')).toContainText('একই অনুরোধের ফল');expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
    await dialog.getByRole('button',{name:'ফিরে যান'}).click();
    await page.unroute('**/api/shops/fixture-shop/orders/tracked-invoice/returns');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('tracked API missing or permission revoked: actionable disabled submit after 404/403',async({page})=>{
  for(const status of [404,403]){
    await tracked(page);
    await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>route.fulfill({status,json:{message:'Synthetic unavailable',code:status===403?'FORBIDDEN':'NOT_FOUND'}}));
    const dialog=await returnForm(page);
    await dialog.getByRole('button',{name:'পূর্ণ রিটার্ন রেকর্ড করুন',exact:true}).click();
    await expect(dialog.getByRole('button',{name:'পূর্ণ রিটার্ন রেকর্ড করুন',exact:true})).toBeDisabled();
    await expect(dialog).toContainText('সহায়তায় যোগাযোগ');
    await dialog.getByRole('button',{name:'বাতিল',exact:true}).click();
    await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toBeDisabled();
    await page.unroute('**/api/shops/fixture-shop/orders/tracked-invoice/returns');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('cashier: tracked detail/action absent, no owner API requests even with ordinary refund permission',async({page})=>{
  const requests:string[]=[];page.on('request',r=>{if(r.url().includes('/api/'))requests.push(r.url());});
  await tracked(page,structuredClone(refundDetail),'?cashier&cashier_refunds_enabled=1');
  await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toHaveCount(0);
  await expect(page.locator('.tracked-page')).toHaveCount(0);expect(requests).toEqual([]);
});
test('tracked dialog and disabled detail at 320/390: no overflow, touch targets, screenshots',async({page})=>{
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    await tracked(page);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const dialog=await returnForm(page);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
    const submit=dialog.getByRole('button',{name:'পূর্ণ রিটার্ন রেকর্ড করুন',exact:true});
    expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({path:`test-results/a02-refund/tracked-${width}.png`,fullPage:true});
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button',{name:'রিফান্ড / রিটার্ন',exact:true})).toBeFocused();
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
