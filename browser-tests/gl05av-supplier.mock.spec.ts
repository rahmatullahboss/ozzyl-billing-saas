import {test,expect} from '@playwright/test';
const shop='00000000-0000-4000-8000-000000000001';
const normal={
 mode:'INVENTORY_ASSET_NUMERIC_PARITY_READONLY',status:'NUMERIC_DIFFERENCE',
 through:'2026-12-07',scope:'SHOP_GLOBAL_TRACKED_COHORT',sourceScanState:'COMPLETE_SCAN',
 completeDay:true,trackedProducts:'1',unknownProducts:0,verifiedOnlySourceAssetMinor:'1000',
 mappedAccountId:'00000000-0000-4000-8000-000000000099',accountValid:true,
 mappingRevision:'1',postedInventoryJournalCount:'1',postedAuditedCount:'1',
 bookedInventoryAssetMinor:'950',differenceMinor:'50',allSourceProductsVerified:true,
 bookedAmountVsSourceEqual:false,inventoryAssetBalanceReconciled:false,
 sourceJournalsFullyCovered:false,returnsCovered:false,openingLedgerImported:false,
 financialStatementsCertified:false,canPostJournal:false,
 purchaseReceiptApSourceScope:{
  mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY',
  status:'NO_RECORDED_PURCHASE_RECEIPTS',receiptCount:'0',linkedReceiptCount:'0',
  matchedPayableCount:'0',missingPayableCount:'0',sourceConflictCount:'0',
  settlementOrReturnCount:'0',scanOverflow:false,
  purchaseInventoryJournalsCovered:false,supplierApJournalsCovered:false,
  inventoryAssetReconciled:false,canPostJournal:false
 },
 supplierSettlementSourceReview:{
  mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY',
  status:'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED',payableCount:'1',
  validPayableCount:'1',conflictPayableCount:'0',paymentCount:'1',returnCount:'1',
  originalMinor:'1000',paidMinor:'300',returnCreditMinor:'200',apOffsetMinor:'100',
  refundReceivableAllocationMinor:'100',recordedDueMinor:'600',scanOverflow:false,
  recordedEvidenceOnly:true,cashOrBankDisbursementVerified:false,
  supplierApJournalCovered:false,inventoryAssetJournalCovered:false,
  refundReceiptsReconciled:false,canPostJournal:false
 }
};
const api='/api/shops/'+shop+'/accounting/inventory-asset-parity';
async function open(page:import('@playwright/test').Page,value:Record<string,unknown>){
 await page.route('**/api/**',route=>{
  if(route.request().method()==='GET'&&new URL(route.request().url()).pathname===api)
   return route.fulfill({status:200,json:value});
  return route.fulfill({status:404,json:{code:'NOT_IN_GL05AV_MOCK'}});
 });
 await page.goto('/gl05av-supplier-preview.html');
 await page.locator('summary').click();
 await page.getByRole('button',{name:'Check Inventory Asset Numbers'}).click();
}
for(const width of [390,1280]){
 const viewport={width,height:844};
 test('GL05AV '+width+'px Owner sees recorded-only AP split, not journal or bank proof',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,normal);
  const area=page.getByRole('region',{name:'supplier AP payment and return allocation source review'});
  await expect(area).toBeVisible();
  await expect(area).toContainText('Recorded payments: 1');
  await expect(area).toContainText('AP offset: ৳1.00');
  await expect(area).toContainText('Refund receivable allocation: ৳1.00');
  await expect(area).toContainText('Remaining recorded AP: ৳6.00');
  await expect(area).toContainText('Supplier AP journal: NO');
  await expect(area).toContainText('Posting: OFF');
  await expect(page.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
 });
 test('GL05AV '+width+'px forged GL coverage rejected',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,supplierSettlementSourceReview:{
   ...normal.supplierSettlementSourceReview,supplierApJournalCovered:true}});
  await expect(page.getByRole('alert')).toContainText('source proof অসম্পূর্ণ');
  await expect(page.getByRole('region',{name:'supplier AP payment and return allocation source review'})).toHaveCount(0);
 });
 test('GL05AV '+width+'px missing settlement source rejected',async({page})=>{
  await page.setViewportSize(viewport);
  const {supplierSettlementSourceReview:_,...missing}=normal;
  await open(page,missing);
  await expect(page.getByRole('alert')).toContainText('source proof অসম্পূর্ণ');
 });
 test('GL05AV '+width+'px impossible AP identity rejected',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,supplierSettlementSourceReview:{
   ...normal.supplierSettlementSourceReview,apOffsetMinor:'101'}});
  await expect(page.getByRole('alert')).toContainText('source proof অসম্পূর্ণ');
 });
 test('GL05AV '+width+'px overflow hides unscanned amounts',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,supplierSettlementSourceReview:{
   ...normal.supplierSettlementSourceReview,status:'SOURCE_SCAN_OVERFLOW',scanOverflow:true,
   payableCount:null,validPayableCount:null,conflictPayableCount:null,
   paymentCount:null,returnCount:null,originalMinor:null,paidMinor:null,
   returnCreditMinor:null,apOffsetMinor:null,refundReceivableAllocationMinor:null,
   recordedDueMinor:null
  }});
  const area=page.getByRole('region',{name:'supplier AP payment and return allocation source review'});
  await expect(area).toContainText('সীমা ছাড়িয়েছে');
  await expect(area).not.toContainText('Remaining recorded AP:');
 });
}

