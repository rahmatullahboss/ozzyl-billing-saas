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
 await page.locator('summary').first().click();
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



for(const width of [390,1280]){
 test('GL05BB '+width+'px Owner sees separately verified original source and journal receipt, never payment',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,
   status:'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED',
   currentSourceDigestRecomputed:true,currentSourceDigestMatches:true,
   currentSourceEventCount:'1',sourceDigestReason:null,
   journalReceiptIndependentlyRecomputed:true,journalReceiptMatches:true,
   journalReceiptAuditMatches:true,journalReceiptReason:null});
  await expect(section.getByRole('status')).toContainText('Journal receipt SHA');
  await expect(section).toContainText('Source Digest Match: YES');
  await expect(section).toContainText('Journal Receipt Recomputed: YES');
  await expect(section).toContainText('Journal Receipt Match: YES');
  await expect(section).toContainText('Bank Payout Verification: NO');
  await expect(section).toContainText('Posting: OFF');
  await expect(section.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
   document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 });
 test('GL05BB '+width+'px tampered journal receipt digest displays mismatch',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,
   status:'POSTED_GRN_JOURNAL_RECEIPT_MISMATCH',
   currentSourceDigestRecomputed:true,currentSourceDigestMatches:true,
   journalReceiptIndependentlyRecomputed:true,journalReceiptMatches:false,
   journalReceiptAuditMatches:true,journalReceiptReason:'JOURNAL_RECEIPT_SHA256_MISMATCH'});
  await expect(section.getByRole('status')).toContainText('Journal receipt SHA256');
  await expect(section).toContainText('Journal Receipt Match: NO');
  await expect(section).toContainText('Posting: OFF');
 });
 test('GL05BB '+width+'px forged fully verified response without journal receipt evidence is rejected',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,
   status:'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED',
   currentSourceDigestRecomputed:true,currentSourceDigestMatches:true,
   journalReceiptIndependentlyRecomputed:false,journalReceiptMatches:true,
   journalReceiptAuditMatches:true});
  await expect(section.getByRole('alert')).toContainText('evidence অসম্পূর্ণ');
  await expect(section.getByRole('status')).toHaveCount(0);
 });
}


for(const width of [390,1280]){
 test('GL05BC '+width+'px recorded supplier payment/return/refund amounts do not certify bank or GL',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,
   status:'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED',
   recordedPaymentCount:'1',recordedReturnCount:'1',
   adjustmentSource:{
    mode:'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY',
    status:'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED',
    reason:'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED',
    paymentCount:'1',returnCount:'1',refundReceiptCount:'1',
    originalMinor:'1000',recordedPaymentMinor:'100',returnCreditMinor:'1000',
    apOffsetMinor:'900',refundReceivableMinor:'100',
    recordedRefundReceiptMinor:'50',recordedDueMinor:'0',
    sourceConsistent:true,scanOverflow:false,recordedEvidenceOnly:true,
    bankOrCashDisbursementVerified:false,supplierRefundReceiptBankVerified:false,
    compensatingJournalVerified:false,supplierApAccountBalanceCertified:false,
    canPostJournal:false
   }
  });
  const detail=section.getByLabel('recorded supplier adjustment evidence');
  await expect(detail).toContainText('Recorded paid (not bank-verified): ৳1.00');
  await expect(detail).toContainText('Return credit: ৳10.00');
  await expect(detail).toContainText('AP offset: ৳9.00');
  await expect(detail).toContainText('Refund receivable: ৳1.00');
  await expect(detail).toContainText('Refund receipt recorded only: ৳0.50');
  await expect(detail).toContainText('Recorded AP due: ৳0.00');
  await expect(detail).toContainText('Compensating GL journal verified: NO');
  await expect(detail).toContainText('Supplier bank/cash disbursement verified: NO');
  await expect(detail).toContainText('Posting: OFF');
  await expect(section.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
   document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 });
 test('GL05BC '+width+'px invalid recorded supplier source hides partial amounts',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,
   recordedPaymentCount:'1',
   status:'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED',
   adjustmentSource:{
    mode:'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY',
    status:'ADJUSTMENT_SOURCE_CONFLICT',reason:'PAYMENT_SOURCE_CONFLICT',
    paymentCount:'1',returnCount:'0',refundReceiptCount:'0',
    originalMinor:null,recordedPaymentMinor:null,returnCreditMinor:null,
    apOffsetMinor:null,refundReceivableMinor:null,
    recordedRefundReceiptMinor:null,recordedDueMinor:null,
    sourceConsistent:false,scanOverflow:false,recordedEvidenceOnly:true,
    bankOrCashDisbursementVerified:false,supplierRefundReceiptBankVerified:false,
    compensatingJournalVerified:false,supplierApAccountBalanceCertified:false,
    canPostJournal:false
   }
  });
  const detail=section.getByLabel('recorded supplier adjustment evidence');
  await expect(detail).toContainText('source-এ অমিল আছে');
  await expect(detail).toContainText('PAYMENT_SOURCE_CONFLICT');
  await expect(detail).not.toContainText('Recorded AP due:');
 });
 test('GL05BC '+width+'px fabricated refund bank verification is rejected',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,adjustmentSource:{
   mode:'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY',
   status:'NO_RECORDED_ADJUSTMENTS',reason:'NO_RECORDED_ADJUSTMENTS',
   paymentCount:'0',returnCount:'0',refundReceiptCount:'0',
   originalMinor:'1000',recordedPaymentMinor:'0',returnCreditMinor:'0',
   apOffsetMinor:'0',refundReceivableMinor:'0',recordedRefundReceiptMinor:'0',
   recordedDueMinor:'1000',sourceConsistent:true,scanOverflow:false,
   recordedEvidenceOnly:true,bankOrCashDisbursementVerified:false,
   supplierRefundReceiptBankVerified:true,compensatingJournalVerified:false,
   supplierApAccountBalanceCertified:false,canPostJournal:false}});
  await expect(section.getByRole('alert')).toContainText('evidence অসম্পূর্ণ');
  await expect(section.getByLabel('recorded supplier adjustment evidence')).toHaveCount(0);
 });
}


