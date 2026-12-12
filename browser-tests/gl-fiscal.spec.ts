import {test,expect,type Page} from '@playwright/test';
const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const flags={canOpenPeriod:false,canClosePeriod:false,
  canPostJournal:false,financeReportsChanged:false};
async function mount(page:Page,shop=a){
  await page.goto('/browser-tests/gl-chart-harness.html');
  await page.evaluate(async id=>{
    const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
    mountFiscal(id);
  },shop);
  await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
  return page.getByRole('region',{name:'Owner fiscal calendar configuration'});
}
test('390px fiscal calendar config saves by canonical version only, no financial writer, cross-shop isolation',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  type Policy={fiscalYearStartMonth:number;timezone:'Asia/Dhaka';cadence:'MONTHLY';revision:string};
  const rows:Record<string,Policy|null>={[a]:null,[b]:null};
  const writes:string[]=[];
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    const match=url.pathname.match(/^\/api\/shops\/([0-9a-f-]+)\/accounting\/fiscal-calendar$/);
    if(!match)return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
    const shop=match[1];
    if(request.method()==='GET')return route.fulfill({status:200,
      json:{mode:'FISCAL_CONFIG_ONLY',configured:Boolean(rows[shop]),
        policy:rows[shop],todayDhaka:'2026-12-04',...flags}});
    writes.push(request.method()+' '+url.pathname);
    expect(request.method()).toBe('PUT');
    const body=request.postDataJSON() as{fiscalYearStartMonth:number;expectedRevision:number};
    expect(Object.keys(body).sort()).toEqual(['expectedRevision','fiscalYearStartMonth']);
    if(Number(rows[shop]?.revision??'0')!==body.expectedRevision)
      return route.fulfill({status:409,json:{code:'G17_STALE_REVISION'}});
    rows[shop]={fiscalYearStartMonth:body.fiscalYearStartMonth,
      revision:String(body.expectedRevision+1),timezone:'Asia/Dhaka',cadence:'MONTHLY'};
    return route.fulfill({status:200,json:{mode:'FISCAL_CONFIG_ONLY',
      configured:true,policy:rows[shop],...flags}});
  });
  const region=await mount(page);
  await expect(region.getByText('এখনো কনফিগার করা হয়নি।',{exact:false})).toBeVisible();
  await region.getByLabel('Fiscal year start month').selectOption('7');
  await expect(region.getByLabel('Advisory fiscal date preview')).toContainText('2026-07-01');
  await expect(region.getByLabel('Advisory fiscal date preview')).toContainText('2027-06-30');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('status')).toContainText('configuration সেভ হয়েছে');
  await expect(region.getByText('Configured · Revision 1',{exact:false})).toBeVisible();
  await region.getByLabel('Fiscal year start month').selectOption('4');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByText('Configured · Revision 2',{exact:false})).toBeVisible();
  expect(rows[a]?.revision).toBe('2');
  expect(writes).toHaveLength(2);
  expect(writes.every(s=>s.includes('/accounting/fiscal-calendar'))).toBe(true);
  await expect(region).toContainText('Journal Posting: এখনও সংযুক্ত নয়');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
  await page.evaluate(async shop=>{
    const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
    mountFiscal(shop);
  },b);
  await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
  await expect(page.getByText('এখনো কনফিগার করা হয়নি।',{exact:false})).toBeVisible();
});
test('Owner period Open/Close retry, immutable audit and mobile shop isolation',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const rows:Record<string,any[]>={[a]:[],[b]:[]};const events:Record<string,any[]>={[a]:[],[b]:[]};
 const savedRequests:any[]=[];let first=true;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  const shop=url.pathname.split('/')[3];if(!rows[shop])return route.fulfill({status:404});
  if(url.pathname.endsWith('/accounting/fiscal-calendar')){
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:true,todayDhaka:'2026-12-05',
     policy:{fiscalYearStartMonth:1,revision:'1',timezone:'Asia/Dhaka',cadence:'MONTHLY'},...flags}});
  }
  if(url.pathname.endsWith('/accounting/periods')&&req.method()==='GET'){
   return route.fulfill({json:{mode:'PERIOD_CONTROL',periods:rows[shop],todayDhaka:'2026-12-05',
     nextBefore:null,canPostJournal:false}});
  }
  if(url.pathname.includes('/events'))return route.fulfill({json:{mode:'PERIOD_AUDIT_ONLY',events:events[shop]}});
  if(url.pathname.endsWith('/accounting/periods')&&req.method()==='PUT'){
   const body=req.postDataJSON();savedRequests.push(body);
   let record=rows[shop].find(p=>p.periodStart===body.periodStart);
   if(record&&record.lastRequestId===body.requestId){
    if(record.status!==body.status||record.revision!==String(body.expectedRevision+1))
      return route.fulfill({status:409,json:{code:'CONFLICT'}});
   }else{
    if(Number(record?.revision??'0')!==body.expectedRevision)
     return route.fulfill({status:409,json:{code:'STALE'}});
    record={periodStart:body.periodStart,status:body.status,
     revision:String(body.expectedRevision+1),lastRequestId:body.requestId,changedAt:'2026-12-05T00:00:00Z'};
    rows[shop]=[record];events[shop].unshift({...record,reason:body.reason,requestId:body.requestId});
   }
   if(first){first=false;return route.fulfill({json:{mode:'PERIOD_CONTROL',
     period:{...record,revision:'99'},canPostJournal:false}});}
   return route.fulfill({json:{mode:'PERIOD_CONTROL',period:record,canPostJournal:false}});
  }
  return route.fulfill({status:404});
 });
 const outer=await mount(page);
 await outer.getByText('Accounting Period — Open / Close (Owner)').click();
 const region=outer.getByRole('region',{name:'Accounting period control'});
 await expect(region.getByLabel('Accounting period month')).toHaveValue('2026-12');
 await region.getByLabel('Accounting period reason').fill('Open December ledger for QA');
 await region.getByRole('button',{name:'Open Accounting Period'}).click();
 await expect(region.getByRole('alert')).toContainText('সুনির্দিষ্ট প্রমাণ');
 await region.getByRole('button',{name:'Open Accounting Period'}).click();
 await expect(region.getByRole('status')).toContainText('খোলা হয়েছে');
 expect(savedRequests[0]).toEqual(savedRequests[1]);
 await region.getByLabel('Accounting period reason').fill('Close December after review');
 await region.getByRole('button',{name:'Close Accounting Period'}).click();
 await expect(region.getByRole('status')).toContainText('বন্ধ হয়েছে');
 await region.getByRole('button',{name:'Audit History'}).click();
 await expect(region.getByRole('table',{name:'Period audit history'})).toContainText('Close December after review');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Accounting Period — Open / Close (Owner)').click();
 await expect(page.getByRole('region',{name:'Accounting period control'})).toContainText('Period এখনো তৈরি হয়নি');
 expect(rows[b]).toHaveLength(0);
});
test('390px Owner posted-journal report is bounded, exact and never claims source coverage',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const journalCalls:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname.endsWith('/accounting/fiscal-calendar')){
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:true,
    policy:{fiscalYearStartMonth:4,timezone:'Asia/Dhaka',cadence:'MONTHLY',revision:'1'},
    todayDhaka:'2026-12-05',...flags}});
  }
  if(url.pathname.endsWith('/accounting/journal-reports')){
   journalCalls.push(url.search);
   const second=url.searchParams.has('beforeDay');
   return route.fulfill({json:{
    mode:'JOURNAL_POSTED_ONLY',from:'2026-12-01',to:'2026-12-05',accountCount:2,
    trialBalance:{accounts:[
     {accountId:'a',accountCode:'ASSET',accountName:'Receivable',accountKind:'ASSET',
       trialDebitMinor:'9007199254740993',trialCreditMinor:'0',balanceMinor:'9007199254740993'},
     {accountId:'b',accountCode:'REV',accountName:'Revenue',accountKind:'REVENUE',
       trialDebitMinor:'0',trialCreditMinor:'9007199254740993',balanceMinor:'-9007199254740993'}],
      debitMinor:'9007199254740993',creditMinor:'9007199254740993',balanced:true},
    profitLoss:{revenueMinor:'9007199254740993',expenseMinor:'0',netMinor:'9007199254740993'},
    balanceSheet:{assetsMinor:'9007199254740993',liabilitiesMinor:'0',equityMinor:'0',
      unclosedLifetimeProfitMinor:'9007199254740993',differenceMinor:'0',balances:true},
    entries:[{journalId:second?'22222222-2222-4222-8222-222222222222':'11111111-1111-4111-8111-111111111111',
      effectiveDay:second?'2026-12-01':'2026-12-05',sourceKind:'INVOICE_ISSUED',
      sourceId:second?'second':'first',debitMinor:'9007199254740993',creditMinor:'9007199254740993',
      receiptDigest:'a'.repeat(64),lines:[]}],
    nextCursor:second?null:{beforeDay:'2026-12-05',beforeId:'11111111-1111-4111-8111-111111111111'},
    journalOnly:true,sourceCoverageVerified:false,openingEvidenceVerified:false,
    statementsCertified:false,canPostJournal:false
   }});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const region=await mount(page);
 await region.getByText('General Ledger, Trial Balance ও Statement Preview').click();
 const panel=region.getByRole('region',{name:'Posted journal reports'});
 await expect(panel).toContainText('পূর্ণ/অডিটেড');
 await panel.getByRole('button',{name:'Load Posted Journal'}).click();
 await expect(panel.getByRole('table',{name:'Journal-only trial balance'})).toContainText('৳90,071,992,547,409.93');
 await expect(panel).toContainText('Unverified source coverage / opening balances');
 await expect(panel.getByLabel('Journal-only profit and loss')).toContainText('Journal-only P&L');
 await expect(panel.getByLabel('Journal-only balance sheet')).toContainText('Journal-only Balance Sheet');
 await expect(panel.getByRole('table',{name:'Immutable journal entries'})).toContainText('first');
 await panel.getByRole('button',{name:'More journal entries'}).click();
 await expect(panel.getByRole('table',{name:'Immutable journal entries'})).toContainText('second');
 expect(journalCalls).toHaveLength(2);
 expect(journalCalls[0]).not.toContain('beforeDay');
 expect(journalCalls[1]).toContain('beforeDay=2026-12-05');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('GL05K mobile Owner original COGS proof is read-only and shop isolated',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const invoice='33333333-3333-4333-8333-333333333333';
 const requests:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  const shop=url.pathname.split('/')[3];
  if(url.pathname.endsWith('/accounting/fiscal-calendar')){
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:true,todayDhaka:'2026-12-05',
     policy:{fiscalYearStartMonth:1,revision:'1',timezone:'Asia/Dhaka',cadence:'MONTHLY'},...flags}});
  }
  if(url.pathname.endsWith('/accounting/cogs-source/'+invoice)){
    requests.push(req.method()+' '+url.pathname);
    expect(req.method()).toBe('GET');
    return route.fulfill({json:{mode:'COGS_SOURCE_ADMISSION_ONLY',
      invoiceId:invoice,status:shop===a?'SOURCE_VERIFIED':'BLOCKED',
      sourceCostMinor:shop===a?'12345':null,lineCount:shop===a?1:0,
      eventCount:shop===a?1:0,blockers:shop===a?[]:['INVOICE_LIFECYCLE_OR_CORRECTION_UNSUPPORTED','SALE_EVENTS_INCOMPLETE'],
      invoiceJournalConfirmed:false,canPostJournal:false,
      inventoryLedgerReconciled:false,returnsCovered:false}});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const parent=await mount(page);
 await parent.getByText('Inventory COGS — Original Source Check').click();
 const region=parent.getByRole('region',{name:'Original COGS source check'});
 await expect(region.getByRole('button',{name:'Verify Original COGS Source'})).toBeDisabled();
 await region.getByLabel('COGS invoice ID').fill(invoice);
 await region.getByRole('button',{name:'Verify Original COGS Source'}).click();
 await expect(region.getByRole('status')).toContainText('Original source evidence মিলেছে');
 await expect(region.getByLabel('COGS proof result')).toContainText('৳123.45');
 await expect(region.getByLabel('COGS proof result')).toContainText('Journal Posting: OFF');
 await expect(region).toContainText('শূন্য Cost বসানো হবে না');
 await expect(region).not.toContainText('Journal Posting: ON');
 expect(requests).toHaveLength(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async shop=>{
   const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
   mountFiscal(shop);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Inventory COGS — Original Source Check').click();
 const other=page.getByRole('region',{name:'Original COGS source check'});
 await expect(other.getByLabel('COGS invoice ID')).toHaveValue('');
 await other.getByLabel('COGS invoice ID').fill(invoice);
 await other.getByRole('button',{name:'Verify Original COGS Source'}).click();
 await expect(other.getByRole('status')).toContainText('Original source evidence অসম্পূর্ণ');
 await expect(other.getByLabel('COGS proof result')).toContainText('SALE_EVENTS_INCOMPLETE');
 await expect(other.getByLabel('COGS proof result')).not.toContainText('৳123.45');
 expect(requests).toHaveLength(2);
});
test('GL05M 390px Owner COGS Journal reconciliation shows limited booked proof and never posts',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const invoice='33333333-3333-4333-8333-333333333333';
 const journal='44444444-4444-4444-8444-444444444444';
 const reads:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),shop=url.pathname.split('/')[3];
  if(url.pathname.endsWith('/accounting/fiscal-calendar')){
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:true,
    policy:{fiscalYearStartMonth:1,revision:'1',timezone:'Asia/Dhaka',cadence:'MONTHLY'},
    todayDhaka:'2026-12-05',...flags}});
  }
  if(url.pathname.endsWith('/accounting/cogs-reconciliation/'+invoice)){
   reads.push(req.method()+' '+shop);
   expect(req.method()).toBe('GET');
   return route.fulfill({json:{
    mode:'COGS_JOURNAL_RECONCILIATION_ONLY',
    status:shop===a?'POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED':'SOURCE_UNVERIFIED',
    source:{mode:'COGS_SOURCE_ADMISSION_ONLY',
     status:shop===a?'SOURCE_VERIFIED':'BLOCKED',
     invoiceId:invoice,sourceCostMinor:shop===a?'12345':null,
     lineCount:shop===a?1:0,eventCount:shop===a?1:0,
     blockers:shop===a?[]:['SALE_EVENTS_INCOMPLETE'],canPostJournal:false},
    originalInvoiceAudited:shop===a,bookedAmountAndAuditMatch:shop===a,
    journal:shop===a?{journalId:journal,effectiveDay:'2026-12-05',
     amountMinor:'12345',receiptDigest:'a'.repeat(64)}:null,
    originalJournalDigestRecomputed:shop===a,inventoryAssetBalanceReconciled:false,
     originalInvoiceDigestRecomputed:shop===a,originalInvoiceDigestMatches:shop===a,
     cogsSourceDigestRecomputed:shop===a,cogsSourceDigestMatches:shop===a,
     originalInvoiceSourceReplayed:shop===a,
    returnsCovered:false,financialStatementsCertified:false,canPostJournal:false}});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 await outer.getByText('COGS Journal — Source ও Audit Reconciliation').click();
 const region=outer.getByRole('region',{name:'COGS journal reconciliation'});
 await expect(region.getByRole('button',{name:'Check COGS Journal & Audit'})).toBeDisabled();
 await region.getByLabel('COGS reconciliation invoice ID').fill(invoice);
 await region.getByRole('button',{name:'Check COGS Journal & Audit'}).click();
 await expect(region.getByRole('status')).toContainText('Digest');
 await expect(region.getByLabel('COGS journal reconciliation result')).toContainText('৳123.45');
 await expect(region).toContainText('Journal Posting: OFF');
 await expect(region).toContainText('COGS Source Digest: মিলেছে');
  await expect(region).toContainText('Original Invoice Source Digest: মিলেছে');
   await expect(region).toContainText('Journal Posting: OFF');
 expect(reads).toEqual(['GET '+a]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('COGS Journal — Source ও Audit Reconciliation').click();
 const other=page.getByRole('region',{name:'COGS journal reconciliation'});
 await expect(other.getByLabel('COGS reconciliation invoice ID')).toHaveValue('');
 await other.getByLabel('COGS reconciliation invoice ID').fill(invoice);
 await other.getByRole('button',{name:'Check COGS Journal & Audit'}).click();
 await expect(other.getByRole('status')).toContainText('অসম্পূর্ণ');
 await expect(other.getByLabel('COGS journal reconciliation result')).not.toContainText('৳123.45');
 expect(reads).toEqual(['GET '+a,'GET '+b]);
});
test('GL05P 390px Owner inventory asset numeric parity never certifies or posts',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const reads:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  const shop=url.pathname.split('/')[3];
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-05',...flags}});
  if(url.pathname.endsWith('/accounting/inventory-asset-parity')){
   expect(req.method()).toBe('GET');
   reads.push(shop);
   const known=shop===a;
   return route.fulfill({json:{
    mode:'INVENTORY_ASSET_NUMERIC_PARITY_READONLY',
    status:known?'NUMERIC_PARITY_ONLY_UNCERTIFIED':'SOURCE_SCAN_INCOMPLETE',
    through:'2026-12-04',scope:'SHOP_GLOBAL_TRACKED_COHORT',
    sourceScanState:known?'COMPLETE_SCAN':'SCAN_BUDGET_EXCEEDED',
    completeDay:true,trackedProducts:'2',unknownProducts:known?0:null,
    verifiedOnlySourceAssetMinor:known?'500':null,
    mappedAccountId:known?a:null,accountValid:known,mappingRevision:known?'1':null,
    postedInventoryJournalCount:known?'2':null,
    postedAuditedCount:known?'2':null,
    bookedInventoryAssetMinor:known?'500':null,
    differenceMinor:known?'0':null,
     allSourceProductsVerified:known,bookedAmountVsSourceEqual:known,
     inventoryAssetBalanceReconciled:false,sourceJournalsFullyCovered:false,
     returnsCovered:false,openingLedgerImported:false,
     financialStatementsCertified:false,canPostJournal:false,
     purchaseReceiptApSourceScope:known?{
      mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY',
      status:'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED',
      receiptCount:'1',linkedReceiptCount:'1',matchedPayableCount:'1',
      missingPayableCount:'0',sourceConflictCount:'0',settlementOrReturnCount:'0',
      scanOverflow:false,purchaseInventoryJournalsCovered:false,
      supplierApJournalsCovered:false,inventoryAssetReconciled:false,canPostJournal:false
     }:{
      mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY',
      status:'PURCHASE_SOURCE_SCAN_OVERFLOW',receiptCount:null,
      linkedReceiptCount:null,matchedPayableCount:null,missingPayableCount:null,
      sourceConflictCount:null,settlementOrReturnCount:null,
      scanOverflow:true,purchaseInventoryJournalsCovered:false,
      supplierApJournalsCovered:false,inventoryAssetReconciled:false,canPostJournal:false
     },
     supplierSettlementSourceReview:known?{
      mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY',
      status:'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED',
      payableCount:'1',validPayableCount:'1',conflictPayableCount:'0',
      paymentCount:'0',returnCount:'0',originalMinor:'500',paidMinor:'0',
      returnCreditMinor:'0',apOffsetMinor:'0',refundReceivableAllocationMinor:'0',
      recordedDueMinor:'500',scanOverflow:false,
      recordedEvidenceOnly:true,cashOrBankDisbursementVerified:false,
      supplierApJournalCovered:false,inventoryAssetJournalCovered:false,
      refundReceiptsReconciled:false,canPostJournal:false
     }:{
      mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY',
      status:'SOURCE_SCAN_OVERFLOW',payableCount:null,validPayableCount:null,
      conflictPayableCount:null,paymentCount:null,returnCount:null,
      originalMinor:null,paidMinor:null,returnCreditMinor:null,
      apOffsetMinor:null,refundReceivableAllocationMinor:null,recordedDueMinor:null,
      scanOverflow:true,recordedEvidenceOnly:true,
      cashOrBankDisbursementVerified:false,supplierApJournalCovered:false,
      inventoryAssetJournalCovered:false,refundReceiptsReconciled:false,canPostJournal:false
     }}});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 await outer.getByText('Inventory Asset — Stock বনাম Booked GL (Read-only)').click();
 const widget=outer.getByRole('region',{name:'inventory asset numeric parity'});
 await widget.getByRole('button',{name:'Check Inventory Asset Numbers'}).click();
 await expect(widget.getByRole('status')).toContainText('পূর্ণ Accounting Reconciliation নয়');
 await expect(widget.getByLabel('inventory asset parity result')).toContainText('Difference: ৳0.00');
 await expect(widget).toContainText('Inventory Asset balance certified: NO');
 await expect(widget).toContainText('Journal Posting: OFF');
 expect(reads).toEqual([a]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Inventory Asset — Stock বনাম Booked GL (Read-only)').click();
 const second=page.getByRole('region',{name:'inventory asset numeric parity'});
 await expect(second.getByLabel('inventory asset parity result')).toHaveCount(0);
 await second.getByRole('button',{name:'Check Inventory Asset Numbers'}).click();
 await expect(second.getByRole('status')).toContainText('সম্পূর্ণ Source Evidence পাওয়া যায়নি');
 await expect(second.getByLabel('inventory asset parity result')).not.toContainText('৳5.00');
 expect(reads).toEqual([a,b]);
});
test('GL05BJ 390px Owner source-linked AP GL readback keeps recorded bank unverified',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const receipt='33333333-3333-4333-8333-333333333333',reads:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-10',...flags}});
  if(url.pathname.includes('/accounting/supplier-ap-reconciliation/')){
   reads.push(req.method());
   if(req.method()!=='GET')return route.fulfill({status:405});
   return route.fulfill({json:{
    mode:'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY',
    receiptId:receipt,status:'RECORDED_NONCASH_NOT_BANK_VERIFIED',
    reason:'RECORDED_NONCASH_NOT_BANK_VERIFIED',
    sourceConsistent:true,linkedJournalEvidenceMatches:true,
    originalMinor:'500',recordedDueMinor:'0',postedApRemainingMinor:'100',
    operationalGlGapMinor:'100',recordedNoncashMinor:'100',
    refundClaimRemainingMinor:'40',
    counts:{payments:'2',returns:'2',refunds:'1',journals:'5',
     missingCash:'0',missingReturn:'0',missingRefund:'0'},
    bankSettlementVerified:false,externalCashAttested:false,
    journalPostingEnabled:false,fullFinancialStatementsCertified:false,
    canPostJournal:false
   }});
  }
  return route.fulfill({status:404});
 });
 const outer=await mount(page);
 await outer.getByText('Supplier AP ↔ GL Reconciliation (Read-only)').click();
 const panel=outer.getByRole('region',{name:'Supplier AP GL reconciliation'});
 await panel.getByLabel('Supplier AP reconciliation receipt').fill(receipt);
 await panel.getByRole('button',{name:'Reconcile AP / GL'}).click();
 await expect(panel.getByRole('status')).toContainText('bank/mobile');
 await expect(panel.getByLabel('supplier ap gl reconciliation result')).toContainText('NOT VERIFIED');
 await expect(panel.getByLabel('supplier ap gl reconciliation result')).toContainText('Posting: OFF');
 expect(reads).toEqual(['GET']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Supplier AP ↔ GL Reconciliation (Read-only)').click();
 await expect(page.getByLabel('Supplier AP reconciliation receipt')).toHaveValue('');
});
test('GL05BN 390px Owner recent AP receipt picker paginates and selects without posting or shop leakage',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const list=Array.from({length:20},(_,i)=>({
  receiptId:'33333333-3333-4333-8333-'+String(i+1).padStart(12,'0'),
  receivedAt:new Date(Date.UTC(2026,11,11,10,0,0)-i*1000).toISOString(),
  originalMinor:String((20-i)*100)
 }));
 const older={receiptId:'33333333-3333-4333-8333-000000000021',
  receivedAt:'2026-12-10T10:00:00.000Z',originalMinor:'500'};
 const readMethods:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()!=='GET')throw Error('Receipt picker must never write');
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-11',...flags}});
  if(url.pathname.endsWith('/accounting/supplier-ap-receipts')){
   readMethods.push(req.method());
   const shop=url.pathname.split('/')[3];
   if(shop===b)return route.fulfill({json:{
    mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY',items:[],nextCursor:null,
    journalPostingEnabled:false,bankSettlementVerified:false,canPostJournal:false
   }});
   const olderPage=url.searchParams.has('beforeAt');
   if(olderPage){
    expect(url.searchParams.get('beforeAt')).toBe(list[19].receivedAt);
    expect(url.searchParams.get('beforeId')).toBe(list[19].receiptId);
   }
   return route.fulfill({json:{
    mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY',
    items:olderPage?[older]:list,
    nextCursor:olderPage?null:{beforeAt:list[19].receivedAt,beforeId:list[19].receiptId},
    journalPostingEnabled:false,bankSettlementVerified:false,canPostJournal:false
   }});
  }
  if(url.pathname.includes('/accounting/supplier-ap-reconciliation/')){
   expect(url.pathname.endsWith(older.receiptId)).toBe(true);
   readMethods.push(req.method());
   return route.fulfill({json:{
    mode:'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY',
    receiptId:older.receiptId,status:'ORIGINAL_AP_JOURNAL_NOT_POSTED',
    reason:'ORIGINAL_AP_JOURNAL_NOT_POSTED',
    sourceConsistent:true,linkedJournalEvidenceMatches:false,
    originalMinor:'500',recordedDueMinor:'500',postedApRemainingMinor:null,
    operationalGlGapMinor:null,recordedNoncashMinor:null,
    refundClaimRemainingMinor:null,
    counts:{payments:'0',returns:'0',refunds:'0',journals:'0',
      missingCash:'0',missingReturn:'0',missingRefund:'0'},
    bankSettlementVerified:false,externalCashAttested:false,
    journalPostingEnabled:false,fullFinancialStatementsCertified:false,
    canPostJournal:false
   }});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 await outer.getByText('Supplier AP ↔ GL Reconciliation (Read-only)').click();
 const panel=outer.getByRole('region',{name:'Supplier AP GL reconciliation'});
 const picker=panel.getByRole('group',{name:'Supplier AP receipt choices'});
 await picker.getByRole('button',{name:'Find recent Supplier Receipts'}).click();
 await expect(picker.getByRole('button',{name:/Use receipt /})).toHaveCount(20);
 await picker.getByRole('button',{name:'Older receipts'}).click();
 await expect(picker.getByRole('button',{name:/Use receipt /})).toHaveCount(1);
 await picker.getByRole('button',{name:'Use receipt '+older.receiptId}).click();
 await expect(panel.getByLabel('Supplier AP reconciliation receipt')).toHaveValue(older.receiptId);
 await expect(panel.getByLabel('supplier ap gl reconciliation result')).toHaveCount(0);
 await panel.getByRole('button',{name:'Reconcile AP / GL'}).click();
 await expect(panel.getByLabel('supplier ap gl reconciliation result')).toContainText('Posting: OFF');
 await expect(panel.getByLabel('supplier ap gl reconciliation result')).toContainText('Original AP:');
 expect(readMethods).toEqual(['GET','GET','GET']);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Supplier AP ↔ GL Reconciliation (Read-only)').click();
 const second=page.getByRole('region',{name:'Supplier AP GL reconciliation'});
 await expect(second.getByLabel('Supplier AP reconciliation receipt')).toHaveValue('');
 await expect(second.getByLabel('supplier ap gl reconciliation result')).toHaveCount(0);
 const secondPicker=second.getByRole('group',{name:'Supplier AP receipt choices'});
 await secondPicker.getByRole('button',{name:'Find recent Supplier Receipts'}).click();
 await expect(secondPicker).toContainText('কোনো Supplier Purchase Receipt নেই');
 await expect(secondPicker).not.toContainText(older.receiptId.slice(-8));
 expect(readMethods).toEqual(['GET','GET','GET','GET']);
});
test('GL05BP mobile Owner AP readiness is source-only, no posting or other-shop data reuse',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls:string[]=[];
 const receipt='33333333-3333-4333-8333-333333333333';
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()!=='GET')throw Error('Readiness check must never write');
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-11',...flags}});
  const shop=url.pathname.split('/')[3];
  if(url.pathname.endsWith('/accounting/all-account-mapping')){
   calls.push(shop+' mapping');
   return route.fulfill({json:{mode:'PAYMENT_MAPPING_CONFIG_ONLY',
    mapping:shop===a?{revision:'2',slots:{
     INVENTORY_ASSET:{accountId:receipt,accountRevision:'1'},
     SUPPLIER_AP_PAYABLE:{accountId:'33333333-3333-4333-8333-333333333334',accountRevision:'1'},
     CASH_RECORDED_CLEARING:{accountId:'33333333-3333-4333-8333-333333333335',accountRevision:'1'}
    }}:null,staleSlots:shop===a?['SUPPLIER_AP_PAYABLE']:[],
    canPostJournal:false,settlementVerified:false,
    supplierAdjustmentMappingSupported:false}});
  }
  if(url.pathname.endsWith('/accounting/supplier-ap-receipts')){
   calls.push(shop+' receipt');
   return route.fulfill({json:{mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY',
    items:shop===a?[{receiptId:receipt,receivedAt:'2026-12-11T05:00:00.000Z',
     originalMinor:'500'}]:[],nextCursor:null,
    bankSettlementVerified:false,journalPostingEnabled:false,canPostJournal:false}});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 const panel=outer.getByRole('region',{name:'Supplier AP admission readiness'});
 await panel.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 await panel.getByRole('button',{name:'Review Supplier AP Readiness'}).click();
 const checklist=panel.getByLabel('Supplier AP evidence checklist');
 await expect(checklist).toContainText('Financial Journal Posting: OFF');
 await expect(checklist).toContainText('GO-LIVE: NO-GO');
 await expect(checklist).toContainText('Saved Account Mapping: 2/3');
 await expect(checklist).toContainText('SUPPLIER_AP_PAYABLE');
 await expect(checklist).toContainText('অন্তত একটি recorded receipt');
 await expect(checklist).toContainText('NOT VERIFIED');
 expect(calls.sort()).toEqual([a+' mapping',a+' receipt'].sort());
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 const second=page.getByRole('region',{name:'Supplier AP admission readiness'});
 await second.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 await expect(second.getByLabel('Supplier AP evidence checklist')).toHaveCount(0);
 await second.getByRole('button',{name:'Review Supplier AP Readiness'}).click();
 await expect(second.getByLabel('Supplier AP evidence checklist')).toContainText('কোনো linked Supplier Purchase Receipt–Payable source পাওয়া যায়নি');
 await expect(second.getByLabel('Supplier AP evidence checklist')).toContainText('Saved Account Mapping: 0/3');
 await expect(second.getByLabel('Supplier AP evidence checklist')).not.toContainText('Revision 2');
 expect(calls.sort()).toEqual([a+' mapping',a+' receipt',b+' mapping',b+' receipt'].sort());
});
test('GL05BT mobile Owner receipt and payable integrity checks shop-local counts, fail-closed and no writes',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const reads:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()!=='GET')throw Error('GL05BT source scan must never write');
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-12',...flags}});
  if(url.pathname.endsWith('/accounting/supplier-ap-source-integrity')){
   const shop=url.pathname.split('/')[3];reads.push(shop);
   return route.fulfill({json:{
    mode:'SUPPLIER_AP_SOURCE_INTEGRITY_READONLY',
    status:shop===a?'RECORDED_SOURCE_CONFLICT':'NO_RECORDED_AP_SOURCE',
    scanLimit:10000,scanComplete:true,
    receiptCount:shop===a?'2':'0',payableCount:shop===a?'1':'0',
    missingPayableCount:shop===a?'1':'0',
    amountMismatchCount:'0',unlinkedPayableCount:'0',
    financialPostingStatus:'NO_GO',canPostJournal:false,
    bankSettlementVerified:false,mappingApprovalVerified:false,
    journalAuditVerified:false
   }});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 const group=outer.getByRole('region',{name:'Supplier AP admission readiness'});
 await group.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 const integrity=group.getByRole('group',{name:'Supplier AP source integrity'});
 await integrity.getByRole('button',{name:'Check Receipt–Payable Integrity'}).click();
 await expect(integrity.getByLabel('Supplier AP source integrity result')).toContainText('SOURCE CONFLICT');
 await expect(integrity.getByLabel('Supplier AP source integrity result')).toContainText('Missing payable 1');
 await expect(integrity.getByLabel('Supplier AP source integrity result')).toContainText('Journal Posting: OFF');
 expect(reads).toEqual([a]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 const other=page.getByRole('region',{name:'Supplier AP admission readiness'});
 await other.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 const next=other.getByRole('group',{name:'Supplier AP source integrity'});
 await expect(next.getByLabel('Supplier AP source integrity result')).toHaveCount(0);
 await next.getByRole('button',{name:'Check Receipt–Payable Integrity'}).click();
 await expect(next.getByLabel('Supplier AP source integrity result')).toContainText('NO SOURCE');
 await expect(next.getByLabel('Supplier AP source integrity result')).toContainText('Journal Posting: OFF');
 expect(reads).toEqual([a,b]);
});
test('GL05BZ 390px Owner payment method evidence never certifies external payout or leaks shop',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const reads:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),shop=url.pathname.split('/')[3];
  if(req.method()!=='GET')throw Error('GL05BZ must never write');
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-12',...flags}});
  if(url.pathname.endsWith('/accounting/supplier-ap-payment-evidence')){
   reads.push(shop);
   return route.fulfill({json:{
    mode:'SUPPLIER_AP_PAYMENT_METHOD_EVIDENCE_READONLY',
    status:shop===a?'RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED':
     'NO_RECORDED_SUPPLIER_PAYMENTS',
    scanLimit:10000,scanComplete:true,paymentCount:shop===a?'2':'0',
    cashCount:shop===a?'1':'0',bankCount:shop===a?'1':'0',mobileCount:'0',
    invalidSourceCount:'0',cashMinor:shop===a?'150':'0',
    bankMinor:shop===a?'200':'0',mobileMinor:'0',
    canPostJournal:false,bankDisbursementVerified:false,
    cashHandoverVerified:false,mobileDisbursementVerified:false,
    supplierSettlementCertified:false,approvedMappingVerified:false
   }});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 await mount(page);
 const panel=page.getByRole('region',{name:'Supplier AP admission readiness'});
 await panel.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 const audit=panel.getByRole('group',{name:'Supplier AP payment evidence'});
 await audit.getByRole('button',{name:'Review Recorded Payment Evidence'}).click();
 await expect(audit.getByLabel('Supplier AP payment evidence result'))
  .toContainText('External disbursement NOT VERIFIED');
 await expect(audit.getByLabel('Supplier AP payment evidence result'))
  .toContainText('Bank 1 (৳2.00)');
 await expect(audit.getByLabel('Supplier AP payment evidence result'))
  .toContainText('Financial Posting: OFF');
 expect(reads).toEqual([a]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 const other=page.getByRole('region',{name:'Supplier AP admission readiness'});
 await other.getByText('Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)').click();
 const next=other.getByRole('group',{name:'Supplier AP payment evidence'});
 await expect(next.getByLabel('Supplier AP payment evidence result')).toHaveCount(0);
 await next.getByRole('button',{name:'Review Recorded Payment Evidence'}).click();
 await expect(next.getByLabel('Supplier AP payment evidence result'))
  .toContainText('NO RECORDED PAYMENT');
 expect(reads).toEqual([a,b]);
});
test('GL05Q 390px Owner return COGS candidate never posts, no cross-shop result reuse',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const inv='33333333-3333-4333-8333-333333333333',writes:string[]=[];
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url()),shop=url.pathname.split('/')[3];
  if(req.method()!=='GET'){writes.push(req.method());return route.fulfill({status:405});}
  if(url.pathname.endsWith('/accounting/fiscal-calendar'))
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:false,
    policy:null,todayDhaka:'2026-12-05',...flags}});
  if(url.pathname.includes('/accounting/return-cogs-source/')){
   const ready=shop===a;
   return route.fulfill({json:{
    mode:'RETURN_COGS_SOURCE_REVIEW_ONLY',
     status:ready?'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED':'BLOCKED',
     adjustmentScope:ready?'LEGACY_FULL_SOURCE_PROOF_REQUIRED':'NO_LEGACY_PHYSICAL_RETURN',
     journalReadbackStatus:'NOT_POSTED',
     invoiceId:inv,originalSaleEvents:1,returnEvents:ready?1:0,
     returnDocuments:'1',physicalReturnDocuments:ready?'1':'0',
     sourceCostMinor:ready?'40':null,originalBookedCogsMinor:ready?'80':null,
     costAllocationMode:'CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY',
     costAllocations:ready?[{
      returnMovementId:inv,originalSaleMovementId:inv,invoiceLineId:inv,
      documentKind:'FULL',returnedPieces:'1',costMinor:'40',
      cumulativeReturnedPieces:'1',cumulativeRestoredCostMinor:'40',
      remainingPieces:'0',remainingUnrestoredCostMinor:'40'
     }]:[],
     trackedOriginal:null,trackedJournal:null,
     blockers:ready?[]:['NO_PHYSICAL_RETURN_SOURCE'],
     originalSaleCostProven:ready,
     documentCoverage:null,partialPhysicalCoverageMatched:ready,
     partialPhysicalCoverage:null,recordedRefundSourceMatched:false,
     recordedRefundChannelsMatched:false,recordedRefundChannels:null,
     externalSettlementStatus:'NO_REFUNDS',externalSettlementVerified:false,
     cashPayoutSourceMatched:false,cashShiftCloseSourceMatched:false,
     cashShiftCloseStatus:'NO_INTERNAL_PAYOUTS',cashShiftCloseSource:null,
     cashPayoutStatus:'NO_CASH_REFUNDS',cashPayoutSource:null,
     recordedRefundSource:null,
     refundMoneyReconciled:false,allReturnsCovered:ready,
     journalReceiptDigestReplayed:false,inventoryAssetBalanceReconciled:false,
     postedReversalJournal:false,canPostJournal:false}});
  }
  return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
 });
 const outer=await mount(page);
 await outer.getByText('Return / Partial Return — Original COGS Source').click();
 let widget=outer.getByRole('region',{name:'return cogs source review'});
 await widget.getByLabel('Return COGS invoice ID').fill(inv);
 await widget.getByRole('button',{name:'Check Return COGS Source'}).click();
 await expect(widget.getByRole('status')).toContainText('unposted candidate');
 await expect(widget.getByLabel('return cogs source result')).toContainText('Candidate Return Cost: ৳0.40');
 await expect(widget).toContainText('COGS Reversal Journal Receipt Matched: NO');
 await expect(widget).toContainText('Journal Posting: OFF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
  .toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
  mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Return / Partial Return — Original COGS Source').click();
 widget=page.getByRole('region',{name:'return cogs source review'});
 await expect(widget.getByLabel('return cogs source result')).toHaveCount(0);
 await widget.getByLabel('Return COGS invoice ID').fill(inv);
 await widget.getByRole('button',{name:'Check Return COGS Source'}).click();
 await expect(widget.getByRole('status')).toContainText('reversal candidate বন্ধ');
 await expect(widget.getByLabel('return cogs source result')).toContainText('Candidate Return Cost: যাচাই হয়নি');
 expect(writes).toEqual([]);
});
test('HTTP 200 without canonical version proof cannot report Saved; 409 conflict also blocked',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let step=0;
  await page.route('**/api/**',route=>{
    if(route.request().method()==='GET')return route.fulfill({status:200,
      json:{mode:'FISCAL_CONFIG_ONLY',configured:false,policy:null,
        todayDhaka:'2026-12-04',...flags}});
    step++;
    if(step===1)return route.fulfill({status:200,json:{
      mode:'FISCAL_CONFIG_ONLY',configured:true,
      policy:{fiscalYearStartMonth:7,timezone:'Asia/Dhaka',cadence:'MONTHLY',revision:'0'},
      ...flags}});
    return route.fulfill({status:409,json:{code:'G17_STALE_REVISION'}});
  });
  const region=await mount(page);
  await region.getByLabel('Fiscal year start month').selectOption('7');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('alert')).toContainText('Canonical version proof');
  await expect(region.getByText('Configured · Revision')).toHaveCount(0);
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('alert')).toContainText('Refresh');
  await expect(region.getByRole('status')).toHaveCount(0);
  expect(step).toBe(2);
});
