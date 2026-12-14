import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPartialTaxReceivableReview} from '../src/retail/gl-partial-tax-receivable-review.js';
import type {ReturnSource} from '../src/retail/gl-return-cogs-source.js';
import type {PartialDocumentMoneyReview} from '../src/retail/gl-partial-return-document-money.js';
import type {PartialAdjustmentReview} from '../src/retail/gl-partial-return-adjustment-review.js';

const financial={invoiceTotalMinor:'800',invoicePaidMinor:'200',
 invoiceDiscountMinor:'0',lineGrossMinor:'800',lineCount:'1',
 taxSnapshotCount:'1',taxSubtotalMinor:'800',taxMinor:'0',taxTotalMinor:'800',
 taxRateBps:'0',taxPolicyVersion:'1',taxCalculationMode:'EXCLUSIVE'};
const invoice='831a0000-0000-4000-8000-000000000001';
const header={originalInvoiceTotalMinor:'800',originalPaidMinor:'200',
 originalCollectedMinor:'200',recordedRefundMinor:'0',documentCreditMinor:'400'};
const baseSource={invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,
 invoiceFinancialSource:financial,recordedRefundSource:header} as unknown as ReturnSource;
const money={status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',blockers:[],
 canPostJournal:false,recordedCreditTotalMinor:'400',recordedRefundTotalMinor:'0'} as unknown as PartialDocumentMoneyReview;
const adjustment={status:'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED',
 documentedCreditMinor:'400',recordedRefundMinor:'0',blockers:[],
 canPostJournal:false} as unknown as PartialAdjustmentReview;
const run=(source:ReturnSource=baseSource,m:PartialDocumentMoneyReview=money,
 a:PartialAdjustmentReview=adjustment)=>assessPartialTaxReceivableReview(source,m,a);
const source=(changes:Record<string,unknown>,sourceChanges:Record<string,unknown>={})=>({
 ...baseSource,...sourceChanges,invoiceFinancialSource:{...financial,...changes}
}) as ReturnSource;

test('GL05AN exact zero-tax recorded receivable candidate, never posted',()=>{
 const r=run();
 assert.equal(r.status,'RECORDED_DUE_CANDIDATE_UNPOSTED');
 assert.equal(r.taxStatus,'ZERO_TAX_ORIGINAL_MATCHED');
 assert.deepEqual([r.invoiceTotalMinor,r.invoicePaidMinor,r.documentCreditMinor,
  r.recordedRefundMinor,r.remainingRecordedInvoiceMinor,
  r.remainingRecordedPaymentMinor,r.remainingRecordedDueMinor],
  ['800','200','400','0','400','200','200']);
 assert.equal(r.originalTaxMinor,'0');
 assert.equal(r.taxAllocationMinor,null);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.independentRefundSettlementVerified,false);
 assert.equal(r.taxAdjustmentPosted,false);
 assert.equal(r.receivableJournalVerified,false);
 assert.equal(r.blockers.length,0);
});
test('GL05AN valid tax snapshot never invents return-specific tax allocation',()=>{
 const s=source({invoiceTotalMinor:'1100',invoicePaidMinor:'600',
  lineGrossMinor:'1000',taxSubtotalMinor:'1000',taxMinor:'100',
  taxTotalMinor:'1100',taxRateBps:'1000'},
  {recordedRefundSource:{...header,originalInvoiceTotalMinor:'1100',
   originalPaidMinor:'600',originalCollectedMinor:'600',
   recordedRefundMinor:'100',documentCreditMinor:'550'}});
 const m={...money,recordedCreditTotalMinor:'550',recordedRefundTotalMinor:'100'} as PartialDocumentMoneyReview;
 const a={...adjustment,documentedCreditMinor:'550',recordedRefundMinor:'100'} as PartialAdjustmentReview;
 const r=run(s,m,a);
 assert.equal(r.status,'RECORDED_DUE_CANDIDATE_UNPOSTED');
 assert.equal(r.taxStatus,'ORIGINAL_TAX_MATCHED_SPLIT_UNALLOCATED');
 assert.equal(r.remainingRecordedDueMinor,'50');
 assert.equal(r.originalTaxMinor,'100');
 assert.equal(r.taxAllocationMinor,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05AN app cannot read protected tax snapshot; due is still read-only',()=>{
 const r=run(source({taxSnapshotCount:null,taxSubtotalMinor:null,taxMinor:null,
  taxTotalMinor:null,taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null}));
 assert.equal(r.status,'RECORDED_DUE_CANDIDATE_UNPOSTED');
 assert.equal(r.remainingRecordedDueMinor,'200');
 assert.equal(r.taxStatus,'SOURCE_REQUIRES_PRIVILEGED_READBACK');
 assert.equal(r.originalTaxMinor,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05AN missing snapshot does not invent zero-tax certification',()=>{
 const r=run(source({taxSnapshotCount:'0',taxSubtotalMinor:null,taxMinor:null,
  taxTotalMinor:null,taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null}));
 assert.equal(r.status,'RECORDED_DUE_CANDIDATE_UNPOSTED');
 assert.equal(r.taxStatus,'SNAPSHOT_ABSENT');
 assert.equal(r.originalTaxMinor,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05AN conflicts, invalid tax snapshot, and negative remaining due fail closed',()=>{
 for(const [name,s] of [
  ['forged tax',source({taxMinor:'1'})],
  ['stale discount',source({invoiceDiscountMinor:'50'})],
  ['bad snapshot cardinality',source({taxSnapshotCount:'2'})],
  ['overpayment',source({invoicePaidMinor:'900'})],
  ['negative due',source({invoicePaidMinor:'700'},{recordedRefundSource:{...header,originalPaidMinor:'700',originalCollectedMinor:'700'}})],
  ['unreconciled collection',source({},{recordedRefundSource:{...header,originalCollectedMinor:'201'}})],
  ['unknown invoice',source({},{invoiceFound:false})]
 ] as const){
  const r=run(s);
  assert.equal(r.status,'BLOCKED',name);
  assert.equal(r.remainingRecordedDueMinor,null,name);
  assert.equal(r.canPostJournal,false,name);
  assert.ok(r.blockers.length>0,name);
 }
});
test('GL05AN rejects forged adjustment, inconsistent refund and missing records',()=>{
 const cases=[
  run(baseSource,money,{...adjustment,status:'BLOCKED'} as PartialAdjustmentReview),
  run(baseSource,{...money,recordedRefundTotalMinor:'300'} as PartialDocumentMoneyReview),
  run(baseSource,{...money,recordedCreditTotalMinor:'900'} as PartialDocumentMoneyReview)
 ];
 cases.forEach((r,i)=>{
  assert.equal(r.status,'BLOCKED',String(i));
  assert.equal(r.remainingRecordedDueMinor,null);
 });
 const n=run(baseSource,{...money,status:'NOT_APPLICABLE'} as PartialDocumentMoneyReview,
  {...adjustment,status:'NOT_APPLICABLE'} as PartialAdjustmentReview);
 assert.equal(n.status,'NOT_APPLICABLE');
 assert.equal(n.blockers.length,0);
});
