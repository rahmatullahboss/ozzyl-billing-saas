import{test}from'node:test';
import assert from'node:assert/strict';
import{projectGrnApJournalReadback,attachRecomputedGrnApDigest,attachGrnApJournalReceipt,projectGrnApRecordedAdjustments,projectGrnApReturnCarryingCost,type GrnApReadbackRow}from'../src/retail/gl-grn-ap-journal-readback.js';
const receipt='11111111-1111-4111-8111-111111111111',payable='22222222-2222-4222-8222-222222222222';
const journal='33333333-3333-4333-8333-333333333333',asset='44444444-4444-4444-8444-444444444444',ap='55555555-5555-4555-8555-555555555555';
const lines=[
 {lineId:'inventory-grn-debit',side:'DEBIT',accountKind:'ASSET',
  accountId:asset,accountRevision:'1',amountMinor:'1000'},
 {lineId:'supplier-ap-credit',side:'CREDIT',accountKind:'LIABILITY',
  accountId:ap,accountRevision:'2',amountMinor:'1000'}];
const base=():GrnApReadbackRow=>({
 receiptId:receipt,receiptTotalMinor:'1000',payableId:payable,payableAmountMinor:'1000',
 paymentCount:'0',returnCount:'0',journalId:journal,
 journalSourceKind:'PURCHASE_GRN_AP_VERIFIED',journalSourceId:receipt,
 journalSourceDigest:'a'.repeat(64),journalReceiptDigest:'b'.repeat(64),
 journalDay:'2026-12-08',journalDebitMinor:'1000',journalCreditMinor:'1000',
 journalLines:lines,auditCount:'1',auditExactMatch:true
});
test('GL05AZ stored audit/amount match NEVER certifies independent source/bank/permission',()=>{
 const value=projectGrnApJournalReadback(receipt,base());
 assert.equal(value.status,'STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED');
 assert.equal(value.bookedAmountAndStoredAuditMatch,true);
 assert.equal(value.currentSourceDigestRecomputed,false);
 assert.equal(value.journalReceiptIndependentlyRecomputed,false);
 assert.equal(value.supplierBankDisbursementVerified,false);
 assert.equal(value.fullSourceToJournalReconciliationCertified,false);
 assert.equal(value.canPostJournal,false);
 assert.equal(value.journal?.debitMinor,'1000');
});
test('GL05AZ missing receipt and recorded payable without journal are distinct',()=>{
 const noSource=base();Object.assign(noSource,{receiptId:null,receiptTotalMinor:null,
 payableId:null,payableAmountMinor:null,journalId:null,journalSourceKind:null,
 journalSourceId:null,journalSourceDigest:null,journalReceiptDigest:null,
 journalDay:null,journalDebitMinor:null,journalCreditMinor:null,
 journalLines:null,auditCount:'0',auditExactMatch:false});
 assert.equal(projectGrnApJournalReadback(receipt,noSource).status,'RECEIPT_NOT_FOUND');
 const pending={...noSource,receiptId:receipt,receiptTotalMinor:'1000',
  payableId:payable,payableAmountMinor:'1000'};
 assert.equal(projectGrnApJournalReadback(receipt,pending).status,'RECORDED_AP_JOURNAL_NOT_POSTED');
 assert.equal(projectGrnApJournalReadback(receipt,{...pending,payableId:null,payableAmountMinor:null}).status,'RECEIPT_AP_MISSING');
});
test('GL05AZ mismatch/forged journal or audit never passes',()=>{
 for(const patch of [
  {auditExactMatch:false},{auditCount:'0'},
  {journalDebitMinor:'900'},{journalCreditMinor:'900'},
  {journalSourceKind:'INVOICE_ISSUED'},
  {journalSourceId:payable},{journalLines:[lines[0],lines[0]]},
  {journalLines:[{...lines[0],accountKind:'LIABILITY'},lines[1]]},
  {payableAmountMinor:'1200'}
 ]){
  const value=projectGrnApJournalReadback(receipt,{...base(),...patch});
  assert.equal(value.status,'STORED_JOURNAL_AUDIT_CONFLICT');
  assert.equal(value.bookedAmountAndStoredAuditMatch,false);
 }
});
test('GL05AZ post-booking payment/return flags uncompensated adjustments',()=>{
 for(const patch of [{paymentCount:'1'},{returnCount:'2'}]){
  const v=projectGrnApJournalReadback(receipt,{...base(),...patch});
  assert.equal(v.status,'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED');
  assert.equal(v.bookedAmountAndStoredAuditMatch,true);
  assert.equal(v.adjustmentsCovered,false);
  assert.equal(v.canPostJournal,false);
 }
});
test('GL05AZ rejects malformed source or orphan journal instead of fabricating proof',()=>{
 for(const patch of [
  {receiptId:payable},{receiptTotalMinor:'-10'},{payableId:'not-uuid'},
  {paymentCount:'nan'},{auditCount:'2'},{journalSourceDigest:'0'},
  {journalDay:'yesterday'}
 ]){
  assert.throws(()=>projectGrnApJournalReadback(receipt,{...base(),...patch}));
 }
 const missing={...base(),journalId:null,auditCount:'1'};
 assert.throws(()=>projectGrnApJournalReadback(receipt,missing),/GL05AZ_ORPHAN_AUDIT/);
});


