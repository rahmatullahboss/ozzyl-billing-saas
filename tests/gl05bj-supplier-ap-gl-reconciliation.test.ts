import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSupplierApGlReconciliation} from '../src/retail/gl-supplier-ap-reconciliation.js';
const receipt='33333333-3333-4333-8333-333333333333';
const base={
 status:'RECORDED_NONCASH_NOT_BANK_VERIFIED' as const,
 sourceConsistent:true,linkedJournalsValid:true,
 originalMinor:'500',recordedDueMinor:'0',postedApRemainingMinor:'100',
 operationalGlGapMinor:'100',recordedNoncashMinor:'100',refundClaimRemainingMinor:'40',
 sourcePaymentCount:'2',sourceReturnCount:'2',sourceRefundCount:'1',
 linkedJournalCount:'5',missingCashJournalCount:'0',missingReturnJournalCount:'0',
 missingRefundJournalCount:'0',reason:'RECORDED_NONCASH_NOT_BANK_VERIFIED'
};
test('GL05BJ: true linked recorded-only bank gap never becomes bank settlement',()=>{
 const r=projectSupplierApGlReconciliation(receipt,base);
 assert.equal(r.mode,'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY');
 assert.equal(r.linkedJournalEvidenceMatches,true);
 assert.equal(r.bankSettlementVerified,false);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.operationalGlGapMinor,'100');
});
test('GL05BJ: incomplete compensating journal remains visibly incomplete',()=>{
 const r=projectSupplierApGlReconciliation(receipt,{
 ...base,status:'COMPENSATING_JOURNALS_INCOMPLETE' as const,
 linkedJournalsValid:false,missingReturnJournalCount:'2',reason:'COMPENSATING_JOURNALS_INCOMPLETE'
 });
 assert.equal(r.linkedJournalEvidenceMatches,false);
 assert.equal(r.counts.missingReturn,'2');
});
test('GL05BJ: money, counts, status and fake permissions fail closed',()=>{
 const bad=[
  {originalMinor:'-1'},{postedApRemainingMinor:'1000'},
  {operationalGlGapMinor:'99'},{recordedNoncashMinor:'101'},
  {linkedJournalCount:'not-a-number'},{sourcePaymentCount:'3004'},
  {status:'BANK_VERIFIED'},{reason:'bad reason'},
  {linkedJournalsValid:true,missingCashJournalCount:'1'},
  {status:'LINKED_RECORDED_CASH_JOURNALS_RECONCILED'},
 ];
 for(const item of bad)assert.throws(()=>projectSupplierApGlReconciliation(receipt,{
  ...base,...item
 } as typeof base),/GL05BJ_/);
 assert.throws(()=>projectSupplierApGlReconciliation('not-a-receipt',base),/GL05BJ_/);
});
