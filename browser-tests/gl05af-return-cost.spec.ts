import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {assessReturnCogsSource,type ReturnSource} from '../src/retail/gl-return-cogs-source.js';
const shop='11111111-1111-4111-8111-111111111111';
const invoice=randomUUID(),line=randomUUID(),product=randomUUID(),saleId=randomUUID(),doc=randomUUID();
function report(){
 const sale={id:saleId,invoiceLineId:line,productId:product,deltaPieces:'-2',
  beforePieces:'10',afterPieces:'8',saleAt:'2026-12-10T10:00:00.000000Z',
  costMinor:'100',assetBefore:'200',assetAfter:'100',unknownBefore:'0',unknownAfter:'0',
  sourceProven:true,evidenceId:randomUUID(),sourceEvidence:[{kind:'APPROVED_OPENING'}]};
 const state:ReturnSource={invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,
  saleEvents:[sale],returns:[{id:randomUUID(),invoiceLineId:line,productId:product,
   kind:'RETURN',deltaPieces:'1',beforePieces:'8',afterPieces:'9',
   returnAt:'2026-12-11T10:00:00.000000Z',originSaleId:saleId,
   documentId:doc,documentKind:'PARTIAL',documentProven:true,
   costMinor:'50',assetBefore:'100',assetAfter:'150',unknownBefore:'0',unknownAfter:'0',
   sourceProven:true,evidenceId:randomUUID(),sourceEvidence:sale.sourceEvidence,
   custodyEvidence:{locationRequired:false,locationProven:false,batchRequired:false,
    batchProven:false,serialRequired:false,serialProven:false}}],
  documentCount:'1',journalEvidence:null,trackedOriginal:null,original:null,
  trackedJournal:{mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY',
   status:'PAIRED_POSTED_RECEIPTS_MATCHED',invoiceId:invoice,
   postedOriginalCogsMinor:'100',invoiceReceiptDigest:'a'.repeat(64),
   cogsReceiptDigest:'b'.repeat(64),blockers:[],
   historicalPhysicalSourceRecomputed:false,refundOrReturnReconciled:false,
   inventoryAssetBalanceReconciled:false,canPostJournal:false},
  coverage:{fullDocuments:'0',partialDocuments:'1',refundRecords:'0',
   nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
   fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'},
  partialPhysicalCoverage:{lineCount:'1',physicalLineCount:'1',verifiedPhysicalLineCount:'1',
   missingOrMismatchedLines:'0',expectedRestockPieces:'1',observedRestockPieces:'1',
   orphanReturnMovements:'0',documentsWithoutPhysicalRestock:'0',
   ambiguousOriginalSaleLines:'0'},
  recordedRefundSource:null,recordedRefundChannels:null,cashPayoutSource:null,
  cashShiftCloseSource:null,salesOverflow:false,returnsOverflow:false};
 return assessReturnCogsSource(state);
}
async function mount(page:Page,r:ReturnType<typeof report>){
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/**',async route=>{
  const url=route.request().url();
  if(url.includes('/api/shops/'+shop+'/accounting/return-cogs-source/'+invoice))
   return route.fulfill({json:r});
  return route.fulfill({status:403});
 });
 await page.goto('/browser-tests/gl05af-return-cost-harness.html');
 await page.evaluate(async id=>{
  const {mountReturnCost}=await import(/* @vite-ignore */ '/browser-tests/gl05af-return-cost-harness.tsx');
  mountReturnCost(id);
 },shop);
 await page.getByText('Return / Partial Return — Original COGS Source').click();
 await page.getByLabel('Return COGS invoice ID').fill(invoice);
 await page.getByRole('button',{name:'Check Return COGS Source'}).click();
}
test('Owner sees distinct partial document cost while overall ledger posting remains blocked',async({page})=>{
 const r=report();
 expect(r.status).toBe('BLOCKED');
 expect(r.partialDocumentCostReview.status).toBe('PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 await mount(page,r);
 await expect(page.getByRole('status')).toContainText('reversal candidate');
 const detail=page.getByRole('group',{name:'partial document cost ceiling review'});
 await page.getByText('Partial Return — Document-wise Cost Ceiling (unposted)').click();
 await expect(detail).toContainText('PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 await expect(detail).toContainText('৳0.50');
 await expect(detail).toContainText('৳1.00');
 await expect(detail).toContainText('journal posting');
 await expect(page.getByText('Journal Posting: OFF').last()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('invalid posting grant in API payload is rejected by strict UI response proof',async({page})=>{
 const r=report();
 const tampered={...r,partialDocumentCostReview:{...r.partialDocumentCostReview,canPostJournal:true}};
 await mount(page,tampered as unknown as ReturnType<typeof report>);
 await expect(page.getByRole('alert')).toContainText('proof অসম্পূর্ণ');
 await expect(page.getByText('Partial Return — Document-wise Cost Ceiling (unposted)')).toHaveCount(0);
});


test('GL05AI mobile Owner separately sees physically proven cost and recorded money, never settlement',async({page})=>{
 const r=report();
 const d=r.partialDocumentCostReview.documents[0];
 expect(r.partialDocumentCostReview.status).toBe('PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 const view={...r,partialDocumentMoneyReview:{
  mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',
  originalTrackedPairMatched:true,independentRefundSettlementVerified:false,
  receivableOffsetVerified:false,inventoryAssetReconciled:false,
  sourceLockedJournalVerified:false,canPostJournal:false,
  recordedCreditTotalMinor:'800',recordedRefundTotalMinor:'200',
  physicalCostTotalMinor:d.allocatedCostMinor,remainingCreditUnprovenMinor:'600',
  documents:[{documentId:d.documentId,physicalCostMinor:d.allocatedCostMinor,
   restockedPieces:d.restockedPieces,recordedCreditMinor:'800',
   recordedRefundMinor:'200',creditLessRecordedRefundMinor:'600',
   refundRecordId:randomUUID(),refundMethod:'CASH'}],blockers:[]}};
 await mount(page,view as unknown as ReturnType<typeof report>);
 await page.getByText('Partial Return — Document Credit and Recorded Refund (unsettled)').click();
 const panel=page.getByRole('group',{name:'partial document money source review'});
 await expect(panel).toContainText('DOCUMENT_SOURCE_MATCHED_UNSETTLED');
 await expect(panel).toContainText('Credit ৳8.00');
 await expect(panel).toContainText('Recorded refund ৳2.00');
 await expect(panel).toContainText('Physical cost ৳0.50');
 await expect(panel).toContainText('Difference ৳6.00');
 await expect(panel).toContainText('Posting: OFF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-
  document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('GL05AI tampered recorded money or posting grant is discarded by strict Owner UI',async({page})=>{
 const r=report();const d=r.partialDocumentCostReview.documents[0];
 const invalid={...r,partialDocumentMoneyReview:{
  mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',
  originalTrackedPairMatched:true,independentRefundSettlementVerified:false,
  receivableOffsetVerified:false,inventoryAssetReconciled:false,
  sourceLockedJournalVerified:false,canPostJournal:false,
  recordedCreditTotalMinor:'800',recordedRefundTotalMinor:'200',
  physicalCostTotalMinor:d.allocatedCostMinor,remainingCreditUnprovenMinor:'600',
  documents:[{documentId:d.documentId,physicalCostMinor:d.allocatedCostMinor,
   restockedPieces:d.restockedPieces,recordedCreditMinor:'800',
   recordedRefundMinor:'250',creditLessRecordedRefundMinor:'600',
   refundRecordId:randomUUID(),refundMethod:'CASH'}],blockers:[]}};
 await mount(page,invalid as unknown as ReturnType<typeof report>);
 await expect(page.getByRole('alert')).toContainText('proof অসম্পূর্ণ');
 await expect(page.getByText('Partial Return — Document Credit and Recorded Refund (unsettled)')).toHaveCount(0);
});


test('GL05AK mobile shows only unposted physical GL direction with merchant credit separate',async({page})=>{
 const r=report(),doc=r.partialDocumentCostReview.documents[0];
 const money={mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
  status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',originalTrackedPairMatched:true,
  independentRefundSettlementVerified:false,receivableOffsetVerified:false,
  inventoryAssetReconciled:false,sourceLockedJournalVerified:false,canPostJournal:false,
  recordedCreditTotalMinor:'800',recordedRefundTotalMinor:'200',
  physicalCostTotalMinor:doc.allocatedCostMinor,remainingCreditUnprovenMinor:'600',
  documents:[{documentId:doc.documentId,physicalCostMinor:doc.allocatedCostMinor,
   restockedPieces:doc.restockedPieces,recordedCreditMinor:'800',
   recordedRefundMinor:'200',creditLessRecordedRefundMinor:'600',
   refundRecordId:randomUUID(),refundMethod:'CASH'}],blockers:[]};
 const adjustment={mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED',
  status:'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED',invoiceId:invoice,
  originalBookedCogsMinor:'100',physicalAssetDebitMinor:doc.allocatedCostMinor,
  cogsExpenseCreditMinor:doc.allocatedCostMinor,
  documentedCreditMinor:'800',recordedRefundMinor:'200',
  unprovenCreditRemainderMinor:'600',
  lines:[{documentId:doc.documentId,restockedPieces:doc.restockedPieces,
   inventoryAssetDebitMinor:doc.allocatedCostMinor,
   cogsExpenseCreditMinor:doc.allocatedCostMinor,
   documentedCreditMinor:'800',recordedRefundMinor:'200',
   creditLessRecordedRefundMinor:'600'}],blockers:[],
  independentSettlementVerified:false,receivableAndTaxSplitVerified:false,
  chartAccountMappingVerified:false,accountingPeriodOpenVerified:false,
  inventoryAssetReconciled:false,originalAndReturnSourceLocked:false,canPostJournal:false};
 await mount(page,{...r,partialDocumentMoneyReview:money,
  partialAdjustmentReview:adjustment} as unknown as ReturnType<typeof report>);
 await page.getByText('Partial Return — Journal Direction (not posted)').click();
 const panel=page.getByRole('group',{name:'partial Return unposted GL direction'});
 await expect(panel).toContainText('DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED');
 await expect(panel).toContainText('Inventory Asset DEBIT candidate ৳0.50');
 await expect(panel).toContainText('COGS Expense CREDIT candidate ৳0.50');
 await expect(panel).toContainText('Recorded credit ৳8.00');
 await expect(panel).toContainText('Recorded refund (not settled) ৳2.00');
 await expect(panel).toContainText('Posting: OFF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-
  document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('GL05AK forged GL direction amount or posting privilege is rejected by Owner UI',async({page})=>{
 const r=report(),doc=r.partialDocumentCostReview.documents[0];
 const m={mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
  status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',originalTrackedPairMatched:true,
  independentRefundSettlementVerified:false,receivableOffsetVerified:false,
  inventoryAssetReconciled:false,sourceLockedJournalVerified:false,canPostJournal:false,
  recordedCreditTotalMinor:'800',recordedRefundTotalMinor:'200',
  physicalCostTotalMinor:doc.allocatedCostMinor,remainingCreditUnprovenMinor:'600',
  documents:[{documentId:doc.documentId,physicalCostMinor:doc.allocatedCostMinor,
   restockedPieces:doc.restockedPieces,recordedCreditMinor:'800',
   recordedRefundMinor:'200',creditLessRecordedRefundMinor:'600',
   refundRecordId:randomUUID(),refundMethod:'CASH'}],blockers:[]};
 const a={mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED',
  status:'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED',invoiceId:invoice,
  originalBookedCogsMinor:'100',physicalAssetDebitMinor:'60',
  cogsExpenseCreditMinor:'60',documentedCreditMinor:'800',
  recordedRefundMinor:'200',unprovenCreditRemainderMinor:'600',
  lines:[{documentId:doc.documentId,restockedPieces:doc.restockedPieces,
   inventoryAssetDebitMinor:'60',cogsExpenseCreditMinor:'60',
   documentedCreditMinor:'800',recordedRefundMinor:'200',
   creditLessRecordedRefundMinor:'600'}],blockers:[],
  independentSettlementVerified:false,receivableAndTaxSplitVerified:false,
  chartAccountMappingVerified:false,accountingPeriodOpenVerified:false,
  inventoryAssetReconciled:false,originalAndReturnSourceLocked:false,canPostJournal:false};
 await mount(page,{...r,partialDocumentMoneyReview:m,
  partialAdjustmentReview:a} as unknown as ReturnType<typeof report>);
 await expect(page.getByRole('alert')).toContainText('proof অসম্পূর্ণ');
 await expect(page.getByText('Partial Return — Journal Direction (not posted)')).toHaveCount(0);
});


test('GL05AN mobile renders recorded due separately from unsettled tax and GL',async({page})=>{
 const r=report(),doc=r.partialDocumentCostReview.documents[0];
 const m={mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
  status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',originalTrackedPairMatched:true,
  independentRefundSettlementVerified:false,receivableOffsetVerified:false,
  inventoryAssetReconciled:false,sourceLockedJournalVerified:false,canPostJournal:false,
  recordedCreditTotalMinor:'400',recordedRefundTotalMinor:'0',
  physicalCostTotalMinor:doc.allocatedCostMinor,remainingCreditUnprovenMinor:'400',
  documents:[{documentId:doc.documentId,physicalCostMinor:doc.allocatedCostMinor,
   restockedPieces:doc.restockedPieces,recordedCreditMinor:'400',
   recordedRefundMinor:'0',creditLessRecordedRefundMinor:'400',
   refundRecordId:null,refundMethod:null}],blockers:[]};
 const a={mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED',
  status:'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED',invoiceId:invoice,
  originalBookedCogsMinor:'100',physicalAssetDebitMinor:doc.allocatedCostMinor,
  cogsExpenseCreditMinor:doc.allocatedCostMinor,
  documentedCreditMinor:'400',recordedRefundMinor:'0',unprovenCreditRemainderMinor:'400',
  lines:[{documentId:doc.documentId,restockedPieces:doc.restockedPieces,
   inventoryAssetDebitMinor:doc.allocatedCostMinor,cogsExpenseCreditMinor:doc.allocatedCostMinor,
   documentedCreditMinor:'400',recordedRefundMinor:'0',creditLessRecordedRefundMinor:'400'}],
  blockers:[],independentSettlementVerified:false,receivableAndTaxSplitVerified:false,
  chartAccountMappingVerified:false,accountingPeriodOpenVerified:false,
  inventoryAssetReconciled:false,originalAndReturnSourceLocked:false,canPostJournal:false};
 const financial={mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED',
  status:'RECORDED_DUE_CANDIDATE_UNPOSTED',taxStatus:'SOURCE_REQUIRES_PRIVILEGED_READBACK',
  invoiceTotalMinor:'800',invoicePaidMinor:'200',documentCreditMinor:'400',
  recordedRefundMinor:'0',remainingRecordedInvoiceMinor:'400',
  remainingRecordedPaymentMinor:'200',remainingRecordedDueMinor:'200',
  originalTaxMinor:null,taxAllocationMinor:null,receivableJournalVerified:false,
  independentRefundSettlementVerified:false,taxAdjustmentPosted:false,
  canPostJournal:false,blockers:[]};
 await mount(page,{...r,partialDocumentMoneyReview:m,partialAdjustmentReview:a,
  partialTaxReceivableReview:financial} as unknown as ReturnType<typeof report>);
 await page.getByText('Partial Return — Tax & Remaining Due (read-only)').click();
 const panel=page.getByRole('group',{name:'partial return tax and receivable review'});
 await expect(panel).toContainText('Candidate remaining due ৳2.00');
 await expect(panel).toContainText('Remaining invoice ৳4.00');
 await expect(panel).toContainText('Net recorded payment ৳2.00');
 await expect(panel).toContainText('SOURCE_REQUIRES_PRIVILEGED_READBACK');
 await expect(panel).toContainText('Posting: OFF');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-
  document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
test('GL05AN forged due or posting grant is rejected before display',async({page})=>{
 const r=report();
 const forged={...r,partialTaxReceivableReview:{
  mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED',
  status:'RECORDED_DUE_CANDIDATE_UNPOSTED',taxStatus:'ZERO_TAX_ORIGINAL_MATCHED',
  invoiceTotalMinor:'800',invoicePaidMinor:'200',documentCreditMinor:'400',
  recordedRefundMinor:'0',remainingRecordedInvoiceMinor:'400',
  remainingRecordedPaymentMinor:'200',remainingRecordedDueMinor:'201',
  originalTaxMinor:'0',taxAllocationMinor:null,receivableJournalVerified:false,
  independentRefundSettlementVerified:false,taxAdjustmentPosted:false,
  canPostJournal:true,blockers:[]}};
 await mount(page,forged as unknown as ReturnType<typeof report>);
 await expect(page.getByRole('alert')).toContainText('proof অসম্পূর্ণ');
 await expect(page.getByText('Partial Return — Tax & Remaining Due (read-only)')).toHaveCount(0);
});