test('GL05BA independently recomputed source digest matches but never certifies AP settlement',()=>{
 const row=base(),initial=projectGrnApJournalReadback(receipt,row);
 const actual=attachRecomputedGrnApDigest(initial,{
  sourceVerified:true,recomputedDigest:'a'.repeat(64),storedDigest:'a'.repeat(64),
  digestMatches:true,sourceAmountMinor:'1000',sourceEventCount:'1',reason:null});
 assert.equal(actual.status,'POSTED_GRN_SOURCE_DIGEST_MATCHED');
 assert.equal(actual.currentSourceDigestRecomputed,true);
 assert.equal(actual.currentSourceDigestMatches,true);
 assert.equal(actual.currentSourceEventCount,'1');
 assert.equal(actual.supplierBankDisbursementVerified,false);
 assert.equal(actual.journalReceiptIndependentlyRecomputed,false);
 assert.equal(actual.supplierApAccountBalanceCertified,false);
 assert.equal(actual.canPostJournal,false);
});
test('GL05BA post-source hash mismatch and missing evidence never look matched',()=>{
 const initial=projectGrnApJournalReadback(receipt,base());
 const altered=attachRecomputedGrnApDigest(initial,{
  sourceVerified:true,recomputedDigest:'b'.repeat(64),storedDigest:'a'.repeat(64),
  digestMatches:false,sourceAmountMinor:'1000',sourceEventCount:'1',
  reason:'STORED_SOURCE_DIGEST_MISMATCH'});
 assert.equal(altered.status,'POSTED_GRN_SOURCE_DIGEST_MISMATCH');
 assert.equal(altered.currentSourceDigestMatches,false);
 const missing=attachRecomputedGrnApDigest(initial,{
  sourceVerified:false,recomputedDigest:null,storedDigest:'a'.repeat(64),
  digestMatches:false,sourceAmountMinor:null,sourceEventCount:'0',
  reason:'PHYSICAL_COGS_EVIDENCE_CONFLICT'});
 assert.equal(missing.status,'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED');
 assert.equal(missing.currentSourceDigestRecomputed,false);
});
test('GL05BA forged recompute booleans, amounts, counts and digest rejected',()=>{
 const original=projectGrnApJournalReadback(receipt,base());
 const valid={sourceVerified:true,recomputedDigest:'a'.repeat(64),
  storedDigest:'a'.repeat(64),digestMatches:true,sourceAmountMinor:'1000',
  sourceEventCount:'1',reason:null};
 for(const broken of [
  {sourceVerified:false},{sourceEventCount:'999'},
  {sourceAmountMinor:'-1000'},{recomputedDigest:'not-sha'},
  {digestMatches:false,reason:null,storedDigest:'b'.repeat(64)},
  {sourceVerified:false,sourceEventCount:'0',sourceAmountMinor:null,
   recomputedDigest:null,digestMatches:true}
 ]){
  const candidate={...valid,...broken};
  if(broken.storedDigest){
   const result=attachRecomputedGrnApDigest(original,candidate);
   assert.equal(result.currentSourceDigestMatches,false);
  }else assert.throws(()=>attachRecomputedGrnApDigest(original,candidate));
 }
});

