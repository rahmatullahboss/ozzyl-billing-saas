import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {refundDetail,trackedReturnRecord,fullReturnDetail,fullReturnResponse,partialItemsDetail,partialItemsAfterFirstEvent,partialItemsQuote,partialItemsResult} from './fixtures/refund-responses.js';

async function fixture(page:Page,query=''){
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  // The canonical serial API remains mounted with tracking OFF; legacy
  // invoices have no serial units. Mock its exact read-only response.
  if(query.includes('ordinary'))
    await page.route(/\/warranty\/invoice-serial-lines\?invoiceId=ordinary-invoice$/,
      route=>route.fulfill({json:{lines:[]}}));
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
test('ordinary refund is disabled while serial evidence is pending and no financial POST is sent',async({page})=>{
  await fixture(page,'?ordinary');
  let release:()=>void=()=>{};
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const posted:string[]=[];
  page.on('request',request=>{if(request.method()==='POST')posted.push(request.url());});
  await page.route(url=>url.pathname==='/api/shops/fixture-shop/warranty/invoice-serial-lines'&&
    url.searchParams.get('invoiceId')==='ordinary-invoice',
    async route=>{await gate;await route.fulfill({json:{lines:[]}});});
  await page.getByRole('button',{name:'পূর্ণ রিফান্ড খুলুন'}).click();
  const dialog=page.getByRole('dialog',{name:'পূর্ণ বিক্রির রিফান্ড রেকর্ড'});
  await dialog.getByLabel(/রিফান্ডের কারণ/).fill('Pending serial evidence QA');
  await dialog.getByRole('checkbox').check();
  const submit=dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true});
  await expect(submit).toBeDisabled();
  expect(posted).toEqual([]);
  release();
  await expect(submit).toBeEnabled();
  expect(posted).toEqual([]);
});
test('ordinary refund fails closed if serial evidence lookup fails',async({page})=>{
  await fixture(page,'?ordinary');
  const posted:string[]=[];
  page.on('request',request=>{if(request.method()==='POST')posted.push(request.url());});
  await page.route(url=>url.pathname==='/api/shops/fixture-shop/warranty/invoice-serial-lines'&&
    url.searchParams.get('invoiceId')==='ordinary-invoice',
    route=>route.fulfill({status:503,json:{message:'Serial evidence temporarily unavailable'}}));
  await page.getByRole('button',{name:'পূর্ণ রিফান্ড খুলুন'}).click();
  const dialog=page.getByRole('dialog',{name:'পূর্ণ বিক্রির রিফান্ড রেকর্ড'});
  await dialog.getByLabel(/রিফান্ডের কারণ/).fill('Unavailable serial evidence QA');
  await dialog.getByRole('checkbox').check();
  await expect(dialog.getByRole('alert')).toContainText('Serial evidence temporarily unavailable');
  await expect(dialog.getByRole('button',{name:'রিফান্ড রেকর্ড করুন',exact:true})).toBeDisabled();
  expect(posted).toEqual([]);
});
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
  await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
  await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeDisabled();
  await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  const retry=dialog.getByRole('button',{name:'একই রিফান্ড আবার চেষ্টা করুন'});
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
    await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
    await expect(dialog.getByRole('alert')).toContainText('নিশ্চিত ফল পাওয়া যায়নি');
    await expect(dialog.getByLabel(/রিফান্ডের কারণ/)).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'বন্ধ',exact:true})).toBeDisabled();
    await expect(page.getByRole('status')).not.toContainText('refund-fixture');
    await dialog.getByRole('button',{name:'একই রিফান্ড আবার চেষ্টা করুন'}).dblclick();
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
  await expect(dialog).toContainText('স্বয়ংক্রিয় টাকা ফেরত হবে না');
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
    const close=dialog.getByRole('button',{name:'বন্ধ',exact:true});await close.focus();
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
    // Full-return UI now reads the original signed EMI context and exact serial options.
    // These fixtures represent a non-EMI invoice and an untracked product; do not
    // turn missing fixture routes into false production-style 404 failures.
    if(path.endsWith('/return-emi'))return route.fulfill({json:{schemaReady:true,active:false}});
    if(path.endsWith('/warranty/serial-options'))return route.fulfill({json:{tracked:false,units:[]}});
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
  await page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'রিফান্ড / পুরো মেমো রিটার্ন',exact:true});
  await dialog.getByLabel('রিটার্নের কারণ *').fill('Synthetic full undelivered return');
  await dialog.getByRole('checkbox').check();
  return dialog;
}
test('tracked legacy/missing adjustment fields: disabled actionable guidance, zero mutation',async({page})=>{
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST')writes.push(r.url());});
  for(const field of ['creditAdjustmentMinor','refundedMinor','netReceivedMinor','adjustedTotalMinor'] as const){
    const detail=structuredClone(refundDetail);delete detail.order[field];
    await tracked(page,detail);
    await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toBeDisabled();
    await expect(page.locator('#tracked-return-guidance')).toContainText('মেমো নম্বর');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.unroute('**/api/shops/fixture-shop/**');
  }
  expect(writes).toEqual([]);
});
test('tracked service/expired/unpaid untouched or mismatched handover are fail-closed',async({page})=>{
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST')writes.push(r.url());});
  for(const kind of ['service','expired','unpaid-untouched','mismatched-handover']){
    const detail=kind==='unpaid-untouched'?fullReturnDetail('PARTIAL_UNDELIVERED'):structuredClone(refundDetail);
    if(kind==='service')detail.order.lineItems[0].requiresDelivery=false;
    if(kind==='unpaid-untouched'){
      detail.order.receivedMinor=0;detail.order.dueMinor=10000;detail.order.netReceivedMinor=0;
      detail.order.paymentStatus='UNPAID';detail.payments=[];
    }
    if(kind==='mismatched-handover'){
      detail.order.lineItems[0].deliveredQuantity='1.000';detail.order.lineItems[0].reservedPieces=1;
      detail.order.deliveryStatus='PARTIAL';detail.order.deliveryStage='PARTIAL';
    }
    await tracked(page,detail,kind==='expired'?'?expired':'');
    await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toBeDisabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if(kind==='unpaid-untouched')await expect(page.locator('#tracked-return-guidance')).toContainText('Cancel');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
  expect(writes).toEqual([]);
});
test('FULL_RETURN part-paid undelivered: paid cash-out differs from credit, reservation released, no restock',async({page})=>{
  const detail=fullReturnDetail('PARTIAL_UNDELIVERED');
  await tracked(page,detail);
  const calls:Array<{key:string;body:unknown}>=[];
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    return route.fulfill({status:201,json:fullReturnResponse(detail)});
  });
  const dialog=await returnForm(page);
  await expect(dialog).toContainText('৳30.00');
  await expect(dialog).toContainText('৳100.00');
  await expect(dialog).toContainText('৳70.00');
  await expect(dialog).toContainText('নির্দিষ্ট পণ্য ফেরত দিতে পণ্যভিত্তিক Partial Return ব্যবহার করুন');
  await expect(dialog.locator('.tracked-return-inspection')).toHaveCount(0);
  await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('রিজার্ভ মুক্ত 2 পিস');
  await expect(dialog.getByRole('status')).toContainText('স্টকে ফেরত 0 পিস');
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toEqual({confirmed:true,scope:'FULL_RETURN',
    reason:'Synthetic full undelivered return',expectedCreditMinor:10000,refundAmountMinor:3000,
    method:'CASH',receivedItems:[]});
});
test('FULL_RETURN part-paid partial handover: explicit inspection, stock & credit, retry frozen',async({page})=>{
  const detail=fullReturnDetail('PARTIAL_DELIVERED');
  await tracked(page,detail);
  const calls:Array<{key:string;body:unknown}>=[];
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    return route.fulfill(calls.length===1?{status:503,json:{message:'Synthetic unknown commit'}}:
      {status:200,json:{...fullReturnResponse(detail),replayed:true}});
  });
  await page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'রিফান্ড / পুরো মেমো রিটার্ন',exact:true});
  await dialog.getByLabel('রিটার্নের কারণ *').fill('Inspected every delivered item, synthetic QA');
  await expect(dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন'})).toBeDisabled();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await expect(dialog.locator('form>label.retail-refund-check input[type=checkbox]')).toBeDisabled();
  // The real physical inspection checkbox is required BEFORE financial confirmation can be checked.
  await dialog.locator('.tracked-return-inspection input[type=checkbox]').check();
  await dialog.locator('form>label.retail-refund-check input[type=checkbox]').check();
  await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন'}).click();
  await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
  await expect(dialog.locator('.tracked-return-inspection input[type=checkbox]')).toBeDisabled();
  await dialog.getByRole('button',{name:'একই রিটার্ন আবার চেষ্টা করুন'}).dblclick();
  await expect(dialog.getByRole('status')).toContainText('স্টকে ফেরত 1 পিস');
  await expect(dialog.getByRole('status')).toContainText('রিজার্ভ মুক্ত 1 পিস');
  expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
  expect(calls[0].body).toEqual({confirmed:true,scope:'FULL_RETURN',
    reason:'Inspected every delivered item, synthetic QA',expectedCreditMinor:10000,
    refundAmountMinor:3000,method:'CASH',
    receivedItems:[{invoiceLineId:'line-1',quantity:'1.000',inspected:true}]});
});
test('FULL_RETURN fully delivered & unpaid delivered: exact full receipt, no fictitious refund',async({page})=>{
  for(const kind of ['FULL_DELIVERED','UNPAID_DELIVERED'] as const){
    const detail=fullReturnDetail(kind);await tracked(page,detail);
    const calls:unknown[]=[];
    await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
      calls.push(route.request().postDataJSON());
      return route.fulfill({status:201,json:fullReturnResponse(detail)});
    });
    await page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'রিফান্ড / পুরো মেমো রিটার্ন',exact:true});
    await dialog.getByLabel('রিটার্নের কারণ *').fill('Inspected and received physical goods');
    await dialog.locator('.tracked-return-inspection input[type=checkbox]').check();
    await dialog.locator('form>label.retail-refund-check input[type=checkbox]').check();
    await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন'}).click();
    await expect(dialog.getByRole('status')).toContainText(kind==='FULL_DELIVERED'?'স্টকে ফেরত 2 পিস':'স্টকে ফেরত 1 পিস');
    const sent=calls[0] as Record<string,unknown>;
    expect(sent.scope).toBe('FULL_RETURN');
    expect(sent.refundAmountMinor).toBe(detail.order.receivedMinor);
    expect(sent.method).toBe(kind==='UNPAID_DELIVERED'?undefined:'CASH');
    if(kind==='UNPAID_DELIVERED'){
      await expect(dialog.getByRole('status')).toContainText('কোনো টাকা ফেরত নেই');
      expect(sent.reference).toBeUndefined();
    }
    await page.unroute('**/api/shops/fixture-shop/orders/tracked-invoice/returns');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('FULL_RETURN two separately delivered lines need independent physical inspection at 320/390',async({page})=>{
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const detail=fullReturnDetail('PARTIAL_DELIVERED');
    detail.order.lineItems[0].lineTotalMinor=5000;
    detail.order.lineItems[0].unitPriceMinor=2500;
    detail.order.lineItems.push({...detail.order.lineItems[0],id:'line-2',description:'Second inspected product',
      productId:'product-2',quantity:'1.000',deliveredQuantity:'1.000',reservedPieces:0,
      lineTotalMinor:5000,unitPriceMinor:5000});
    detail.handovers[0].items.push({invoiceLineId:'line-2',quantity:'1.000'});
    await tracked(page,detail);
    await page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'রিফান্ড / পুরো মেমো রিটার্ন',exact:true});
    await dialog.getByLabel('রিটার্নের কারণ *').fill('Physically inspected every delivered line');
    const checks=dialog.locator('.tracked-return-inspection input[type=checkbox]');
    await expect(checks).toHaveCount(2);
    const financial=dialog.locator('form>label.retail-refund-check input[type=checkbox]');
    await expect(financial).toBeDisabled();
    await checks.first().check();
    await expect(financial).toBeDisabled();
    await checks.last().check();
    await expect(financial).toBeEnabled();
    await financial.check();
    await expect(dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন'})).toBeEnabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const bounds=await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
    await page.screenshot({path:`test-results/a02-refund/inspected-two-lines-${width}.png`,fullPage:true});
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
  await expect(dialog.getByRole('definition')).toHaveCount(7);
  await expect(dialog).toContainText('হাতে ফেরত নিয়ে পরীক্ষা করতে হবে');
  await expect(dialog).toContainText('রিজার্ভ মুক্ত');
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice',route=>route.fulfill({status:503,json:{message:'Synthetic refresh failure'}}));
  await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true}).dblclick();
  await expect(dialog.getByRole('status')).toContainText('return-1');
  await expect(dialog.getByRole('status')).toContainText('refund-1');
  await expect(dialog.getByRole('status')).toContainText('2026-11-07T01:30:00Z');
  expect(calls).toHaveLength(1);expect(calls[0].url).toBe('/api/shops/fixture-shop/orders/tracked-invoice/returns');
  expect(calls[0].body).toEqual({confirmed:true,scope:'FULL_UNDELIVERED',reason:'Synthetic full undelivered return',expectedCreditMinor:10000,refundAmountMinor:10000,method:'CASH'});
  await dialog.getByRole('button',{name:'ফিরে যান'}).click();
  await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toBeDisabled();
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
    await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true}).click();
    await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
    await expect(dialog.getByLabel('রিটার্নের কারণ *')).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'বন্ধ',exact:true})).toBeDisabled();
    await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'একই রিটার্ন আবার চেষ্টা করুন'}).click();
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
    await dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true}).click();
    await expect(dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true})).toBeDisabled();
    await expect(dialog).toContainText('মেমো আবার খুলে যাচাই করুন');
    await dialog.getByRole('button',{name:'বাতিল',exact:true}).click();
    await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toBeDisabled();
    await page.unroute('**/api/shops/fixture-shop/orders/tracked-invoice/returns');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('cashier: tracked detail/action absent, no owner API requests even with ordinary refund permission',async({page})=>{
  const requests:string[]=[];page.on('request',r=>{if(r.url().includes('/api/'))requests.push(r.url());});
  await tracked(page,structuredClone(refundDetail),'?cashier&cashier_refunds_enabled=1');
  await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toHaveCount(0);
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
    const submit=dialog.getByRole('button',{name:'পুরো মেমো রিটার্ন রেকর্ড করুন',exact:true});
    expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({path:`test-results/a02-refund/tracked-${width}.png`,fullPage:true});
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button',{name:'পুরো মেমো রিটার্ন',exact:true})).toBeFocused();
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});

