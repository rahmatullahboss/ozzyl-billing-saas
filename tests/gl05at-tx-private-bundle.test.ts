import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessPrivatePartialCreditBundle} from '../src/retail/gl-partial-return-private-bundle.js';
import type {InvoiceFinancialSource,PartialTaxReceivableReview}
 from '../src/retail/gl-partial-tax-receivable-review.js';
import type {PartialDocumentMoneyReview}
 from '../src/retail/gl-partial-return-document-money.js';

const shop='44444444-4444-4444-8444-444444444444',
 invoice='55555555-5555-4555-8555-555555555555',
 line='11111111-1111-4111-8111-111111111111',
 document='33333333-3333-4333-8333-333333333333';
const safe:InvoiceFinancialSource={
 invoiceTotalMinor:'1000',invoicePaidMinor:'200',invoiceDiscountMinor:'0',
 lineGrossMinor:'1000',lineCount:'1',taxSnapshotCount:null,
 taxSubtotalMinor:null,taxMinor:null,taxTotalMinor:null,
 taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null
};
const due={
 mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED',
 status:'RECORDED_DUE_CANDIDATE_UNPOSTED',taxStatus:'SOURCE_REQUIRES_PRIVILEGED_READBACK',
 invoiceTotalMinor:'1000',invoicePaidMinor:'200',
 documentCreditMinor:'500',recordedRefundMinor:'0',
 remainingRecordedInvoiceMinor:'500',remainingRecordedPaymentMinor:'200',
 remainingRecordedDueMinor:'300',originalTaxMinor:null,taxAllocationMinor:null,
 receivableJournalVerified:false,independentRefundSettlementVerified:false,
 taxAdjustmentPosted:false,canPostJournal:false,blockers:[]
} as PartialTaxReceivableReview;
const money={
 mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
 status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',originalTrackedPairMatched:true,
 independentRefundSettlementVerified:false,receivableOffsetVerified:false,
 inventoryAssetReconciled:false,sourceLockedJournalVerified:false,
 canPostJournal:false,blockers:[],
 documents:[{documentId:document,recordedCreditMinor:'500',recordedRefundMinor:'0',
  creditLessRecordedRefundMinor:'500'}],
 recordedCreditTotalMinor:'500',recordedRefundTotalMinor:'0'
} as unknown as PartialDocumentMoneyReview;
const evidence={
 mode:'GL05AT_PRIVATE_SNAPSHOT_BUNDLE_V1',
 shopId:shop,invoiceId:invoice,
 originalTaxEvidence:{
  shopId:shop,invoiceId:invoice,invoiceTotalMinor:'1000',
  invoicePaidMinor:'200',invoiceDiscountMinor:'0',
  lineGrossMinor:'1000',lineCount:'1',
  taxSnapshotCount:'0',taxSubtotalMinor:null,taxMinor:null,
  taxTotalMinor:null,taxRateBps:null,taxPolicyVersion:null,
  taxCalculationMode:null
 },
 invoiceLines:[{shopId:shop,invoiceId:invoice,invoiceLineId:line,
  lineNo:'1',quantity:'10',grossMinor:'1000'}],
 documents:[{shopId:shop,invoiceId:invoice,documentId:document,
  recordedAt:'2026-12-01T09:01:02.000000Z',creditMinor:'500',refundMinor:'0',
  recordedOnly:true}],
 partialLines:[{shopId:shop,invoiceId:invoice,documentId:document,
  invoiceLineId:line,quantity:'5',creditMinor:'500'}],
 canPostJournal:false,taxAllocationMinor:null,refundSettlementVerified:false
};
const run=(raw:unknown=evidence,s:InvoiceFinancialSource=safe,d=due,m=money,
 shopId=shop,invoiceId=invoice)=>assessPrivatePartialCreditBundle(shopId,invoiceId,raw,s,d,m);