test('GL05BB source plus journal receipt SHA and stored audit match without financial posting',()=>{
 const source=attachRecomputedGrnApDigest(projectGrnApJournalReadback(receipt,base()),{
  sourceVerified:true,recomputedDigest:'a'.repeat(64),storedDigest:'a'.repeat(64),
  digestMatches:true,sourceAmountMinor:'1000',sourceEventCount:'1',reason:null});
 const journalProof={journalFound:true,recomputedReceiptDigest:'b'.repeat(64),
  storedReceiptDigest:'b'.repeat(64),receiptDigestMatches:true,
  storedSourceDigest:'a'.repeat(64),bookedAmountMinor:'1000',
  auditCount:'1',auditMatches:true,journalLinesValid:true,reason:null};
 const verified=attachGrnApJournalReceipt(source,journalProof);
 assert.equal(verified.status,'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED');
 assert.equal(verified.journalReceiptIndependentlyRecomputed,true);
 assert.equal(verified.journalReceiptMatches,true);
 assert.equal(verified.journalReceiptAuditMatches,true);
 assert.equal(verified.supplierBankDisbursementVerified,false);
 assert.equal(verified.canPostJournal,false);
 const changed=attachGrnApJournalReceipt(source,{...journalProof,
  recomputedReceiptDigest:'c'.repeat(64),receiptDigestMatches:false,
  reason:'JOURNAL_RECEIPT_SHA256_MISMATCH'});
 assert.equal(changed.status,'POSTED_GRN_JOURNAL_RECEIPT_MISMATCH');
 assert.equal(changed.journalReceiptMatches,false);
 const corrupted=attachGrnApJournalReceipt(source,{...journalProof,
  recomputedReceiptDigest:null,receiptDigestMatches:false,
  journalLinesValid:false,reason:'JOURNAL_LINE_SNAPSHOT_INVALID'});
 assert.equal(corrupted.status,'POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID');
 assert.equal(corrupted.journalReceiptMatches,false);
 for(const tampered of [
  {journalFound:false},{auditCount:'2'},{auditMatches:true,auditCount:'0'},
  {storedReceiptDigest:'c'.repeat(64)},
  {storedSourceDigest:'c'.repeat(64)},{bookedAmountMinor:'999'},
  {recomputedReceiptDigest:'corrupt'},
  {reason:'untrusted space'}
 ]){
  assert.throws(()=>attachGrnApJournalReceipt(source,{...journalProof,...tampered}));
 }
});