async function partialComposer(page:Page,detail=partialItemsDetail()){
  await tracked(page,detail);
  await page.getByRole('button',{name:'পণ্যভিত্তিক আংশিক রিটার্ন',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'পণ্যভিত্তিক আংশিক রিটার্ন'});
  await dialog.getByLabel('কারণ (কমপক্ষে ৮ অক্ষর)').fill('Customer returned inspected partial items');
  return dialog;
}
test('PARTIAL_ITEMS: missing preview endpoint blocks financial POST even after item selection',async({page})=>{
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/returns'))writes.push(r.url());});
  const dialog=await partialComposer(page);
  await dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল').fill('1');
  await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
  await expect(dialog.getByRole('alert').filter({hasText:'read-only Return Preview API'})).toContainText('read-only Return Preview API নেই');
  await expect(dialog.getByRole('button',{name:'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'})).toBeDisabled();
  await expect(dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/})).toBeDisabled();
  await expect(dialog).toContainText('যাচাইকৃত হিসাব নেই');
  expect(writes).toEqual([]);
});
test('PARTIAL_ITEMS: server-verified quote, credit-only undelivered reservation release and same-key retry',async({page})=>{
  const detail=partialItemsDetail(),calls:Array<{key:string;body:any}>=[];
  const dialog=await partialComposer(page,detail);
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview',route=>{
    const draft=route.request().postDataJSON();return route.fulfill({status:200,json:partialItemsQuote(detail,draft)});
  });
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    return route.fulfill(calls.length===1?{status:503,json:{message:'Synthetic uncertain outcome'}}:
      {status:200,json:{...partialItemsResult(detail,{scope:'PARTIAL_ITEMS',
        items:calls[0].body.items,refundAmountMinor:0}),replayed:true}});
  });
  await dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল').fill('1');
  await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
  await expect(dialog).toContainText('৳95.00');
  await expect(dialog).toContainText('৳180.00');
  await expect(dialog).toContainText('1 / 0 পিস');
  await dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/}).check();
  await dialog.getByRole('button',{name:'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'}).dblclick();
  await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
  await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল')).toBeDisabled();
  await dialog.getByRole('button',{name:'একই রিটার্ন আবার চেষ্টা করুন'}).dblclick();
  await expect(dialog.getByRole('status')).toContainText('মেমো চালু আছে');
  await expect(dialog.getByRole('status')).toContainText('৳180.00');
  expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
  expect(calls[0].body).toEqual({confirmed:true,scope:'PARTIAL_ITEMS',reason:'Customer returned inspected partial items',
    expectedCreditBeforeMinor:0,expectedCreditMinor:9500,refundAmountMinor:0,
    items:[{invoiceLineId:'line-1',quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]});
});
test('PARTIAL_ITEMS: synchronous lock rejects DOM double click BEFORE slow GET preflight; retry freezes key/body',async({page})=>{
  const detail=partialItemsDetail(),requests:Array<{key:string;body:unknown;getsBeforePost:number}>=[];
  let preflightGets=0;
  const dialog=await partialComposer(page,detail);
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview',route=>
    route.fulfill({json:partialItemsQuote(detail,route.request().postDataJSON())}));
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice',async route=>{
    preflightGets++;
    await new Promise(resolve=>setTimeout(resolve,180));
    return route.fulfill({json:detail});
  });
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    requests.push({key:route.request().headers()['idempotency-key'],
      body:route.request().postDataJSON(),getsBeforePost:preflightGets});
    if(requests.length===1)return route.fulfill({status:503,json:{message:'Unknown commit'}});
    return route.fulfill({status:200,json:{
      ...partialItemsResult(detail,{scope:'PARTIAL_ITEMS',items:(requests[0].body as any).items,refundAmountMinor:0}),
      replayed:true}});
  });
  await dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল').fill('1');
  await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
  await dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/}).check();
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>(
      '[role="dialog"][aria-labelledby="tracked-partial-title"] button')]
      .find(b=>b.textContent?.includes('নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'));
    if(!button)throw Error('Commit action missing');
    button.click();button.click();
  });
  await expect(dialog.getByRole('alert').filter({hasText:'ফল অনিশ্চিত'})).toContainText('ফল অনিশ্চিত');
  expect(preflightGets).toBe(1);
  expect(requests).toHaveLength(1);
  await dialog.getByRole('button',{name:'একই রিটার্ন আবার চেষ্টা করুন'}).click();
  await expect(dialog.getByRole('status')).toContainText('মেমো চালু আছে');
  expect(requests).toHaveLength(2);
  expect(requests[0].getsBeforePost).toBe(1);
  expect(requests[1].getsBeforePost).toBe(1); // no second preflight for same-key retry
  expect(requests[0]).toEqual(requests[1]);
});
test('PARTIAL_ITEMS: repeated event uses updated credit version, manual refund, inspected stock',async({page})=>{
  const detail=partialItemsAfterFirstEvent();
  detail.g16RefundAllocation={available:true,historyComplete:true,unallocatedRefundMinor:'0',history:[],sources:[
    {paymentId:'payment-1',method:'CASH',collectedBranchId:'branch-a',receivedAt:'2026-11-07T01:00:00Z',remainingMinor:'20000'}]};
  const dialog=await partialComposer(page,detail);
  const calls:unknown[]=[];
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview',route=>{
    const draft=route.request().postDataJSON();
    return route.fulfill({json:partialItemsQuote(detail,draft,9500,1,0)});
  });
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    const body=route.request().postDataJSON();calls.push(body);
    return route.fulfill({status:201,json:{...partialItemsResult(detail,{scope:'PARTIAL_ITEMS',items:body.items,refundAmountMinor:body.refundAmountMinor},9500,1,0),refundPaymentAllocations:body.refundPaymentAllocations}});
  });
  await dialog.getByLabel('Synthetic reserved item হাতে ফেরত পাওয়া').fill('1');
  await dialog.getByRole('checkbox',{name:/হাতে পেয়ে পরীক্ষা করেছি/}).check();
  await dialog.getByLabel('ফেরত পণ্যের অবস্থা').selectOption('RESTOCKABLE');
  await dialog.getByLabel(/ম্যানুয়াল টাকা ফেরত/).fill('50.00');
  const allocation=dialog.getByRole('group',{name:'মূল আদায়ের বিপরীতে রিফান্ড'});
  await allocation.getByRole('checkbox').check();
  await allocation.getByRole('textbox').fill('50.00');
  await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
  await expect(dialog).toContainText('৳135.00');
  await expect(dialog).toContainText('0 / 1 পিস');
  await dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/}).check();
  await dialog.getByRole('button',{name:'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'}).click();
  await expect(dialog.getByRole('status')).toContainText('স্টকে যোগ 1 পিস');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({scope:'PARTIAL_ITEMS',expectedCreditBeforeMinor:9500,
    expectedCreditMinor:9500,refundAmountMinor:5000,method:'CASH',refundPaymentAllocations:[{paymentId:'payment-1',amountMinor:5000}],items:[{invoiceLineId:'line-1',
      quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]});
});
test('PARTIAL_ITEMS: damaged/nonrestockable actual receipt never increases stock',async({page})=>{
  const detail=partialItemsDetail(),dialog=await partialComposer(page,detail);
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview',route=>
    route.fulfill({json:partialItemsQuote(detail,route.request().postDataJSON(),9500,0,0)}));
  const writes:unknown[]=[];
  await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns',route=>{
    const body=route.request().postDataJSON();writes.push(body);
    return route.fulfill({status:201,json:partialItemsResult(detail,{scope:'PARTIAL_ITEMS',items:body.items,refundAmountMinor:0},9500,0,0)});
  });
  await dialog.getByLabel('Synthetic reserved item হাতে ফেরত পাওয়া').fill('1');
  await dialog.getByRole('checkbox',{name:/হাতে পেয়ে পরীক্ষা করেছি/}).check();
  await expect(dialog.getByLabel('ফেরত পণ্যের অবস্থা')).toHaveValue('DAMAGED');
  await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
  await dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/}).check();
  await dialog.getByRole('button',{name:'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'}).click();
  await expect(dialog.getByRole('status')).toContainText('স্টকে যোগ 0 পিস');
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({items:[{receivedQuantity:'1',inspected:true,restockable:false}]});
});
test('PARTIAL_ITEMS: forged/wrong quote and stale memo snapshot always prevent write',async({page})=>{
  for(const mismatch of ['wrong-shop','credit','version','verified','stock']){
    const detail=partialItemsDetail();await tracked(page,detail);
    await page.getByRole('button',{name:'পণ্যভিত্তিক আংশিক রিটার্ন'}).click();
    const dialog=page.getByRole('dialog',{name:'পণ্যভিত্তিক আংশিক রিটার্ন'});
    await dialog.getByLabel('কারণ (কমপক্ষে ৮ অক্ষর)').fill('Synthetic missing quote safety');
    await dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল').fill('1');
    await page.route('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview',route=>{
      const quote=partialItemsQuote(detail,route.request().postDataJSON());
      if(mismatch==='wrong-shop')quote.invoiceId='foreign-invoice';
      if(mismatch==='credit')quote.expectedCreditMinor=9501;
      if(mismatch==='version')quote.expectedCreditBeforeMinor=1;
      if(mismatch==='verified')quote.verified=false as never;
      if(mismatch==='stock')quote.effects[0].restockedPieces=1;
      return route.fulfill({status:200,json:quote});
    });
    const writes:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/returns'))writes.push(r.url());});
    await dialog.getByRole('button',{name:'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}).click();
    await expect(dialog.getByRole('alert').filter({hasText:'যাচাইকৃত রিটার্ন quote'})).toContainText('যাচাইকৃত রিটার্ন quote পাওয়া যায়নি');
    await expect(dialog.getByRole('button',{name:'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'})).toBeDisabled();
    expect(writes).toHaveLength(0);
    await page.unroute('**/api/shops/fixture-shop/orders/tracked-invoice/returns/preview');
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
test('PARTIAL_ITEMS: 320px/390px editable, accessible and never horizontally overflows',async({page})=>{
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const dialog=await partialComposer(page);
    await dialog.getByLabel('Synthetic reserved item রিজার্ভ বাতিল').fill('1');
    await expect(dialog.getByRole('checkbox',{name:/সার্ভারের ক্রেডিট/})).toBeDisabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const box=await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({path:`test-results/a02-refund/partial-items-${width}.png`,fullPage:true});
    await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button',{name:'পণ্যভিত্তিক আংশিক রিটার্ন',exact:true})).toBeFocused();
    await page.unroute('**/api/shops/fixture-shop/**');
  }
});
