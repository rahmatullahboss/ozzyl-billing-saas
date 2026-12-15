import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPrivateOriginalTaxProof} from '../src/retail/gl-partial-original-tax-proof.js';
import {replayPartialReturnCredit,type ReturnCreditReplayInput} from '../src/retail/gl-partial-return-credit-replay.js';
import {originalPartialCreditLinesSql,originalPartialCreditDocumentsSql,originalPartialCreditReturnLinesSql} from '../src/retail/gl-partial-return-credit-source-sql.js';
import type {InvoiceFinancialSource,PartialTaxReceivableReview} from '../src/retail/gl-partial-tax-receivable-review.js';
import type {PartialDocumentMoneyReview} from '../src/retail/gl-partial-return-document-money.js';
const shop='44444444-4444-4444-8444-444444444444';
const invoice='55555555-5555-4555-8555-555555555555';
const l1='11111111-1111-4111-8111-111111111111';
const l2='22222222-2222-4222-8222-222222222222';
const d1='33333333-3333-4333-8333-333333333333';
const d2='77777777-7777-4777-8777-777777777777';
const common={shopId:shop,invoiceId:invoice};
function fixture(opts:{taxed?:boolean;refunds?:boolean}={}):ReturnCreditReplayInput{
 const {taxed=false,refunds=false}=opts;
 const total=taxed?'1101':'1001',credit=taxed?'366':'333';
 const combined=taxed?'732':'666',due=taxed?'169':refunds?'0':'135';
 const paid=refunds?'700':'200',refundA=refunds?'200':'0',refundB=refunds?'165':'0';
 const refunded=refunds?'365':'0',remainingInvoice=taxed?'369':'335';
 const remainingPayment=refunds?'335':paid;
 const financial:InvoiceFinancialSource={
  invoiceTotalMinor:total,invoicePaidMinor:paid,invoiceDiscountMinor:'0',
  lineGrossMinor:'1001',lineCount:'2',
  taxSnapshotCount:null,taxSubtotalMinor:null,taxMinor:null,taxTotalMinor:null,
  taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null
 };
 const originalTax=assessPrivateOriginalTaxProof(shop,invoice,financial,{
  ...common,invoiceTotalMinor:total,invoicePaidMinor:paid,invoiceDiscountMinor:'0',
  lineGrossMinor:'1001',lineCount:'2',taxSnapshotCount:taxed?'1':'0',
  taxSubtotalMinor:taxed?'1001':null,taxMinor:taxed?'100':null,
  taxTotalMinor:taxed?'1101':null,taxRateBps:taxed?'1000':null,
  taxPolicyVersion:taxed?'2':null,taxCalculationMode:taxed?'EXCLUSIVE':null
 });
 assert.equal(originalTax.status,'MATCHED_NOT_ALLOCATED');
 const documents=[
  {...common,documentId:d1,recordedAt:'2026-12-01T09:01:02.000000Z',
   creditMinor:credit,refundMinor:refundA,recordedOnly:true},
  {...common,documentId:d2,recordedAt:'2026-12-02T09:01:02.000000Z',
   creditMinor:credit,refundMinor:refundB,recordedOnly:true}
 ];
 const moneyReview={
  mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
  status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',blockers:[],
  originalTrackedPairMatched:true,canPostJournal:false,
  independentRefundSettlementVerified:false,receivableOffsetVerified:false,
  inventoryAssetReconciled:false,sourceLockedJournalVerified:false,
  documents:documents.map(d=>({
   documentId:d.documentId,recordedCreditMinor:d.creditMinor,
   recordedRefundMinor:d.refundMinor,
   creditLessRecordedRefundMinor:(BigInt(d.creditMinor)-BigInt(d.refundMinor)).toString()
  })),
  recordedCreditTotalMinor:combined,recordedRefundTotalMinor:refunded
 } as unknown as PartialDocumentMoneyReview;
 const dueReview={
  mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED',
  status:'RECORDED_DUE_CANDIDATE_UNPOSTED',
  taxStatus:'SOURCE_REQUIRES_PRIVILEGED_READBACK',originalTaxMinor:null,
  taxAllocationMinor:null,blockers:[],canPostJournal:false,
  independentRefundSettlementVerified:false,receivableJournalVerified:false,
  taxAdjustmentPosted:false,invoiceTotalMinor:total,invoicePaidMinor:paid,
  documentCreditMinor:combined,recordedRefundMinor:refunded,
  remainingRecordedInvoiceMinor:remainingInvoice,
  remainingRecordedPaymentMinor:remainingPayment,
  remainingRecordedDueMinor:due
 } as PartialTaxReceivableReview;
 return {
  ...common,originalTax,due:dueReview,money:moneyReview,
  invoiceLines:[
   {...common,invoiceLineId:l1,lineNo:'1',quantity:'3',grossMinor:'1000'},
   {...common,invoiceLineId:l2,lineNo:'2',quantity:'1',grossMinor:'1'}
  ],
  documents,
  partialLines:[
   {...common,documentId:d1,invoiceLineId:l1,quantity:'1',creditMinor:credit},
   {...common,documentId:d2,invoiceLineId:l1,quantity:'1',creditMinor:credit}
  ]
 };
}
const run=(f:ReturnCreditReplayInput)=>replayPartialReturnCredit(f);
const blocked=(name:string,f:ReturnCreditReplayInput)=>{
 const r=run(f);
 assert.equal(r.status,'BLOCKED',name);
 assert.equal(r.canPostJournal,false,name);
 assert.equal(r.taxAllocationMinor,null,name);
 assert.equal(r.provisionalRevenueReductionMinor,null,name);
 assert.ok(r.blockers.length>0,name);
};
test('GL05AT exact cumulative one-third return and invoice due: never posts',()=>{
 const r=run(fixture());
 assert.equal(r.status,'ZERO_TAX_CREDIT_MATCHED_UNPOSTED');
 assert.equal(r.documentedCreditMinor,'666');
 assert.equal(r.provisionalRevenueReductionMinor,'666');
 assert.equal(r.originalTaxMinor,'0');
 assert.equal(r.remainingRecordedDueMinor,'135');
 assert.deepEqual([r.taxAllocationMinor,r.receivableJournalVerified,
  r.glPostingVerified,r.independentRefundSettlementVerified,r.canPostJournal],
  [null,false,false,false,false]);
});
test('GL05AT recomputes document-specific refund sums without treating records as settled',()=>{
 const r=run(fixture({refunds:true}));
 assert.equal(r.status,'ZERO_TAX_CREDIT_MATCHED_UNPOSTED');
 assert.equal(r.remainingRecordedDueMinor,'0');
 assert.equal(r.independentRefundSettlementVerified,false);
});
test('GL05AT taxable original never invents revenue/VAT split or authorizes posting',()=>{
 const r=run(fixture({taxed:true}));
 assert.equal(r.status,'TAXED_RETURN_SPLIT_NOT_SUPPORTED');
 assert.equal(r.originalTaxMinor,'100');
 assert.equal(r.documentedCreditMinor,'732');
 assert.equal(r.provisionalRevenueReductionMinor,null);
 assert.equal(r.taxAllocationMinor,null);
 assert.equal(r.canPostJournal,false);
 assert.deepEqual(r.blockers,['G16_TAXED_RETURN_LINE_SPLIT_UNSUPPORTED']);
});
test('GL05AT rejects forged tenant/identity and cross-document linkage',()=>{
 const x=fixture();
 blocked('tenant',{...x,shopId:'99999999-9999-4999-8999-999999999999'});
 blocked('invoice',{...x,invoiceId:'88888888-8888-4888-8888-888888888888'});
 blocked('original proof',{...x,originalTax:{...x.originalTax,shopId:null}});
 blocked('return line tenant',{...x,partialLines:[{...x.partialLines[0],shopId:'99999999-9999-4999-8999-999999999999'},x.partialLines[1]]});
 blocked('foreign document',{...x,partialLines:[{...x.partialLines[0],documentId:'66666666-6666-4666-8666-666666666666'},x.partialLines[1]]});
 blocked('duplicate document',{...x,documents:[x.documents[0],x.documents[0]]});
});
test('GL05AT rejects changed original, invalid order, over-return and duplicate lines',()=>{
 const x=fixture();
 blocked('gross changed',{...x,invoiceLines:[{...x.invoiceLines[0],grossMinor:'1002'},x.invoiceLines[1]]});
 blocked('malformed order',{...x,invoiceLines:[{...x.invoiceLines[0],lineNo:'NaN'},x.invoiceLines[1]]});
 blocked('negative line',{...x,invoiceLines:[{...x.invoiceLines[0],quantity:'-1'},x.invoiceLines[1]]});
 blocked('over-return',{...x,partialLines:[{...x.partialLines[0],quantity:'3'},x.partialLines[1]]});
 blocked('duplicate',{...x,partialLines:[x.partialLines[0],x.partialLines[0],x.partialLines[1]]});
 blocked('wrong credit',{...x,partialLines:[{...x.partialLines[0],creditMinor:'334'},x.partialLines[1]]});
 blocked('missing return',{...x,partialLines:[x.partialLines[0]]});
});
test('GL05AT refuses forged record-only, refund sum, due, and incomplete money witness',()=>{
 const x=fixture();
 blocked('recorded only false',{...x,documents:[{...x.documents[0],recordedOnly:false},x.documents[1]]});
 blocked('invalid time',{...x,documents:[{...x.documents[0],recordedAt:'yesterday'},x.documents[1]]});
 blocked('refund mismatch',{...x,documents:[{...x.documents[0],refundMinor:'10'},x.documents[1]]});
 blocked('money total mismatch',{...x,money:{...x.money,recordedCreditTotalMinor:'665'}});
 blocked('due mismatch',{...x,due:{...x.due,remainingRecordedDueMinor:'136'}});
 blocked('due claims posted',{...x,due:{...x.due,receivableJournalVerified:true} as unknown as PartialTaxReceivableReview});
 blocked('settlement claims verified',{...x,money:{...x.money,independentRefundSettlementVerified:true} as unknown as PartialDocumentMoneyReview});
 blocked('false owner source mode',{...x,originalTax:{...x.originalTax,mode:'FAKE' as typeof x.originalTax.mode}});
 blocked('false document source mode',{...x,money:{...x.money,mode:'FAKE' as typeof x.money.mode}});
 blocked('false due mode',{...x,due:{...x.due,mode:'FAKE' as typeof x.due.mode}});
});
test('GL05AT does not accept an unverified original tax proof or changed tax source',()=>{
 const x=fixture();
 blocked('proof blocked',{...x,originalTax:{...x.originalTax,status:'BLOCKED'}});
 blocked('tax missing',{...x,originalTax:{...x.originalTax,originalTaxMinor:null}});
 blocked('tax inconsistent',{...x,originalTax:{...x.originalTax,originalTaxMinor:'1'}});
 blocked('missing invoice due',{...x,due:{...x.due,status:'BLOCKED'}});
});
test('GL05AT rejects ambiguous line partition or documentation, including zero and extra rows',()=>{
 const x=fixture();
 blocked('empty docs',{...x,documents:[]});
 blocked('zero return',{...x,partialLines:[{...x.partialLines[0],quantity:'0'},x.partialLines[1]]});
 blocked('line missing',{...x,invoiceLines:[x.invoiceLines[0]]});
 blocked('unexpected line',{...x,partialLines:[{...x.partialLines[0],invoiceLineId:'66666666-6666-4666-8666-666666666666'},x.partialLines[1]]});
 blocked('over-credit',{...x,documents:[{...x.documents[0],creditMinor:'1000'},x.documents[1]]});
});
test('GL05AT preserves last-cent rounding on final returned unit',()=>{
 const x=fixture();
 const d3='99999999-9999-4999-8999-999999999999';
 const doc={...x.documents[0],documentId:d3,
  recordedAt:'2026-12-03T09:01:02.000000Z',creditMinor:'334',refundMinor:'199'};
 const result=run({
  ...x,
  documents:[...x.documents,doc],
  partialLines:[...x.partialLines,{...x.partialLines[0],documentId:d3,creditMinor:'334'}],
  money:{...x.money,
   documents:[...x.money.documents,{
    documentId:d3,recordedCreditMinor:'334',recordedRefundMinor:'199',
    creditLessRecordedRefundMinor:'135'
   }],
   recordedCreditTotalMinor:'1000',recordedRefundTotalMinor:'199'
  } as PartialDocumentMoneyReview,
  due:{...x.due,documentCreditMinor:'1000',recordedRefundMinor:'199',
   remainingRecordedInvoiceMinor:'1',remainingRecordedPaymentMinor:'1',
   remainingRecordedDueMinor:'0'} as PartialTaxReceivableReview
 });
 assert.equal(result.status,'ZERO_TAX_CREDIT_MATCHED_UNPOSTED');
 assert.equal(result.documentedCreditMinor,'1000');
 assert.equal(result.remainingRecordedDueMinor,'0');
 assert.equal(result.canPostJournal,false);
});
test('GL05AT rejects malformed source rows without throwing',()=>{
 const x=fixture();
 for(const [name,input] of [
  ['missing line',{...x,invoiceLines:[null,x.invoiceLines[1]]}],
  ['missing doc',{...x,documents:[null,x.documents[1]]}],
  ['missing money',{...x,money:null}],
   ['missing documents array',{...x,money:{...x.money,documents:null}}],
   ['missing return',{...x,partialLines:[null,x.partialLines[1]]}],
  ['bad money docs',{...x,money:{...x.money,documents:[null,...x.money.documents]}}]
 ] as const){
  assert.doesNotThrow(()=>run(input as unknown as ReturnCreditReplayInput),name);
  blocked(name,input as unknown as ReturnCreditReplayInput);
 }
});
test('GL05AT source readback SQL stays tenant-scoped, bounded and strictly SELECT-only',()=>{
 const triples=[
  [originalPartialCreditLinesSql,'public.invoice_lines',101],
  [originalPartialCreditDocumentsSql,'public.invoice_order_partial_returns',51],
  [originalPartialCreditReturnLinesSql,'public.invoice_order_partial_return_lines',501]
 ] as const;
 for(const [sql,table,limit] of triples){
  assert.match(sql,/^SELECT\s/i);
  assert.ok(sql.includes(table));
  assert.match(sql,/shop_id=\$1::uuid AND .*invoice_id=\$2::uuid/);
  assert.ok(sql.includes('LIMIT '+limit));
  assert.doesNotMatch(sql,/invoice_tax_snapshots/i);
  assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE|GRANT|EXECUTE)\b/i);
 }
 assert.match(originalPartialCreditReturnLinesSql,
  /d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id AND d.id=q.partial_return_id/);
});