test('GL05BC recorded payment, return and refund allocation never certify bank or journal',()=>{
 const baseRead=projectGrnApJournalReadback(receipt,{...base(),paymentCount:'1',returnCount:'1'});
 const value=projectGrnApRecordedAdjustments(baseRead,{
  receiptFound:true,payableFound:true,sourceConsistent:true,scanOverflow:false,
  paymentCount:'1',returnCount:'1',refundReceiptCount:'1',
  originalMinor:'1000',recordedPaymentMinor:'100',returnCreditMinor:'1000',
  apOffsetMinor:'900',refundReceivableMinor:'100',
  recordedRefundReceiptMinor:'50',recordedDueMinor:'0',
  reason:'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED'});
 assert.equal(value.status,'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED');
 assert.equal(value.recordedDueMinor,'0');
 assert.equal(value.recordedRefundReceiptMinor,'50');
 assert.equal(value.bankOrCashDisbursementVerified,false);
 assert.equal(value.supplierRefundReceiptBankVerified,false);
 assert.equal(value.compensatingJournalVerified,false);
 assert.equal(value.supplierApAccountBalanceCertified,false);
 assert.equal(value.canPostJournal,false);
});
test('GL05BC supplier recorded evidence without adjustment has no verified disbursement',()=>{
 const v=projectGrnApRecordedAdjustments(projectGrnApJournalReadback(receipt,base()),{
  receiptFound:true,payableFound:true,sourceConsistent:true,scanOverflow:false,
  paymentCount:'0',returnCount:'0',refundReceiptCount:'0',
  originalMinor:'1000',recordedPaymentMinor:'0',returnCreditMinor:'0',
  apOffsetMinor:'0',refundReceivableMinor:'0',recordedRefundReceiptMinor:'0',
  recordedDueMinor:'1000',reason:'NO_RECORDED_ADJUSTMENTS'});
 assert.equal(v.status,'NO_RECORDED_ADJUSTMENTS');
 assert.equal(v.recordedDueMinor,'1000');
 assert.equal(v.bankOrCashDisbursementVerified,false);
});
test('GL05BC source conflict or scan overflow hides partial financial amounts',()=>{
 const b=projectGrnApJournalReadback(receipt,{...base(),paymentCount:'1'});
 const invalid={receiptFound:true,payableFound:true,
  sourceConsistent:false,scanOverflow:false,paymentCount:'1',returnCount:'0',
  refundReceiptCount:'0',originalMinor:null,recordedPaymentMinor:null,
  returnCreditMinor:null,apOffsetMinor:null,refundReceivableMinor:null,
  recordedRefundReceiptMinor:null,recordedDueMinor:null,
  reason:'PAYMENT_SOURCE_CONFLICT'};
 const result=projectGrnApRecordedAdjustments(b,invalid);
 assert.equal(result.status,'ADJUSTMENT_SOURCE_CONFLICT');
 assert.equal(result.recordedPaymentMinor,null);
 assert.equal(projectGrnApRecordedAdjustments(b,{...invalid,scanOverflow:true,
  reason:'PAYMENT_SCAN_OVERFLOW'}).status,'SOURCE_SCAN_OVERFLOW');
 for(const patch of [
  {sourceConsistent:true},{recordedDueMinor:'1000'},
  {paymentCount:'2'},{returnCount:'1001'},{refundReceiptCount:'1001'},
  {reason:'malicious untrusted content'},{paymentCount:'-1'}
 ])assert.throws(()=>projectGrnApRecordedAdjustments(b,{...invalid,...patch}));
});
test('GL05BC exact split and payable recorded due must be numerically valid',()=>{
 const b=projectGrnApJournalReadback(receipt,{...base(),paymentCount:'1',returnCount:'1'});
 const valid={receiptFound:true,payableFound:true,sourceConsistent:true,
  scanOverflow:false,paymentCount:'1',returnCount:'1',refundReceiptCount:'1',
  originalMinor:'1000',recordedPaymentMinor:'100',returnCreditMinor:'1000',
  apOffsetMinor:'900',refundReceivableMinor:'100',
  recordedRefundReceiptMinor:'50',recordedDueMinor:'0',
  reason:'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED'};
 for(const bad of [
  {originalMinor:'1001'},{recordedPaymentMinor:'200'},
  {apOffsetMinor:'1000'},{recordedRefundReceiptMinor:'110'},
  {recordedDueMinor:'1'},{reason:'NO_RECORDED_ADJUSTMENTS'}
 ])assert.throws(()=>projectGrnApRecordedAdjustments(b,{...valid,...bad}));
});


