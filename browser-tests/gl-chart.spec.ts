import {test,expect,type Page} from '@playwright/test';
import {createHash} from 'node:crypto';
import {openingSources} from '../shared/gl-opening-draft.js';
const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
type Account={id:string;code:string;name:string;kind:string;active:boolean;revision:string};
async function mount(page:Page,shop=a){
  await page.goto('/browser-tests/gl-chart-harness.html');
  await page.evaluate(async id=>{
    const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');
    mountChart(id);
  },shop);
  await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
  return page.getByRole('region',{name:'Owner Chart of Accounts configuration'});
}
test('payment mapping settings save exact receipt, retry and shop isolation at 390px',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const chart=[
 {id:'ar',code:'AR-01',name:'Receivable',kind:'ASSET',active:true,revision:'1'},
 {id:'cash',code:'CASH-01',name:'Cash clearing',kind:'ASSET',active:true,revision:'2'},
 {id:'inactive',code:'OLD-01',name:'Inactive',kind:'ASSET',active:false,revision:'1'},
 {id:'income',code:'INC-01',name:'Revenue',kind:'REVENUE',active:true,revision:'1'},
 {id:'tax',code:'TAX-01',name:'Tax payable',kind:'LIABILITY',active:true,revision:'3'},
  {id:'supplier-ap',code:'AP-01',name:'Supplier AP Liability',kind:'LIABILITY',active:true,revision:'1'},
  {id:'stock',code:'STOCK-01',name:'Inventory asset',kind:'ASSET',active:true,revision:'1'},
  {id:'cogs',code:'COGS-01',name:'Cost of Goods Sold',kind:'EXPENSE',active:true,revision:'2'}];
 let persisted:any=null,requests:any[]=[];
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=req.url(),isShopA=url.includes(a);
  if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:isShopA?chart:[]}});
  if(!url.endsWith('/accounting/all-account-mapping'))return route.fulfill({status:404});
  const boundary={mode:'PAYMENT_MAPPING_CONFIG_ONLY',canPostJournal:false,settlementVerified:false,staleSlots:[]};
  if(req.method()==='GET')return route.fulfill({json:{...boundary,mapping:isShopA?persisted:null}});
  const body=req.postDataJSON();requests.push(body);
  persisted={requestId:body.requestId,revision:String(body.expectedRevision+1),slots:body.slots};
  // First response is missing revision proof after the simulated committed write.
  if(requests.length===1)return route.fulfill({json:{...boundary,mapping:{...persisted,revision:'99'}}});
  return route.fulfill({json:{...boundary,mapping:persisted}});
 });
 const region=await mount(page);
 await region.getByText('Payment, Sales, Inventory & Supplier AP Account Mapping — Settings').click();
 const panel=region.getByRole('region',{name:'Payment Account Mapping settings'});
 const readiness=panel.getByRole('group',{name:'Supplier AP mapping readiness'});
  await expect(readiness).toContainText('0/3');
  const ar=panel.getByLabel('Payment mapping RECEIVABLE',{exact:true});
 await expect(ar).not.toContainText('Inactive');
 await expect(ar).not.toContainText('Revenue');
 await ar.selectOption('ar');
 const cash=panel.getByLabel('Payment mapping CASH_RECORDED_CLEARING',{exact:true});
 await expect(cash.locator('option[value="ar"]')).toHaveAttribute('disabled','');
 await cash.selectOption('cash');
 const income=panel.getByLabel('Payment mapping SALES_REVENUE',{exact:true});
 const tax=panel.getByLabel('Payment mapping SALES_TAX_PAYABLE',{exact:true});
 await expect(income.locator('option')).toHaveCount(2);await expect(tax.locator('option')).toHaveCount(3);
 await income.selectOption('income');await tax.selectOption('tax');
  const ap=panel.getByLabel('Payment mapping SUPPLIER_AP_PAYABLE',{exact:true});
  await expect(ap.locator('option[value="stock"]')).toHaveCount(0);
  await expect(ap.locator('option[value="cash"]')).toHaveCount(0);
  await expect(ap.locator('option[value="tax"]')).toHaveAttribute('disabled','');
  await ap.selectOption('supplier-ap');
 const stock=panel.getByLabel('Payment mapping INVENTORY_ASSET',{exact:true});
 const cogs=panel.getByLabel('Payment mapping COGS_EXPENSE',{exact:true});
 await expect(stock.locator('option[value="cogs"]')).toHaveCount(0);
 await expect(cogs.locator('option[value="stock"]')).toHaveCount(0);
 await stock.selectOption('stock');await cogs.selectOption('cogs');
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('alert')).toContainText('প্রমাণ');
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Mapping সেভ হয়েছে');
 await expect(readiness).toContainText('3/3');
  await expect(readiness).toContainText('Journal Posting: OFF');
  expect(requests).toHaveLength(2);
 expect(requests[0]).toEqual(requests[1]);
 expect(requests[0].slots).toEqual({RECEIVABLE:{accountId:'ar',accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:'cash',accountRevision:'2'},SALES_REVENUE:{accountId:'income',accountRevision:'1'},SALES_TAX_PAYABLE:{accountId:'tax',accountRevision:'3'},INVENTORY_ASSET:{accountId:'stock',accountRevision:'1'},COGS_EXPENSE:{accountId:'cogs',accountRevision:'2'},SUPPLIER_AP_PAYABLE:{accountId:'supplier-ap',accountRevision:'1'}});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await panel.getByRole('button',{name:'Reload Mapping'}).click();
 await expect(ar).toHaveValue('ar');
 await expect(cash).toHaveValue('cash');await expect(income).toHaveValue('income');await expect(tax).toHaveValue('tax');await expect(stock).toHaveValue('stock');await expect(cogs).toHaveValue('cogs');await expect(ap).toHaveValue('supplier-ap');
 await page.evaluate(async id=>{const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');mountChart(id);},b);
 await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
 await page.getByText('Payment, Sales, Inventory & Supplier AP Account Mapping — Settings').click();
 await expect(page.getByLabel('Payment mapping RECEIVABLE',{exact:true})).toHaveValue('');
 await expect(page.getByLabel('Payment mapping RECEIVABLE',{exact:true})).not.toContainText('AR-01');
});
test('salary account mapping saves exact references and clears explicitly',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const chart=[{id:'salary',code:'SAL',name:'Salary expense',kind:'EXPENSE',active:true,revision:'1'},{id:'payable',code:'SALPAY',name:'Salary payable',kind:'LIABILITY',active:true,revision:'2'},{id:'cash',code:'CASH',name:'Cash clearing',kind:'ASSET',active:true,revision:'1'}];
 let mapping:any=null,calls=0;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=req.url();
  if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:chart}});
  if(!url.endsWith('/accounting/all-account-mapping'))return route.fulfill({status:404});
  const base={mode:'PAYMENT_MAPPING_CONFIG_ONLY',canPostJournal:false,settlementVerified:false,staleSlots:[],payrollMappingSupported:true};
  if(req.method()==='GET')return route.fulfill({json:{...base,mapping}});
  const body=req.postDataJSON();calls++;
  expect(body.slots.SALARY_EXPENSE).toEqual(calls===1?{accountId:'salary',accountRevision:'1'}:null);
  expect(body.slots.SALARY_PAYABLE).toEqual(calls===1?{accountId:'payable',accountRevision:'2'}:null);
  mapping={requestId:body.requestId,revision:String(body.expectedRevision+1),slots:Object.fromEntries(Object.entries(body.slots).filter(([,v])=>v!==null))};
  return route.fulfill({json:{...base,mapping}});
 });
 const region=await mount(page);
 await region.getByText('Payment, Sales, Inventory & Supplier AP Account Mapping — Settings').click();
 const panel=region.getByRole('region',{name:'Payment Account Mapping settings'});
 const salary=panel.getByLabel('Payment mapping SALARY_EXPENSE',{exact:true}),payable=panel.getByLabel('Payment mapping SALARY_PAYABLE',{exact:true});
 await expect(salary.locator('option[value="payable"]')).toHaveCount(0);
 await expect(payable.locator('option[value="cash"]')).toHaveCount(0);
 await salary.selectOption('salary');await payable.selectOption('payable');
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Mapping সেভ হয়েছে');
 await panel.getByRole('button',{name:'Reload Mapping'}).click();
 await expect(salary).toHaveValue('salary');await expect(payable).toHaveValue('payable');
 await panel.getByRole('button',{name:'Clear mapping'}).click();
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Mapping সেভ হয়েছে');
 expect(calls).toBe(2);
});
test('GL05BH supplier adjustment mapping is feature-gated and exact on narrow layout',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const chart=[
 {id:'cash',code:'CASH-01',name:'Cash clearing',kind:'ASSET',active:true,revision:'1'},
 {id:'refund-asset',code:'RF-01',name:'Supplier refund',kind:'ASSET',active:true,revision:'1'},
 {id:'loss',code:'LOSS-01',name:'Return loss',kind:'EXPENSE',active:true,revision:'1'},
 {id:'gain',code:'GAIN-01',name:'Return gain',kind:'REVENUE',active:true,revision:'1'},
 {id:'ap',code:'AP-01',name:'Supplier AP',kind:'LIABILITY',active:true,revision:'1'}];
 let persisted:any=null,putCount=0;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=req.url();
  if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:chart}});
  if(!url.endsWith('/accounting/all-account-mapping'))return route.fulfill({status:404});
  const base={mode:'PAYMENT_MAPPING_CONFIG_ONLY',canPostJournal:false,settlementVerified:false,staleSlots:[],supplierAdjustmentMappingSupported:true};
  if(req.method()==='GET')return route.fulfill({json:{...base,mapping:persisted}});
  const body=req.postDataJSON();putCount++;
  expect(body.slots.SUPPLIER_AP_PAYABLE).toBeNull();
  expect(body.slots.SUPPLIER_REFUND_RECEIVABLE).toEqual({accountId:'refund-asset',accountRevision:'1'});
  expect(body.slots.SUPPLIER_RETURN_LOSS).toEqual({accountId:'loss',accountRevision:'1'});
  expect(body.slots.SUPPLIER_RETURN_GAIN).toEqual({accountId:'gain',accountRevision:'1'});
  const normalized=Object.fromEntries(Object.entries(body.slots).filter(([,v])=>v!==null));
  persisted={requestId:body.requestId,revision:String(body.expectedRevision+1),slots:normalized};
  return route.fulfill({json:{...base,mapping:persisted}});
 });
 const region=await mount(page);
 await region.getByText('Payment, Sales, Inventory & Supplier AP Account Mapping — Settings').click();
 const panel=region.getByRole('region',{name:'Payment Account Mapping settings'});
 const readiness=panel.getByRole('group',{name:'Supplier AP mapping readiness'});
 await expect(readiness).toContainText('0/6');
 const refund=panel.getByLabel('Payment mapping SUPPLIER_REFUND_RECEIVABLE',{exact:true});
 const loss=panel.getByLabel('Payment mapping SUPPLIER_RETURN_LOSS',{exact:true});
 const gain=panel.getByLabel('Payment mapping SUPPLIER_RETURN_GAIN',{exact:true});
 await expect(refund.locator('option[value="ap"]')).toHaveCount(0);
 await expect(loss.locator('option[value="gain"]')).toHaveCount(0);
 await expect(gain.locator('option[value="loss"]')).toHaveCount(0);
 await refund.selectOption('refund-asset');
 await loss.selectOption('loss');
 await gain.selectOption('gain');
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Mapping সেভ হয়েছে');
 await expect(readiness).toContainText('3/6');
 await expect(readiness).toContainText('সরবরাহকারীর পাওনা দায়');
 expect(putCount).toBe(1);
 await expect(page.locator('body')).toContainText('Journal Posting: OFF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await panel.getByRole('button',{name:'Reload Mapping'}).click();
 await expect(refund).toHaveValue('refund-asset');
 await expect(loss).toHaveValue('loss');
 await expect(gain).toHaveValue('gain');
});
test('Owner account setup creates/edits only code/name/class/status; no finance writers, works 390px',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const records:Record<string,Account[]>={[a]:[],[b]:[]};
  const writes:string[]=[];
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const match=url.pathname.match(/^\/api\/shops\/([0-9a-f-]+)\/accounting\/chart$/);
    if(!match)return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
    const id=match[1],items=records[id]??[];
    if(request.method()==='GET')return route.fulfill({status:200,
      json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,
        fiscalPeriodConfigured:false,accounts:items}});
    writes.push(request.method()+' '+url.pathname);
    const payload=request.postDataJSON() as {
      id:string;code:string;name:string;kind:string;active:boolean;expectedRevision:number
    };
    expect(Object.keys(payload).sort()).toEqual([
      'active','code','expectedRevision','id','kind','name'
    ]);
    if(request.method()!=='POST')
      return route.fulfill({status:405,json:{message:'no other writes'}});
    const old=items.find(account=>account.id===payload.id);
    if(payload.expectedRevision===0){
      if(old||items.some(item=>item.code===payload.code))
        return route.fulfill({status:409,json:{code:'G17_DUPLICATE_ACCOUNT'}});
      const row={...payload,revision:'1'};
      items.push(row);
      return route.fulfill({status:201,json:{mode:'CHART_CONFIG_ONLY',
        noBalance:true,noJournalPosting:true,account:row}});
    }
    if(!old||old.revision!==String(payload.expectedRevision)||
      old.code!==payload.code||old.kind!==payload.kind)
      return route.fulfill({status:409,json:{code:'G17_STALE_ACCOUNT'}});
    Object.assign(old,payload,{revision:String(payload.expectedRevision+1)});
    return route.fulfill({status:200,json:{mode:'CHART_CONFIG_ONLY',
      noBalance:true,noJournalPosting:true,account:old}});
  });
  const region=await mount(page);
  await expect(region.getByText('এখনো কোনো Account নেই।', {exact:false})).toBeVisible();
  await region.getByLabel('GL account code').fill('cash-001');
  await region.getByLabel('GL account name').fill('Cash on hand');
  await region.getByLabel('GL account category').selectOption('ASSET');
  await region.getByRole('button',{name:'Account Save'}).click();
  await expect(region.getByRole('table',{name:'Owner chart account list'}))
    .toContainText('CASH-001');
  await expect(region.getByRole('table',{name:'Owner chart account list'}))
    .toContainText('Cash on hand');
  await region.getByRole('button',{name:'Edit'}).click();
  await expect(region.getByLabel('GL account code')).toBeDisabled();
  await expect(region.getByLabel('GL account category')).toBeDisabled();
  await region.getByLabel('GL account name').fill('Cash in drawer');
  await region.getByLabel('সক্রিয় Account').uncheck();
  await region.getByRole('button',{name:'Account Save'}).click();
  await expect(region.getByRole('table',{name:'Owner chart account list'}))
    .toContainText('Cash in drawer');
  await expect(region.getByRole('table',{name:'Owner chart account list'}))
    .toContainText('নিষ্ক্রিয়');
  expect(records[a][0].revision).toBe('2');
  expect(writes).toHaveLength(2);
  expect(writes.every(entry=>entry.includes('/accounting/chart'))).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // Changing the selected shop remounts component and never leaks old accounts.
  await page.evaluate(async id=>{
    const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');
    mountChart(id);
  },b);
  await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
  await expect(page.getByText('এখনো কোনো Account নেই।',{exact:false})).toBeVisible();
  await expect(page.getByRole('table',{name:'Owner chart account list'}))
    .not.toContainText('Cash in drawer');
});
test('opening draft is exact, shop-local and never writes finance data',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let writes=0;
  const chart=[
    {id:'asset',code:'CASH-01',name:'Cash',kind:'ASSET',active:true,revision:'1'},
    {id:'liab',code:'AP-01',name:'Liability',kind:'LIABILITY',active:true,revision:'1'},
    {id:'equity',code:'CAP-01',name:'Capital',kind:'EQUITY',active:true,revision:'1'},
    {id:'inactive',code:'OLD-01',name:'Inactive',kind:'ASSET',active:false,revision:'1'}
  ];
  await page.route('**/api/**',async route=>{
    if(route.request().method()!=='GET'){writes++;return route.fulfill({status:405});}
    return route.fulfill({status:200,json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,
      accounts:route.request().url().includes(a)?chart:[]}});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const draft=region.getByRole('region',{name:'Opening Balance draft preview'});
  const sources=['RECEIVABLE_POS','RECEIVABLE_LEGACY','CASH','BANK','MOBILE','INVENTORY',
    'SUPPLIER_PAYABLE','TAX_LIABILITY','OTHER_LIABILITY','EQUITY'];
  for(let i=0;i<sources.length;i++){
    const source=sources[i];
    const select=draft.getByLabel(source+' account '+i,{exact:true});
    await expect(select).not.toContainText('Inactive');
    await select.selectOption(i<6?'asset':i<9?'liab':'equity');
    await draft.getByLabel(source+' amount '+i,{exact:true}).fill(i===2||i===9?'123.45':'0');
    await draft.getByLabel(source+' evidence '+i,{exact:true}).fill('ref-'+source);
  }
  await expect(draft.getByRole('status')).toContainText('খসড়ার গঠন সম্পূর্ণ; প্রমাণ যাচাই হয়নি');
  await expect(draft.getByRole('status')).toContainText('৳১২৩.৪৫');
  await draft.getByLabel('EQUITY amount 9',{exact:true}).fill('123.44');
  await expect(draft.getByRole('status')).toContainText('অঙ্ক অসমান অথবা অসম্পূর্ণ');
  await expect(draft.getByRole('status')).toContainText('Journal Posting: OFF');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(async id=>{
    const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');mountChart(id);
  },b);
  await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
  await page.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  await expect(page.getByLabel('CASH account 2',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('CASH amount 2',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('CASH account 2',{exact:true})).not.toContainText('CASH-01');
  expect(writes).toBe(0);
});
test('GL04K mobile first-use guide chooses next field without guessing money or posting',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const cashId='33333333-3333-4333-8333-333333333333';
 const chart=[{id:cashId,code:'CASH-01',name:'Cash',kind:'ASSET',active:true,revision:'1'}];
 let saved:any=null,writes=0;
 await page.route('**/api/**',async route=>{
   const req=route.request(),url=req.url(),shop=url.includes(a)?a:b;
   if(url.endsWith('/accounting/chart'))return route.fulfill({json:{
     mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,
     accounts:shop===a?chart:[]}});
   if(!url.endsWith('/accounting/opening-draft'))return route.fulfill({status:404});
   const response=(draft:unknown)=>({
     mode:'OPENING_DRAFT_ONLY',draft,policy:{fiscalYearStartMonth:4,revision:'2'},
     todayDhaka:'2026-12-05',fiscalStale:false,evidenceVerified:false,
     canImportOpeningBalances:false,canPostJournal:false
   });
   if(req.method()==='GET')return route.fulfill({json:response(shop===a?saved:null)});
   expect(req.method()).toBe('PUT');expect(shop).toBe(a);
   writes++;const input=req.postDataJSON();
   expect(input.lines).toEqual([{source:'CASH',accountId:cashId,accountRevision:'1',
     amountMinor:'12345',evidenceRef:'QA-CASH',side:'DEBIT'}]);
   expect(input.expectedRevision).toBe(0);
   saved={revision:'1',openingDate:'2026-04-01',fiscalPolicyRevision:'2',
     lines:input.lines,updatedAt:'2026-12-05'};
   return route.fulfill({json:response(saved)});
 });
 const region=await mount(page);
 await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
 const draft=region.getByRole('region',{name:'Opening Balance draft preview'});
 const guide=draft.getByRole('region',{name:'Opening Balance Smart Setup Guide'});
 await expect(guide).toContainText('জানা উৎস দিয়ে শুরু করুন');
 await expect(guide).toContainText('Independent source verified: NO');
 await expect(guide).toContainText('Journal Posting: OFF');
 expect(writes).toBe(0);
 await guide.getByRole('button',{name:'CASH — সংশ্লিষ্ট ফিল্ডে যান'}).click();
 await expect(draft.getByLabel('CASH account 2',{exact:true})).toBeFocused();
 await draft.getByLabel('CASH account 2',{exact:true}).selectOption(cashId);
 await expect(guide).toContainText('প্রকৃত Opening Amount লিখুন');
 await guide.getByRole('button',{name:'CASH — সংশ্লিষ্ট ফিল্ডে যান'}).click();
 await expect(draft.getByLabel('CASH amount 2',{exact:true})).toBeFocused();
 await draft.getByLabel('CASH amount 2',{exact:true}).fill('123.456');
 await expect(guide).toContainText('অঙ্কের ফরম্যাট সংশোধন করুন');
 await draft.getByLabel('CASH amount 2',{exact:true}).fill('123.45');
 await expect(guide).toContainText('দলিলের reference দিন');
 await guide.getByRole('button',{name:'CASH — সংশ্লিষ্ট ফিল্ডে যান'}).click();
 await expect(draft.getByLabel('CASH evidence 2',{exact:true})).toBeFocused();
 await draft.getByLabel('CASH evidence 2',{exact:true}).fill('QA-CASH');
 await expect(guide).toContainText('বর্তমান তথ্য খসড়া হিসেবে সংরক্ষণ করুন');
 await draft.getByRole('button',{name:'খসড়া সেভ করুন',exact:true}).click();
 await expect(draft.getByRole('status')).toContainText('খসড়া সেভ হয়েছে');
 await expect(guide).toContainText('সংরক্ষিত খসড়ার প্রমাণগুলো পর্যায়ক্রমে পরীক্ষা করুন');
 expect(writes).toBe(1);
 await draft.getByLabel('CASH amount 2',{exact:true}).fill('124.45');
 await expect(guide).toContainText('আগের Review, Fingerprint, মূল ফাইলের linkage');
 await expect(guide).toContainText('Journal Posting: OFF');
 expect(writes).toBe(1);
 await page.evaluate(async id=>{
   const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');
   mountChart(id);
 },b);
 await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
 await page.getByText('Opening Balance — Account Mapping ও খসড়া').click();
 const next=page.getByRole('region',{name:'Opening Balance Smart Setup Guide'});
 await expect(next).toContainText('আগে একটি সক্রিয় Chart of Accounts তৈরি করুন');
 await expect(next).not.toContainText('আগের Review, Fingerprint');
 expect(writes).toBe(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-
   document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('persistent opening draft reloads only the selected shop; stale or unproven save never succeeds',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const cash='33333333-3333-4333-8333-333333333333';
  const chart=[{id:cash,code:'CASH-01',name:'Cash',kind:'ASSET',active:true,revision:'1'}];
  let saved:any=null, writes=0, conflict=false, noProof=false;
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=req.url(),shop=url.includes(a)?a:b;
    if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:shop===a?chart:[]}});
    if(!url.endsWith('/accounting/opening-draft'))return route.fulfill({status:405});
    const response=(draft:unknown)=>({mode:'OPENING_DRAFT_ONLY',draft,policy:{fiscalYearStartMonth:4,revision:'2'},
      todayDhaka:'2026-12-04',fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false});
    if(req.method()==='GET')return route.fulfill({json:response(shop===a?saved:null)});
    expect(req.method()).toBe('PUT');expect(shop).toBe(a);writes++;
    const input=req.postDataJSON();
    expect(input.openingDate).toBe('2026-04-01');expect(input.fiscalPolicyRevision).toBe(2);
    if(conflict)return route.fulfill({status:409});
    if(noProof)return route.fulfill({json:response(null)});
    expect(input.expectedRevision).toBe(0);
    saved={openingDate:input.openingDate,fiscalPolicyRevision:'2',lines:input.lines,revision:'1',updatedAt:'2026-12-04'};
    return route.fulfill({json:response(saved)});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const draft=region.getByRole('region',{name:'Opening Balance draft preview'});
  await expect(draft.getByLabel('Opening Date')).toHaveValue('2026-04-01');
  await draft.getByLabel('CASH account 2',{exact:true}).selectOption(cash);
  await draft.getByLabel('CASH amount 2',{exact:true}).fill('123.45');
  await draft.getByLabel('CASH evidence 2',{exact:true}).fill('QA-CASH');
  await draft.getByRole('button',{name:'খসড়া সেভ করুন',exact:true}).click();
  await expect(draft.getByRole('status')).toContainText('খসড়া সেভ হয়েছে');
  expect(saved.lines).toEqual([{source:'CASH',accountId:cash,accountRevision:'1',amountMinor:'12345',evidenceRef:'QA-CASH',side:'DEBIT'}]);
  await draft.getByRole('button',{name:'খসড়া পরিষ্কার করুন'}).click();
  await expect(draft.getByLabel('CASH amount 2',{exact:true})).toHaveValue('');
  await draft.getByRole('button',{name:'সংরক্ষিত খসড়া লোড করুন'}).click();
  await expect(draft.getByLabel('CASH amount 2',{exact:true})).toHaveValue('123.45');
  await draft.getByLabel('CASH amount 2',{exact:true}).fill('200.00');
  conflict=true;await draft.getByRole('button',{name:'খসড়া সেভ করুন',exact:true}).click();
  await expect(draft.getByRole('status')).toContainText('revision পরিবর্তিত হয়েছে');
  await expect(draft.getByRole('status')).not.toContainText('খসড়া সেভ হয়েছে');
  conflict=false;noProof=true;await draft.getByRole('button',{name:'খসড়া সেভ করুন',exact:true}).click();
  await expect(draft.getByRole('status')).toContainText('revision proof');
  await expect(draft.getByRole('status')).not.toContainText('খসড়া সেভ হয়েছে');
  expect(writes).toBe(3);
  await page.evaluate(async id=>{const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');mountChart(id);},b);
  await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
  await page.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  await expect(page.getByLabel('CASH amount 2',{exact:true})).toHaveValue('');
  await expect(page.getByRole('button',{name:'খসড়া সেভ করুন',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('saved opening source comparison is revision-bound, read-only and hidden after local edits',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const id='33333333-3333-4333-8333-333333333333';
  const chart=[{id,code:'AR-01',name:'Receivables',kind:'ASSET',active:true,revision:'1'}];
  const lines=[{source:'RECEIVABLE_POS',accountId:id,accountRevision:'1',amountMinor:'7500',evidenceRef:'POS-QA',side:'DEBIT'}];
  const sources=['RECEIVABLE_POS','RECEIVABLE_LEGACY','CASH','BANK','MOBILE','INVENTORY','SUPPLIER_PAYABLE','TAX_LIABILITY','OTHER_LIABILITY','EQUITY'];
  let reads=0,invalid=false;
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=req.url(),shop=url.includes(a)?a:b;
    expect(req.method()).toBe('GET');
    if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:shop===a?chart:[]}});
    if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{mode:'OPENING_DRAFT_ONLY',draft:shop===a?{
      openingDate:'2026-04-01',fiscalPolicyRevision:'2',lines,revision:'7',updatedAt:'2026-12-04'}:null,
      policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-04',fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    if(url.includes('/opening-draft/reviews?'))return route.fulfill({json:{mode:'OPENING_REFERENCE_REVIEW_ONLY',draftRevision:'7',events:[],nextOffset:null,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    if(url.includes('/opening-draft/document-fingerprints?'))return route.fulfill({json:{mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',draftRevision:'7',events:[],nextOffset:null,originalFileStored:false,serverHashVerified:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    expect(shop).toBe(a);expect(url).toContain('/source-comparison?revision=7');reads++;
    return route.fulfill({json:{mode:'OPENING_SOURCE_COMPARISON_ONLY',scope:'SHOP_ONLY',openingDate:'2026-04-01',
      draftRevision:invalid?'6':'7',fiscalStale:false,cutoffAt:'2026-03-31T18:00:00.000Z',recordedInvoiceCount:'1',
      inventoryEvidence:{basis:'SHOP_GLOBAL_TRACKED_COHORT',complete:false,exactMinor:null,knownCount:null,unknownCount:null,cutoffAt:'2026-03-31T18:00:00.000Z',totalCount:'5001',scannedCount:'0',scanState:'TOO_LARGE',scanLimit:5000},
      payablesEvidence:{basis:'RECORDED_RECEIPTS_LESS_PAYMENTS_AND_AP_OFFSETS',complete:true,exactMinor:'5000',knownCount:'1',unknownCount:'0',cutoffAt:'2026-03-31T18:00:00.000Z'},
      rows:sources.map((source,i)=>({source,status:i===0?'MATCHED_RECORDED_TOTAL':source==='INVENTORY'?'SOURCE_UNKNOWN':source==='SUPPLIER_PAYABLE'?'AMOUNT_MISMATCH':'EXTERNAL_EVIDENCE_REQUIRED',
        proposedMinor:i===0?'7500':source==='SUPPLIER_PAYABLE'?'4999':null,recordedMinor:i===0?'7500':source==='SUPPLIER_PAYABLE'?'5000':null,differenceMinor:i===0?'0':source==='SUPPLIER_PAYABLE'?'-1':null})),
      preflightComplete:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const comparison=region.getByRole('region',{name:'Opening source comparison'});
  const compare=comparison.getByRole('button',{name:'উৎসের সঙ্গে মিলিয়ে দেখুন'});
  await expect(compare).toBeEnabled();await compare.click();
  await expect(comparison).toContainText('রেকর্ডভিত্তিক মোট মিলে গেছে');
  await expect(comparison).toContainText('Evidence Verified: NO');
  await expect(comparison).toContainText('Revision 7');
  await expect(comparison).toContainText('সম্পূর্ণ scan পাওয়া যায়নি');
  await expect(comparison).toContainText('স্ক্যান 0/5001');
  await expect(comparison).toContainText('নিরাপদ সীমা 5000 পণ্য');
  await expect(comparison).toContainText('পার্থক্য (পয়সা): -1');
  await expect(comparison).toContainText('শুধু রেকর্ডকৃত receipt-এর AP');
  await region.getByLabel('RECEIVABLE_POS amount 0',{exact:true}).fill('76.00');
  await expect(compare).toBeDisabled();
  await expect(comparison).not.toContainText('রেকর্ডভিত্তিক মোট মিলে গেছে');
  await region.getByRole('button',{name:'সংরক্ষিত খসড়া লোড করুন'}).click();
  await expect(compare).toBeEnabled();invalid=true;await compare.click();
  await expect(comparison.getByRole('alert')).toContainText('সঠিক প্রমাণ পাওয়া যায়নি');
  expect(reads).toBe(2);
  await page.evaluate(async id=>{const {mountChart}=await import(/* @vite-ignore */ '/browser-tests/gl-chart-harness.tsx');mountChart(id);},b);
  await page.getByText('Chart of Accounts — শুধু Account Setup (Owner)').click();
  await page.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  await expect(page.getByRole('button',{name:'উৎসের সঙ্গে মিলিয়ে দেখুন'})).toBeDisabled();
});
test('opening reference review saves exact receipt, retries same ID and hides on draft edits',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const id='33333333-3333-4333-8333-333333333333';
  const chart=[{id,code:'CASH-01',name:'Cash',kind:'ASSET',active:true,revision:'1'}];
  const lines=[{source:'CASH',accountId:id,accountRevision:'1',amountMinor:'12345',evidenceRef:'CASH-QA',side:'DEBIT'}];
  const boundary={mode:'OPENING_REFERENCE_REVIEW_ONLY',evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false};
  let event:any=null,attemptId='',writes=0;
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=req.url(),shop=url.includes(a)?a:b;
    if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:shop===a?chart:[]}});
    if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{mode:'OPENING_DRAFT_ONLY',draft:shop===a?{
      openingDate:'2026-04-01',fiscalPolicyRevision:'2',lines,revision:'7',updatedAt:'2026-12-04'}:null,
      policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-04',fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    expect(shop).toBe(a);
    if(req.method()==='GET'){
      const revision=new URL(url).searchParams.get('revision');
      if(url.includes('document-fingerprints'))return route.fulfill({json:{mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',draftRevision:revision,events:[],nextOffset:null,originalFileStored:false,serverHashVerified:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
      return route.fulfill({json:{...boundary,draftRevision:revision,events:revision==='7'&&event?[event]:[],nextOffset:null}});
    }
    expect(req.method()).toBe('POST');expect(url).toContain('/opening-draft/reviews');
    const input=req.postDataJSON();writes++;
    if(writes===1){attemptId=input.id;return route.fulfill({json:{...boundary,event:null}});}
    expect(input.id).toBe(attemptId);expect(input.draftRevision).toBe('7');expect(input.lineIndex).toBe(0);
    event={...input,line:lines[0],openingDate:'2026-04-01',fiscalPolicyRevision:'2',reviewedBy:'QA-OWNER',reviewedAt:'2026-12-04T12:00:00Z'};
    return route.fulfill({json:{...boundary,event}});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const review=region.getByRole('region',{name:'Opening reference review'});
  await review.getByLabel('Review note').fill('Reference checked');
  await review.getByRole('button',{name:'Review সংরক্ষণ করুন'}).click();
  await expect(review).toContainText('Review receipt proof পাওয়া যায়নি');
  await review.getByRole('button',{name:'একই Review পুনরায় চেষ্টা করুন'}).click();
  await expect(review).toContainText('Review history সংরক্ষিত');
  await expect(review).toContainText('QA-OWNER');
  await expect(review).toContainText('Evidence Verified: NO');
  expect(writes).toBe(2);
  await region.getByLabel('CASH amount 2',{exact:true}).fill('125.00');
  await expect(review).toHaveCount(0);
});
test('GL259 local file is hashed without uploading bytes; exact receipt retry and shop isolation at 390px',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const accountId='33333333-3333-4333-8333-333333333333';
  const chart=[{id:accountId,code:'BANK-01',name:'Opening bank',kind:'ASSET',active:true,revision:'1'}];
  const lines=[{source:'BANK',accountId,accountRevision:'1',amountMinor:'34500',evidenceRef:'BANK-REF-2026',side:'DEBIT'}];
  const content=Buffer.from('%PDF-1.4\nTEST USER DOCUMENT\n%%EOF');
  const expectedHash=createHash('sha256').update(content).digest('hex');
  const boundary={mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',originalFileStored:false,serverHashVerified:false,
    evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false};
  let receipt:any=null,count=0,firstId='',stored=false,uploads=0,downloads=0;
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=req.url(),shop=url.includes(a)?a:b;
    if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,
      noJournalPosting:true,accounts:shop===a?chart:[]}});
    if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{mode:'OPENING_DRAFT_ONLY',
      draft:shop===a?{openingDate:'2026-04-01',fiscalPolicyRevision:'2',revision:'7',lines}:null,
      policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-05',
      fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    if(url.includes('/opening-draft/reviews?'))return route.fulfill({json:{mode:'OPENING_REFERENCE_REVIEW_ONLY',
      draftRevision:'7',events:[],nextOffset:null,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    expect(url).toContain('/opening-draft/document-fingerprints');
    expect(shop).toBe(a);
    if(url.endsWith('/file')){
      if(req.method()==='PUT'){
        expect(req.headers()['content-type']).toBe('application/pdf');
        expect(req.postDataBuffer()).toEqual(content);
        uploads++;stored=true;
        return route.fulfill({json:{
          mode:'OPENING_DOCUMENT_CUSTODY_ONLY',originalFileStored:true,serverHashVerified:true,
          independentSourceVerified:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false,
          event:{id:receipt?.id,sha256:expectedHash,byteSize:String(content.length),mimeType:'application/pdf',replayed:false}
        }});
      }
      expect(req.method()).toBe('GET');downloads++;
      return route.fulfill({status:200,body:content,headers:{'content-type':'application/pdf',
        'content-disposition':'attachment; filename="synthetic.pdf"'}});
    }
    if(req.method()==='GET')return route.fulfill({json:{...boundary,draftRevision:'7',
      events:receipt?[{...receipt,originalStored:stored}]:[],nextOffset:null}});
    expect(req.method()).toBe('POST');
    expect(req.headers()['content-type']).toContain('application/json');
    const body=req.postDataJSON();count++;
    expect(Object.keys(body).sort()).toEqual(['byteSize','draftRevision','id','lineIndex','mimeType','sha256']);
    expect(body.sha256).toBe(expectedHash);
    expect(body.byteSize).toBe(content.length);
    expect(body.mimeType).toBe('application/pdf');
    expect(body.draftRevision).toBe('7');expect(body.lineIndex).toBe(0);
    if(count===1){firstId=body.id;return route.fulfill({json:{...boundary,event:null}});}
    expect(body.id).toBe(firstId);
    receipt={...body,byteSize:String(body.byteSize),line:lines[0],openingDate:'2026-04-01',
      fiscalRevision:'2',recordedBy:'QA-OWNER',recordedAt:'2026-12-05T04:00:00Z'};
    return route.fulfill({json:{...boundary,event:receipt}});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const panel=region.getByRole('region',{name:'External opening document fingerprints'});
  await panel.getByLabel('Choose local evidence document').setInputFiles({name:'private-bank.pdf',mimeType:'application/pdf',buffer:content});
  await panel.getByRole('button',{name:'Fingerprint সংরক্ষণ করুন'}).click();
  await expect(panel).toContainText('server proof পাওয়া যায়নি');
  await panel.getByRole('button',{name:'একই Fingerprint পুনরায় চেষ্টা করুন'}).click();
  await expect(panel).toContainText('শুধু file fingerprint সংরক্ষিত');
  await expect(panel).toContainText(expectedHash);
  await expect(panel).not.toContainText('private-bank.pdf'); // No filename retained in history.
  await panel.getByLabel('Choose local evidence document').setInputFiles({name:'again.pdf',mimeType:'application/pdf',buffer:content});
  await panel.getByRole('button',{name:'নিজের ফাইলের Hash মিলিয়ে দেখুন'}).click();
  await expect(panel).toContainText('LOCAL MATCH');
  await panel.getByLabel('Choose local evidence document').setInputFiles({name:'changed.pdf',mimeType:'application/pdf',buffer:Buffer.from('not-the-same-pdf')});
  await panel.getByRole('button',{name:'নিজের ফাইলের Hash মিলিয়ে দেখুন'}).click();
  await expect(panel).toContainText('LOCAL MISMATCH');
  await panel.getByRole('button',{name:'নির্বাচিত মূল ফাইল সংরক্ষণ করুন'}).click();
  await expect(panel).toContainText('ফাইলের ধরন বা আকার পুরোনো fingerprint-এর সঙ্গে মেলেনি');
  expect(uploads).toBe(0);
  await panel.getByLabel('Choose local evidence document').setInputFiles({
    name:'correct.pdf',mimeType:'application/pdf',buffer:content});
  await panel.getByRole('button',{name:'নির্বাচিত মূল ফাইল সংরক্ষণ করুন'}).click();
  await expect(panel).toContainText('মূল দলিলের bytes সার্ভারে সংরক্ষিত');
  await expect(panel).toContainText('SERVER STORED');
  expect(uploads).toBe(1);
  const downloadPromise=page.waitForEvent('download');
  await panel.getByRole('button',{name:'সংরক্ষিত মূল ফাইল ডাউনলোড'}).click();
  const downloaded=await downloadPromise;
  expect(downloaded.suggestedFilename()).toMatch(/^opening-document-.*\.pdf$/);
  await expect(panel).toContainText('ডাউনলোডের SHA-256 মিলেছে');
  expect(downloads).toBe(1);
  expect(count).toBe(2);
  await region.getByLabel('BANK amount 3',{exact:true}).fill('346.00');
  await expect(panel).toHaveCount(0);
});
test('GL04H mobile evidence audit rejects forged source and lists byte integrity without approval',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const accountId='33333333-3333-4333-8333-333333333333';
  const lines=[{source:'BANK',accountId,accountRevision:'1',amountMinor:'34500',evidenceRef:'BANK-REF-2026',side:'DEBIT'}];
  let requests=0,writes=0;
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=req.url();
    if(req.method()!=='GET')writes++;
    if(url.endsWith('/accounting/chart'))return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,
      noJournalPosting:true,accounts:[{id:accountId,code:'BANK-01',name:'Bank',kind:'ASSET',active:true,revision:'1'}]}});
    if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{mode:'OPENING_DRAFT_ONLY',
      draft:{openingDate:'2026-04-01',fiscalPolicyRevision:'2',revision:'7',lines},
      policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-05',
      fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    if(url.includes('/opening-draft/reviews?'))return route.fulfill({json:{mode:'OPENING_REFERENCE_REVIEW_ONLY',
      draftRevision:'7',events:[],nextOffset:null,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    if(url.includes('/opening-draft/document-fingerprints?'))return route.fulfill({json:{mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',
      draftRevision:'7',events:[],nextOffset:null,originalFileStored:false,serverHashVerified:false,
      evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
    expect(url).toContain('/opening-draft/evidence-audit?revision=7');requests++;
    const row={lineIndex:0,line:requests===1?{...lines[0],amountMinor:'999'}:lines[0],
      fingerprintCount:'1',custodyCount:'1',bytesIntegrityCount:'1',bytesFailedCount:'0',
      latestReviewDecision:'REFERENCE_REVIEWED',latestReviewAt:'2026-12-05T04:00:00Z',
      status:'LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED'};
    return route.fulfill({json:{mode:'OPENING_EVIDENCE_INTEGRITY_ONLY',scope:'CURRENT_SAVED_REVISION',
      draftRevision:'7',rows:[row],totalLines:1,referenceLines:1,verifiedByteLines:1,fullyStoredLines:1,attentionLines:0,
      sourceAmountsIndependentlyVerified:false,thirdPartyAuthenticityVerified:false,
      evidenceVerified:false,openingSourceEligible:false,canImportOpeningBalances:false,canPostJournal:false}});
  });
  const region=await mount(page);
  await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
  const audit=region.getByRole('region',{name:'Opening evidence integrity audit'});
  await expect(audit).toContainText('GL-04H');
  await audit.getByRole('button',{name:'দলিল ও প্রমাণের অবস্থা যাচাই'}).click();
  await expect(audit).toContainText('server proof মেলেনি');
  await audit.getByRole('button',{name:'দলিল ও প্রমাণের অবস্থা যাচাই'}).click();
  await expect(audit).toContainText('মূল ফাইলের bytes অক্ষত; বাহ্যিক সত্যতা অযাচাইকৃত');
  await expect(audit).toContainText('Independent source confirmation: NO');
  await expect(audit).toContainText('Journal Posting: OFF');
  expect(requests).toBe(2);expect(writes).toBe(0);
  await region.getByLabel('BANK amount 3',{exact:true}).fill('346.00');
  await expect(audit).toHaveCount(0);
});
test('GL04I Owner-only document amount declaration is explicit, retry-safe and nonposting at 390px',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const accountId='33333333-3333-4333-8333-333333333333';
 const documentId='44444444-4444-4444-8444-444444444444';
 const draftLine={source:'BANK',accountId,accountRevision:'1',amountMinor:'34500',
   evidenceRef:'BANK-QA-REF',side:'DEBIT'};
 const docHash=createHash('sha256').update('synthetic-fixture').digest('hex');
 const boundary={mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY',ownerAttestationOnly:true,
   independentBankOrSupplierVerified:false,sourceAmountsIndependentlyVerified:false,
   evidenceVerified:false,sourceEligibleForPosting:false,canImportOpeningBalances:false,canPostJournal:false};
 let latest:any=null,attempts=0,posted:any[]=[];
 await page.route('**/api/**',async route=>{
   const req=route.request(),url=req.url();
   if(url.endsWith('/accounting/chart'))return route.fulfill({json:{
     mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,
     accounts:[{id:accountId,code:'BANK-01',name:'Bank',kind:'ASSET',active:true,revision:'1'}]}});
   if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{
     mode:'OPENING_DRAFT_ONLY',draft:{openingDate:'2026-04-01',
       fiscalPolicyRevision:'2',revision:'7',lines:[draftLine]},
     policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-05',
     fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/opening-draft/reviews?'))return route.fulfill({json:{
     mode:'OPENING_REFERENCE_REVIEW_ONLY',draftRevision:'7',events:[],nextOffset:null,
     evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/opening-draft/document-fingerprints?'))return route.fulfill({json:{
     mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',draftRevision:'7',events:[],nextOffset:null,
     originalFileStored:false,serverHashVerified:false,evidenceVerified:false,
     canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/owner-source-assertions/documents?')){
     return route.fulfill({json:{...boundary,draftRevision:'7',lineIndex:0,
       originalDocuments:[{id:documentId,sha256:docHash,byteSize:'17',
         mimeType:'application/pdf',recordedAt:'2026-12-05T04:00:00Z'}]}});
   }
   if(url.includes('/owner-source-assertions/history?'))return route.fulfill({json:{
     ...boundary,draftRevision:'7',lineIndex:0,events:latest?[latest]:[],nextOffset:null}});
   if(url.includes('/owner-source-assertions?'))return route.fulfill({json:{
     ...boundary,draftRevision:'7',latest:latest?[latest]:[]}});
   if(url.endsWith('/owner-source-assertions')&&req.method()==='POST'){
     attempts++;const body=req.postDataJSON();posted.push(body);
     expect(body.draftRevision).toBe('7');
     expect(body.lineIndex).toBe(0);
     expect(body.amountMinor).toBe('34500');
     expect(body.sourceCutoffDate).toBe('2026-03-31');
     expect(body.documentId).toBe(documentId);
     expect(Object.keys(body).sort()).toEqual(['amountMinor','decision','documentId','draftRevision',
       'id','lineIndex','note','sourceCutoffDate']);
     if(attempts===1)return route.fulfill({json:{...boundary,event:null}});
     latest={...body,openingDate:'2026-04-01',fiscalRevision:'2',
       line:draftLine,recordedBy:'QA-OWNER',recordedAt:'2026-12-05T04:02:00Z'};
     return route.fulfill({json:{...boundary,event:latest}});
   }
   return route.fulfill({status:404,json:{code:'UNEXPECTED_TEST_URL'}});
 });
 const region=await mount(page);
 await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
 const panel=region.getByRole('region',{name:'Owner source amount confirmation'});
 await expect(panel).toContainText('Owner-confirmed');
 await expect(panel).toContainText('Source posting eligibility: NO');
 expect(posted).toHaveLength(0);
 await panel.getByRole('button',{name:'মূল দলিল ও Owner history লোড করুন'}).click();
 await expect(panel.getByLabel('Owner original document')).toContainText(docHash.slice(0,12));
 await panel.getByLabel('Owner original document').selectOption(documentId);
 await panel.getByLabel('Owner source note').fill('QA checked amount in original');
 await panel.getByLabel('Owner document acknowledgement').check();
 await panel.getByRole('button',{name:'Owner-এর সিদ্ধান্ত সংরক্ষণ করুন'}).click();
 await expect(panel).toContainText('server receipt অনির্ভরযোগ্য');
 await panel.getByRole('button',{name:'একই Owner receipt পুনরায় চেষ্টা করুন'}).click();
 await expect(panel).toContainText('Owner-এর নিজস্ব নিশ্চিতকরণ সংরক্ষিত');
 await expect(panel).toContainText('OWNER CONFIRMED ONLY (external unverified)');
 expect(attempts).toBe(2);
 expect(posted[0].id).toBe(posted[1].id);
 await panel.getByLabel('Owner confirmation decision').selectOption('OWNER_WITHDRAWN');
 await panel.getByLabel('Owner source note').fill('QA withdraw owner declaration');
 await panel.getByLabel('Owner document acknowledgement').check();
 await panel.getByRole('button',{name:'Owner-এর সিদ্ধান্ত সংরক্ষণ করুন'}).click();
 await expect(panel).toContainText('OWNER WITHDRAWN');
 expect(attempts).toBe(3);
 expect(posted[2].id).not.toBe(posted[1].id);
 await region.getByLabel('BANK amount 3',{exact:true}).fill('346.00');
 await expect(panel).toHaveCount(0);
});
test('GL04J combines Owner, original integrity, and POS source without fabricated verification at 390px',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const accountId='33333333-3333-4333-8333-333333333333';
 const lines=[
  {source:'BANK',accountId,accountRevision:'1',amountMinor:'34500',evidenceRef:'BANK-QA',side:'DEBIT'},
  {source:'RECEIVABLE_POS',accountId,accountRevision:'1',amountMinor:'400',evidenceRef:'AR-QA',side:'DEBIT'}
 ];
 let auditCalls=0,writes=0,sourceReads=0;
 const match=(source:string)=>source==='RECEIVABLE_POS'?'MATCHED_RECORDED_TOTAL':
  source==='INVENTORY'||source==='SUPPLIER_PAYABLE'?'SOURCE_UNKNOWN':'EXTERNAL_EVIDENCE_REQUIRED';
 await page.route('**/api/**',async route=>{
   const req=route.request(),url=req.url();
   if(req.method()!=='GET')writes++;
   if(url.endsWith('/accounting/chart'))return route.fulfill({json:{
     mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,
     accounts:[{id:accountId,code:'BANK-01',name:'Bank',kind:'ASSET',active:true,revision:'1'}]}});
   if(url.endsWith('/accounting/opening-draft'))return route.fulfill({json:{
     mode:'OPENING_DRAFT_ONLY',draft:{openingDate:'2020-04-01',
       fiscalPolicyRevision:'2',revision:'7',lines},
     policy:{fiscalYearStartMonth:4,revision:'2'},todayDhaka:'2026-12-05',
     fiscalStale:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/opening-draft/reviews?'))return route.fulfill({json:{
     mode:'OPENING_REFERENCE_REVIEW_ONLY',draftRevision:'7',events:[],nextOffset:null,
     evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/opening-draft/document-fingerprints?'))return route.fulfill({json:{
     mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY',draftRevision:'7',events:[],nextOffset:null,
     originalFileStored:false,serverHashVerified:false,evidenceVerified:false,
     canImportOpeningBalances:false,canPostJournal:false}});
   if(url.includes('/opening-draft/source-comparison?')){
     sourceReads++;
     return route.fulfill({json:{mode:'OPENING_SOURCE_COMPARISON_ONLY',
       openingDate:'2020-04-01',draftRevision:'7',scope:'SHOP_ONLY',fiscalStale:false,
       cutoffAt:null,recordedInvoiceCount:null,inventoryEvidence:null,payablesEvidence:null,
       preflightComplete:false,evidenceVerified:false,canImportOpeningBalances:false,canPostJournal:false,
       rows:openingSources.map(s=>({source:s,status:match(s),
         proposedMinor:s==='RECEIVABLE_POS'?'400':null,
         recordedMinor:s==='RECEIVABLE_POS'?'400':null,
         differenceMinor:s==='RECEIVABLE_POS'?'0':null}))}});
   }
   if(url.includes('/opening-draft/evidence-audit?')){
     auditCalls++;
     return route.fulfill({json:{mode:'OPENING_EVIDENCE_INTEGRITY_ONLY',
       scope:'CURRENT_SAVED_REVISION',draftRevision:'7',totalLines:2,
       referenceLines:1,verifiedByteLines:1,fullyStoredLines:1,attentionLines:1,
       sourceAmountsIndependentlyVerified:false,thirdPartyAuthenticityVerified:false,
       evidenceVerified:false,openingSourceEligible:false,canImportOpeningBalances:false,canPostJournal:false,
       rows:[
         {lineIndex:0,line:auditCalls===1?{...lines[0],amountMinor:'999'}:lines[0],
          fingerprintCount:'1',custodyCount:'1',bytesIntegrityCount:'1',bytesFailedCount:'0',
          latestReviewDecision:'REFERENCE_REVIEWED',latestReviewAt:null,
          status:'LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED'},
         {lineIndex:1,line:lines[1],fingerprintCount:'0',custodyCount:'0',
          bytesIntegrityCount:'0',bytesFailedCount:'0',latestReviewDecision:null,latestReviewAt:null,
          status:'REFERENCE_MISSING'}]}});
   }
   if(url.includes('/owner-source-assertions?')){
     return route.fulfill({json:{mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY',draftRevision:'7',
       ownerAttestationOnly:true,independentBankOrSupplierVerified:false,
       sourceAmountsIndependentlyVerified:false,evidenceVerified:false,
       sourceEligibleForPosting:false,canImportOpeningBalances:false,canPostJournal:false,
       latest:[{draftRevision:'7',openingDate:'2020-04-01',fiscalRevision:'2',
         lineIndex:0,line:lines[0],documentId:'44444444-4444-4444-8444-444444444444',
         amountMinor:'34500',sourceCutoffDate:'2020-03-31',decision:'OWNER_CONFIRMED'}]}});
   }
   return route.fulfill({status:404,json:{code:'UNEXPECTED_TEST_URL'}});
 });
 const region=await mount(page);
 await region.getByText('Opening Balance — Account Mapping ও খসড়া').click();
 const panel=region.getByRole('region',{name:'Consolidated opening evidence gaps'});
 await expect(panel).toContainText('GL-04J');
 await panel.getByRole('button',{name:'সব উৎস ও দলিলের ঘাটতি একসঙ্গে দেখুন'}).click();
 await expect(panel).toContainText('G17_READINESS_AUDIT_UNTRUSTED');
 await panel.getByRole('button',{name:'সব উৎস ও দলিলের ঘাটতি একসঙ্গে দেখুন'}).click();
 await expect(panel).toContainText('মূল bytes অক্ষত 1');
 await expect(panel).toContainText('Owner নিজে নিশ্চিত করেছেন 1');
 await expect(panel).toContainText('স্থানীয় যাচাইয়ে আরও তথ্য প্রয়োজন 1');
 await expect(panel).toContainText('Owner নিজে নিশ্চিত করেছেন (স্বাধীন উৎসের যাচাই নয়)');
 await expect(panel).toContainText('রেকর্ডভিত্তিক উৎস-গ্রুপের মোট মিলে গেছে (প্রতি লাইনের প্রমাণ নয়)');
 await expect(panel).toContainText('Independent source verified: NO');
 await expect(panel).toContainText('Journal Posting: OFF');
 expect(auditCalls).toBe(2);expect(sourceReads).toBe(2);expect(writes).toBe(0);
 await region.getByLabel('BANK amount 3',{exact:true}).fill('346.00');
 await expect(panel).toHaveCount(0);
});
test('invalid account code cannot submit, 409 conflict does not fabricate a successful save',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let writes=0;
  await page.route('**/api/**',async route=>{
    if(route.request().method()==='GET')
      return route.fulfill({status:200,json:{mode:'CHART_CONFIG_ONLY',noBalance:true,
        noJournalPosting:true,accounts:[]}});
    writes++;
    return route.fulfill({status:409,json:{code:'G17_STALE_ACCOUNT'}});
  });
  const region=await mount(page);
  await region.getByLabel('GL account code').fill('=bad');
  await region.getByLabel('GL account name').fill('Gross Revenue');
  await expect(region.getByRole('button',{name:'Account Save'})).toBeDisabled();
  await region.getByLabel('GL account code').fill('SALES-001');
  await region.getByRole('button',{name:'Account Save'}).click();
  await expect(region.getByRole('alert')).toContainText('revision');
  await expect(region.getByRole('table',{name:'Owner chart account list'}))
    .not.toContainText('SALES-001');
  expect(writes).toBe(1);
});


test('GL05AX Supplier AP Liability mapping remains read-only and compact on 1280px',async({page})=>{
 await page.setViewportSize({width:1280,height:900});
 const apAccount={id:'ap-liability',code:'AP-100',name:'Supplier Payable Liability',kind:'LIABILITY',active:true,revision:'1'};
 const asset={id:'asset',code:'STOCK-100',name:'Stock Asset',kind:'ASSET',active:true,revision:'1'};
 const chart=[apAccount,asset];
 let stored:any=null,putCount=0;
 await page.route('**/api/**',route=>{
  const req=route.request(),url=req.url();
  if(url.endsWith('/accounting/chart'))
   return route.fulfill({json:{mode:'CHART_CONFIG_ONLY',noBalance:true,noJournalPosting:true,accounts:chart}});
  if(!url.endsWith('/accounting/all-account-mapping'))
   return route.fulfill({status:404});
  if(req.method()==='GET')
   return route.fulfill({json:{mode:'PAYMENT_MAPPING_CONFIG_ONLY',canPostJournal:false,
    settlementVerified:false,staleSlots:[],mapping:stored}});
  putCount++;
  const body=req.postDataJSON();
  if(putCount===1)expect(body.slots).toEqual({SUPPLIER_AP_PAYABLE:{accountId:'ap-liability',accountRevision:'1'}});
  else expect(body.slots).toEqual({SUPPLIER_AP_PAYABLE:null});
  const normalized={...body.slots};
  if(normalized.SUPPLIER_AP_PAYABLE===null)delete normalized.SUPPLIER_AP_PAYABLE;
  stored={requestId:body.requestId,revision:String(body.expectedRevision+1),slots:normalized};
  return route.fulfill({json:{mode:'PAYMENT_MAPPING_CONFIG_ONLY',canPostJournal:false,
   settlementVerified:false,staleSlots:[],mapping:stored}});
 });
 const region=await mount(page);
 await region.getByText('Payment, Sales, Inventory & Supplier AP Account Mapping — Settings').click();
 const panel=region.getByRole('region',{name:'Payment Account Mapping settings'});
 const selector=panel.getByLabel('Payment mapping SUPPLIER_AP_PAYABLE',{exact:true});
 await expect(selector.locator('option[value="asset"]')).toHaveCount(0);
 await selector.selectOption('ap-liability');
 await expect(panel).toContainText('Journal Posting: OFF');
 await expect(panel).toContainText('Supplier AP আলাদা Liability account');
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('কোনো Journal বা Balance তৈরি হয়নি');
 expect(putCount).toBe(1);
 await panel.getByRole('button',{name:'Reload Mapping'}).click();
 await expect(selector).toHaveValue('ap-liability');
 await panel.getByRole('button',{name:'Clear mapping'}).click();
 await panel.getByRole('button',{name:'Mapping Save',exact:true}).click();
 await expect(selector).toHaveValue('');
 expect(putCount).toBe(2);
 await panel.getByRole('button',{name:'Reload Mapping'}).click();
 await expect(selector).toHaveValue('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-
  document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await expect(page.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
});