for(const width of [390,1280]){
 test('GL05BD '+width+'px carrying cost and supplier credit difference is not profit or bank evidence',async({page})=>{
  await page.setViewportSize({width,height:844});
  const s=await openAz(page,{...azBase,recordedReturnCount:'1',
   status:'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED',
   supplierReturnCost:{
    mode:'SUPPLIER_RETURN_CARRYING_COST_SOURCE_READONLY',
    status:'CARRYING_COST_CREDIT_VARIANCE',
    reason:'CARRYING_COST_CREDIT_VARIANCE_REVIEW_REQUIRED',
    returnCount:'1',verifiedReturnCount:'1',returnCreditMinor:'950',
    verifiedCarryingCostMinor:'1000',carryingCostMinusCreditMinor:'50',
    sourceVerified:true,scanOverflow:false,supplierCreditIsNotInventoryCost:true,
    costVarianceIsNotProfit:true,bankOrCashDisbursementVerified:false,
    supplierReturnCompensatingJournalVerified:false,
    financialStatementsCertified:false,canPostJournal:false
   }});
  const detail=s.getByLabel('supplier return carrying cost evidence');
  await expect(detail).toContainText('Supplier credit: ৳9.50');
  await expect(detail).toContainText('Inventory carrying cost: ৳10.00');
  await expect(detail).toContainText('Carrying cost less supplier credit: ৳0.50');
  await expect(detail).toContainText('Difference is not profit');
  await expect(detail).toContainText('Compensating GL journal verified: NO');
  await expect(s.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
    document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 });
 test('GL05BD '+width+'px unknown return carrying cost hides all money and forged verification rejected',async({page})=>{
  await page.setViewportSize({width,height:844});
  const base={...azBase,recordedReturnCount:'1',
   status:'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED',
   supplierReturnCost:{
    mode:'SUPPLIER_RETURN_CARRYING_COST_SOURCE_READONLY',
    status:'SOURCE_UNVERIFIED',reason:'RETURN_CARRYING_COST_UNVERIFIED',
    returnCount:'1',verifiedReturnCount:'0',returnCreditMinor:null,
    verifiedCarryingCostMinor:null,carryingCostMinusCreditMinor:null,
    sourceVerified:false,scanOverflow:false,supplierCreditIsNotInventoryCost:true,
    costVarianceIsNotProfit:true,bankOrCashDisbursementVerified:false,
    supplierReturnCompensatingJournalVerified:false,
    financialStatementsCertified:false,canPostJournal:false
   }};
  const s=await openAz(page,base);
  const detail=s.getByLabel('supplier return carrying cost evidence');
  await expect(detail).toContainText('carrying-cost evidence অসম্পূর্ণ');
  await expect(detail).toContainText('RETURN_CARRYING_COST_UNVERIFIED');
  await expect(detail).not.toContainText('Inventory carrying cost:');
 });
}

const azReceipt='11111111-1111-4111-8111-111111111111';
const azBase={
 mode:'ORIGINAL_GRN_AP_JOURNAL_READBACK_ONLY',receiptId:azReceipt,
 status:'STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED',
 receiptAmountMinor:'1000',payableAmountMinor:'1000',
 recordedPaymentCount:'0',recordedReturnCount:'0',
 journal:{journalId:'22222222-2222-4222-8222-222222222222',
  day:'2026-12-08',debitMinor:'1000',creditMinor:'1000',
  sourceDigest:'a'.repeat(64),receiptDigest:'b'.repeat(64)},
 bookedAmountAndStoredAuditMatch:true,currentSourceDigestRecomputed:false,
 journalReceiptIndependentlyRecomputed:false,supplierBankDisbursementVerified:false,
 adjustmentsCovered:false,supplierApAccountBalanceCertified:false,
 fullSourceToJournalReconciliationCertified:false,canPostJournal:false
};
async function openAz(page:import('@playwright/test').Page,value:Record<string,unknown>){
 await page.route('**/api/**',route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()==='GET'&&url.pathname===
   '/api/shops/'+shop+'/accounting/grn-ap-journal/'+azReceipt)
    return route.fulfill({status:200,json:value,
     headers:{'Cache-Control':'private, no-store'}});
  return route.fulfill({status:404});
 });
 await page.goto('/gl05av-supplier-preview.html');
 await page.getByText('Purchase Receipt → AP Journal Audit (Read-only)').click();
 const section=page.getByRole('region',{name:'owner grn ap journal readback'});
 await section.getByLabel('GRN AP receipt ID').fill(azReceipt);
 await section.getByRole('button',{name:'Check GRN/AP Journal'}).click();
 return section;
}
for(const width of [390,1280]){
 test('GL05AZ '+width+'px stored journal audit readback never claims full source certification',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,azBase);
  await expect(section.getByRole('status')).toContainText('Stored Journal ও audit amount মিলেছে');
  await expect(section).toContainText('Receipt total: ৳10.00');
  await expect(section).toContainText('Recorded Supplier AP: ৳10.00');
  await expect(section).toContainText('Debit: ৳10.00');
  await expect(section).toContainText('Credit: ৳10.00');
  await expect(section).toContainText('Current Source Digest Recomputed: NO');
  await expect(section).toContainText('Source Digest Match: NO');
  await expect(section).toContainText('Bank Payout Verification: NO');
  await expect(section).toContainText('Posting: OFF');
  await expect(section.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-
   document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 });
 test('GL05AZ '+width+'px missing AP and recorded payments remain clearly unverified',async({page})=>{
  await page.setViewportSize({width,height:844});
  const v={...azBase,status:'RECEIPT_AP_MISSING',payableAmountMinor:null,
   journal:null,bookedAmountAndStoredAuditMatch:false};
  const section=await openAz(page,v);
  await expect(section.getByRole('status')).toContainText('matching Supplier Payable নেই');
  await expect(section).not.toContainText('Stored Journal:');
  await expect(section).toContainText('Posting: OFF');
 });
 test('GL05AZ '+width+'px fabricated posting permission is rejected',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,canPostJournal:true});
  await expect(section.getByRole('alert')).toContainText('evidence অসম্পূর্ণ');
  await expect(section.getByRole('status')).toHaveCount(0);
 });
}