test('GL05BD verified carrying cost is distinct from supplier credit and never financial settlement',()=>{
 const baseProof=projectGrnApJournalReadback(receipt,{...base(),returnCount:'1'});
 const adj=projectGrnApRecordedAdjustments(baseProof,{
  receiptFound:true,payableFound:true,sourceConsistent:true,scanOverflow:false,
  paymentCount:'0',returnCount:'1',refundReceiptCount:'0',originalMinor:'1000',
  recordedPaymentMinor:'0',returnCreditMinor:'950',apOffsetMinor:'950',
  refundReceivableMinor:'0',recordedRefundReceiptMinor:'0',recordedDueMinor:'50',
  reason:'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED'});
 const proof={receiptFound:true,payableFound:true,sourceConsistent:true,
  scanOverflow:false,returnCount:'1',verifiedReturnCount:'1',
  returnCreditMinor:'950',verifiedCarryingCostMinor:'1000',
  carryingCostMinusCreditMinor:'50',
  reason:'CARRYING_COST_CREDIT_VARIANCE_REVIEW_REQUIRED'};
 const result=projectGrnApReturnCarryingCost(adj,proof);
 assert.equal(result.status,'CARRYING_COST_CREDIT_VARIANCE');
 assert.equal(result.verifiedCarryingCostMinor,'1000');
 assert.equal(result.returnCreditMinor,'950');
 assert.equal(result.carryingCostMinusCreditMinor,'50');
 assert.equal(result.supplierCreditIsNotInventoryCost,true);
 assert.equal(result.costVarianceIsNotProfit,true);
 assert.equal(result.supplierReturnCompensatingJournalVerified,false);
 assert.equal(result.bankOrCashDisbursementVerified,false);
 assert.equal(result.canPostJournal,false);
 for(const tamper of [
  {returnCreditMinor:'951'},
  {verifiedCarryingCostMinor:'999'},
  {carryingCostMinusCreditMinor:'51'},
  {verifiedReturnCount:'0'},
  {returnCount:'2'},
  {reason:'INVALID SPACES'},
  {scanOverflow:true}
 ])assert.throws(()=>projectGrnApReturnCarryingCost(adj,{...proof,...tamper}));
});
test('GL05BD unproven carrying cost hides all amounts, no fake profit',()=>{
 const baseProof=projectGrnApJournalReadback(receipt,{...base(),returnCount:'1'});
 const adj=projectGrnApRecordedAdjustments(baseProof,{
  receiptFound:true,payableFound:true,sourceConsistent:true,scanOverflow:false,
  paymentCount:'0',returnCount:'1',refundReceiptCount:'0',originalMinor:'1000',
  recordedPaymentMinor:'0',returnCreditMinor:'1000',apOffsetMinor:'1000',
  refundReceivableMinor:'0',recordedRefundReceiptMinor:'0',recordedDueMinor:'0',
  reason:'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED'});
 const unknown={receiptFound:true,payableFound:true,sourceConsistent:false,
  scanOverflow:false,returnCount:'1',verifiedReturnCount:'0',
  returnCreditMinor:null,verifiedCarryingCostMinor:null,
  carryingCostMinusCreditMinor:null,reason:'RETURN_CARRYING_COST_UNVERIFIED'};
 const s=projectGrnApReturnCarryingCost(adj,unknown);
 assert.equal(s.status,'SOURCE_UNVERIFIED');
 assert.equal(s.verifiedCarryingCostMinor,null);
 assert.equal(s.carryingCostMinusCreditMinor,null);
 assert.equal(s.supplierReturnCompensatingJournalVerified,false);
 for(const tamper of [
  {returnCreditMinor:'1000'},
  {verifiedCarryingCostMinor:'1000'},
  {carryingCostMinusCreditMinor:'0'},
  {verifiedReturnCount:'2'},
  {reason:'spoofed value'}
 ])assert.throws(()=>projectGrnApReturnCarryingCost(adj,{...unknown,...tamper}));
});

test('GL05BA no journal or uncompensated supplier payment never becomes certified',()=>{
 const withPayment=projectGrnApJournalReadback(receipt,{
  ...base(),paymentCount:'1'});
 const settled=attachRecomputedGrnApDigest(withPayment,{
  sourceVerified:true,recomputedDigest:'a'.repeat(64),storedDigest:'a'.repeat(64),
  digestMatches:true,sourceAmountMinor:'1000',sourceEventCount:'1',reason:null});
 assert.equal(settled.status,'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED');
 assert.equal(settled.currentSourceDigestMatches,false);
 assert.equal(settled.canPostJournal,false);
});