const denied=(name:string,e:unknown)=>{
 const r=run(e);assert.equal(r.status,'BLOCKED',name);
 assert.equal(r.canPostJournal,false,name);
 assert.equal(r.taxAllocationMinor,null,name);
 assert.equal(r.replay,null,name);
 assert.ok(r.blockers.length>0,name);
};
test('GL05AT-TX verified tax-free private bundle replays exactly; no posting or settlement',()=>{
 const r=run();
 assert.equal(r.status,'REPLAYED_NOT_POSTED',JSON.stringify(r));
 assert.equal(r.replay?.status,'ZERO_TAX_CREDIT_MATCHED_UNPOSTED');
 assert.equal(r.replay?.documentedCreditMinor,'500');
 assert.equal(r.replay?.remainingRecordedDueMinor,'300');
 assert.equal(r.replay?.provisionalRevenueReductionMinor,'500');
 assert.deepEqual([r.canPostJournal,r.refundSettlementVerified,r.taxAllocationMinor],
  [false,false,null]);
});
test('GL05AT-TX verified taxed original explicitly keeps revenue/VAT split on hold',()=>{
 const original={...evidence.originalTaxEvidence,
  invoiceTotalMinor:'1100',taxSnapshotCount:'1',taxSubtotalMinor:'1000',
  taxMinor:'100',taxTotalMinor:'1100',taxRateBps:'1000',
  taxPolicyVersion:'2',taxCalculationMode:'EXCLUSIVE'};
 const r=run({...evidence,originalTaxEvidence:original,
  documents:[{...evidence.documents[0],creditMinor:'550'}],
  partialLines:[{...evidence.partialLines[0],creditMinor:'550'}]},
  {...safe,invoiceTotalMinor:'1100'},{
   ...due,invoiceTotalMinor:'1100',documentCreditMinor:'550',
   remainingRecordedInvoiceMinor:'550',remainingRecordedDueMinor:'350'
  },{...money,
   documents:[{...money.documents[0],recordedCreditMinor:'550',
    creditLessRecordedRefundMinor:'550'}],
   recordedCreditTotalMinor:'550'
  });
 assert.equal(r.status,'TAX_ALLOCATION_HOLD',JSON.stringify(r));
 assert.equal(r.replay?.status,'TAXED_RETURN_SPLIT_NOT_SUPPORTED');
 assert.equal(r.replay?.provisionalRevenueReductionMinor,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05AT-TX rejects forged scope/mode, dangerous flags and unexpected personal fields',()=>{
 const cases=[
  ['foreign shop',{...evidence,shopId:'66666666-6666-4666-8666-666666666666'}],
  ['wrong invoice',{...evidence,invoiceId:'77777777-7777-4777-8777-777777777777'}],
  ['fake mode',{...evidence,mode:'UNTRUSTED'}],
  ['posting',{...evidence,canPostJournal:true}],
  ['settled',{...evidence,refundSettlementVerified:true}],
  ['tax allocated',{...evidence,taxAllocationMinor:'0'}],
  ['PII injected',{...evidence,customerPhone:'hidden'}],
  ['line PII',{...evidence,invoiceLines:[{...evidence.invoiceLines[0],productName:'extra'}]}],
  ['return PII',{...evidence,partialLines:[{...evidence.partialLines[0],customerEmail:'extra'}]}],
  ['document PII',{...evidence,documents:[{...evidence.documents[0],customerName:'extra'}]}],
  ['nil',null],['array',[evidence]]
 ] as const;
 for(const [name,raw] of cases)denied(name,raw);
});
test('GL05AT-TX rejects duplicated, incomplete, or forged source records',()=>{
 denied('duplicate line',{...evidence,invoiceLines:[...evidence.invoiceLines,
  evidence.invoiceLines[0]]});
 denied('document mismatch',{...evidence,documents:[
  {...evidence.documents[0],creditMinor:'499'}]});
 denied('return without quantity',{...evidence,partialLines:[
  {...evidence.partialLines[0],quantity:'0'}]});
 denied('missing returns',{...evidence,partialLines:[]});
 denied('untrusted tax claim',{...evidence,originalTaxEvidence:{
  ...evidence.originalTaxEvidence,taxSnapshotCount:'1'}});
 denied('oversize lines',{...evidence,invoiceLines:Array(101).fill(evidence.invoiceLines[0])});
 denied('malformed',{...evidence,invoiceLines:[null]});
});
test('GL05AT-TX rejects independent app-safe source drift and false due/recorded money',()=>{
 assert.equal(run(evidence,{...safe,invoicePaidMinor:'201'}).status,'BLOCKED');
 assert.equal(run(evidence,safe,{...due,remainingRecordedDueMinor:'299'}).status,'BLOCKED');
 assert.equal(run(evidence,safe,due,{...money,recordedCreditTotalMinor:'501'}).status,'BLOCKED');
 assert.equal(run(evidence,safe,due,money,
  '66666666-6666-4666-8666-666666666666').status,'BLOCKED');
});
test('GL05AT-TX does not throw on absent earlier evidence or malformed arrays',()=>{
 for(const [name,value,s,d,m] of [
  ['missing app-safe',evidence,null,due,money],
  ['missing due',evidence,safe,null,money],
  ['missing money',evidence,safe,due,null],
  ['missing original',[evidence],safe,due,money],
  ['untrusted array',{...evidence,documents:[null]},safe,due,money]
 ] as const){
  assert.doesNotThrow(()=>assessPrivatePartialCreditBundle(shop,invoice,
   value,s as InvoiceFinancialSource,d as PartialTaxReceivableReview,
   m as PartialDocumentMoneyReview),name);
  const r=assessPrivatePartialCreditBundle(shop,invoice,
   value,s as InvoiceFinancialSource,d as PartialTaxReceivableReview,
   m as PartialDocumentMoneyReview);
  assert.equal(r.status,'BLOCKED',name);
  assert.equal(r.canPostJournal,false,name);
 }
});
test('GL05AT-TX candidate stays unnumbered, definer-owned, no app grant or writes',()=>{
 const sql=readFileSync(
  new URL('../sql/candidates/gl05at_tx_private_partial_credit_bundle_UNNUMBERED.sql',
   import.meta.url),'utf8');
 assert.match(sql,/CREATE FUNCTION public\.g17_private_partial_credit_bundle/);
 assert.match(sql,/SECURITY DEFINER/);
 assert.match(sql,/current_setting\('transaction_isolation'\)/);
 assert.match(sql,/current_setting\('transaction_read_only'\)/);
 assert.match(sql,/g17_private_partial_original_tax_evidence\(p_shop,p_invoice\)/);
 assert.match(sql,/G17_PARTIAL_ORPHAN_LINE_INVALID/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.g17_private_partial_credit_bundle\(uuid,uuid\)/);
 assert.doesNotMatch(sql,/\bGRANT\s+EXECUTE\b|\b(?:INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i);
});