for(const width of [390,1280]){
 test('GL05BA '+width+'px verified original GRN digest is explicitly not bank/settlement certification',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,status:'POSTED_GRN_SOURCE_DIGEST_MATCHED',
   currentSourceDigestRecomputed:true,currentSourceDigestMatches:true,
   currentSourceEventCount:'1',sourceDigestReason:null});
  await expect(section.getByRole('status')).toContainText('source-এর digest posted journal-এর সঙ্গে মেলেছে');
  await expect(section).toContainText('Current Source Digest Recomputed: YES');
  await expect(section).toContainText('Source Digest Match: YES');
  await expect(section).toContainText('Bank Payout Verification: NO');
  await expect(section).toContainText('Posting: OFF');
  await expect(section.getByRole('button',{name:/Post Journal|Pay Supplier|Disburse/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 });
 test('GL05BA '+width+'px changed physical evidence is explicitly not verified',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,status:'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED',
   currentSourceDigestRecomputed:false,currentSourceDigestMatches:false,
   currentSourceEventCount:'0',sourceDigestReason:'ORIGINAL_RECEIPT_LINE_INVALID'});
  await expect(section.getByRole('status')).toContainText('source evidence পুনঃযাচাইয়ে অসম্পূর্ণ');
  await expect(section).toContainText('Source Digest Match: NO');
  await expect(section).toContainText('Posting: OFF');
 });
 test('GL05BA '+width+'px forged source digest verified without source proof rejected',async({page})=>{
  await page.setViewportSize({width,height:844});
  const section=await openAz(page,{...azBase,status:'POSTED_GRN_SOURCE_DIGEST_MATCHED',
   currentSourceDigestRecomputed:false,currentSourceDigestMatches:true});
  await expect(section.getByRole('alert')).toContainText('evidence অসম্পূর্ণ');
  await expect(section.getByRole('status')).toHaveCount(0);
 });
}