for(const width of [390,1280]){
 const viewport={width,height:844};
 const linked={
  ...normal.purchaseReceiptApSourceScope,
  status:'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED',
  receiptCount:'1',linkedReceiptCount:'1',matchedPayableCount:'1'
 };
 test('GL05AU '+width+'px Owner sees linked GRN/AP but never booked GL',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,purchaseReceiptApSourceScope:linked});
  const section=page.getByRole('region',{name:'purchase receipt supplier payable source review'});
  await expect(section).toBeVisible();
  await expect(section).toContainText('Receipts: 1');
  await expect(section).toContainText('Physical source-linked: 1');
  await expect(section).toContainText('Matching AP: 1');
  await expect(section).toContainText('Supplier AP journals covered: NO');
  await expect(section).toContainText('Posting: OFF');
  await expect(page.getByRole('region',{name:'supplier AP payment and return allocation source review'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
 });
 test('GL05AU '+width+'px receipt without matching payable is explicit',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,purchaseReceiptApSourceScope:{
   ...linked,status:'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP',
   matchedPayableCount:'0',missingPayableCount:'1'
  }});
  const section=page.getByRole('region',{name:'purchase receipt supplier payable source review'});
  await expect(section).toContainText('Missing AP: 1');
  await expect(section).toContainText('Source conflicts: 0');
 });
 test('GL05AU '+width+'px source conflict stays unverified',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,purchaseReceiptApSourceScope:{
   ...linked,status:'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT',
   linkedReceiptCount:'0',sourceConflictCount:'1'
  }});
  const section=page.getByRole('region',{name:'purchase receipt supplier payable source review'});
  await expect(section).toContainText('Source conflicts: 1');
  await expect(section).toContainText('Supplier AP journals covered: NO');
 });
 test('GL05AU '+width+'px rejects falsely certified AP journals',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,purchaseReceiptApSourceScope:{
   ...linked,supplierApJournalsCovered:true
  }});
  await expect(page.getByRole('alert')).toContainText('source proof অসম্পূর্ণ');
  await expect(page.getByRole('region',{name:'purchase receipt supplier payable source review'})).toHaveCount(0);
 });
 test('GL05AU '+width+'px rejects absent GRN source projection',async({page})=>{
  await page.setViewportSize(viewport);
  const {purchaseReceiptApSourceScope:_,...missing}=normal;
  await open(page,missing);
  await expect(page.getByRole('alert')).toContainText('source proof অসম্পূর্ণ');
 });
 test('GL05AU '+width+'px cap overflow hides incomplete source totals',async({page})=>{
  await page.setViewportSize(viewport);
  await open(page,{...normal,purchaseReceiptApSourceScope:{
   ...linked,status:'PURCHASE_SOURCE_SCAN_OVERFLOW',scanOverflow:true,
   receiptCount:null,linkedReceiptCount:null,matchedPayableCount:null,
   missingPayableCount:null,sourceConflictCount:null,settlementOrReturnCount:null
  }});
  const section=page.getByRole('region',{name:'purchase receipt supplier payable source review'});
  await expect(section).toContainText('সীমা ছাড়িয়েছে');
  await expect(section).not.toContainText('Receipts:');
 });
}
