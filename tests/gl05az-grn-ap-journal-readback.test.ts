import{test}from'node:test';
import assert from'node:assert/strict';
import{projectGrnApJournalReadback,type GrnApReadbackRow}from'../src/retail/gl-grn-ap-journal-readback.js';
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
