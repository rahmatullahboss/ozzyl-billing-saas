import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPartialRefundSettlementTriage}
 from '../src/retail/gl-partial-refund-settlement-triage.js';
import {returnCashShiftCloseSourceSql}
 from '../src/retail/gl-return-cash-shift-close-source.js';
import type {ReturnSource} from '../src/retail/gl-return-cogs-source.js';
import type {PartialDocumentMoneyReview}
 from '../src/retail/gl-partial-return-document-money.js';

const invoice='55555555-5555-4555-8555-555555555555';
const doc='33333333-3333-4333-8333-333333333333';
const refund='22222222-2222-4222-8222-222222222222';
const baseDoc=(amount='200',method:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'|'NONE'='CASH')=>({
 documentId:doc,physicalCostMinor:'80',restockedPieces:'2',
 recordedCreditMinor:'500',recordedRefundMinor:amount,
 creditLessRecordedRefundMinor:(500n-BigInt(amount)).toString(),
 refundRecordId:method==='NONE'?null:refund,
 refundMethod:method==='NONE'?null:method
});
function fixture(method:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'|'NONE'='CASH'){
 const actual=method==='NONE'?'0':'200';
 const cash=method==='CASH';
 const s={
  invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,documentCount:'2',
  coverage:{partialDocuments:'1',fullDocuments:'0',refundRecords:method==='NONE'?'0':'1',
   legacyPhysicalRefundDocuments:'0',nonRestockReceivedLines:'0',
   undeliveredPartialLines:'0',fullWithoutRestockLines:'0'},
  recordedRefundSource:{originalPaidMinor:'600',originalCollectedMinor:'600',
   originalInvoiceTotalMinor:'1000',recordedRefundMinor:actual,
   documentRefundMinor:actual,documentCreditMinor:'500',
   standaloneLegacyRefundMinor:'0',partialRefundMismatchDocuments:'0',
   fullRefundMismatchDocuments:'0',recordedRefundCount:method==='NONE'?'0':'1'},
  recordedRefundChannels:{
   cashCount:cash?'1':'0',cashMinor:cash?'200':'0',
   manualBankCount:method==='MANUAL_BANK'?'1':'0',
   manualBankMinor:method==='MANUAL_BANK'?'200':'0',
   manualMobileCount:method==='MANUAL_MOBILE'?'1':'0',
   manualMobileMinor:method==='MANUAL_MOBILE'?'200':'0',
   exchangeCreditCount:'0',exchangeCreditMinor:'0'
  },
  cashPayoutSource:{
   cashRefundRecords:cash?'1':'0',cashRefundRecordedMinor:cash?'200':'0',
   internalPayoutRecords:'0',internalPayoutMinor:'0',
   cashRecordedOnlyRecords:cash?'1':'0',invalidInternalPayoutRecords:'0'
  },
  cashShiftCloseSource:{payoutShiftCount:'0',closedMatchedShiftCount:'0',
   openShiftCount:'0',invalidShiftCount:'0'}
 } as unknown as ReturnSource;
 const m={
  mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
  status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',
  originalTrackedPairMatched:true,
  independentRefundSettlementVerified:false,receivableOffsetVerified:false,
  sourceLockedJournalVerified:false,inventoryAssetReconciled:false,
  canPostJournal:false,blockers:[],
  documents:[baseDoc(actual,method)],
  recordedCreditTotalMinor:'500',recordedRefundTotalMinor:actual,
  physicalCostTotalMinor:'80',
  remainingCreditUnprovenMinor:(500n-BigInt(actual)).toString()
 } as PartialDocumentMoneyReview;
 return {s,m};
}
const run=(s:ReturnSource,m:PartialDocumentMoneyReview)=>assessPartialRefundSettlementTriage(s,m);
function blocked(s:ReturnSource,m:PartialDocumentMoneyReview,tag:string){
 const x=run(s,m);
 assert.equal(x.status,'BLOCKED',tag);
 assert.equal(x.recordedRefundMinor,null,tag);
 assert.equal(x.canPostJournal,false,tag);
 assert.equal(x.independentRefundSettlementVerified,false,tag);
 assert.ok(x.blockers.length>0,tag);
}
test('GL05AT-RS without recorded refund is not a settlement certificate',()=>{
 const {s,m}=fixture('NONE'),x=run(s,m);
 assert.equal(x.status,'NO_RECORDED_REFUND');
 assert.deepEqual([x.recordedRefundMinor,x.cashPayoutMinor],['0','0']);
 assert.equal(x.independentRefundSettlementVerified,false);
});
test('GL05AT-RS recorded cash refund is NOT a disbursement',()=>{
 const {s,m}=fixture(),x=run(s,m);
 assert.equal(x.status,'CASH_PAYOUT_RECORD_MISSING');
 assert.equal(x.cashRecordedMinor,'200');
 assert.equal(x.cashPayoutMinor,'0');
});
test('GL05AT-RS Owner payout must still have zero-variance closed shift and external proof',()=>{
 const {s,m}=fixture();
 s.cashPayoutSource={...s.cashPayoutSource!,internalPayoutRecords:'1',
  internalPayoutMinor:'200',cashRecordedOnlyRecords:'0'};
 s.cashShiftCloseSource={payoutShiftCount:'1',closedMatchedShiftCount:'1',
  openShiftCount:'0',invalidShiftCount:'0'};
 const x=run(s,m);
 assert.equal(x.status,'INTERNAL_CASH_EVIDENCE_UNSETTLED');
 assert.equal(x.cashPayoutMinor,'200');
 assert.equal(x.internalClosedShiftCount,'1');
 assert.deepEqual([x.independentRefundSettlementVerified,x.bankOrMobileStatementVerified,
  x.cashExternalHandoverVerified,x.canPostJournal],[false,false,false,false]);
 const pending=run({...s,cashShiftCloseSource:{
  payoutShiftCount:'1',closedMatchedShiftCount:'0',openShiftCount:'1',invalidShiftCount:'0'
 }},m);
 assert.equal(pending.status,'CASH_SHIFT_OPEN');
 blocked({...s,cashShiftCloseSource:{payoutShiftCount:'1',
  closedMatchedShiftCount:'0',openShiftCount:'0',invalidShiftCount:'1'}},m,
  'closed variance is not clean shift evidence');
});
test('GL05AT-RS manual bank/mobile method never proves real provider transfer',()=>{
 for(const method of ['MANUAL_BANK','MANUAL_MOBILE'] as const){
  const {s,m}=fixture(method),x=run(s,m);
  assert.equal(x.status,'MANUAL_NONCASH_UNVERIFIED',method);
  assert.equal(x.recordedRefundMinor,'200');
  assert.equal(x.independentRefundSettlementVerified,false);
 }
});
test('GL05AT-RS mixed cash+bank remains unverified even after internal cash matched',()=>{
 const {s,m}=fixture();
 s.coverage={...s.coverage!,partialDocuments:'2',refundRecords:'2'};
 s.recordedRefundSource={...s.recordedRefundSource!,
  recordedRefundMinor:'300',documentRefundMinor:'300',recordedRefundCount:'2',
  documentCreditMinor:'600'};
 s.recordedRefundChannels={...s.recordedRefundChannels!,
  manualBankCount:'1',manualBankMinor:'100'};
 s.cashPayoutSource={...s.cashPayoutSource!,
  internalPayoutRecords:'1',internalPayoutMinor:'200',cashRecordedOnlyRecords:'0'};
 s.cashShiftCloseSource={payoutShiftCount:'1',closedMatchedShiftCount:'1',
  openShiftCount:'0',invalidShiftCount:'0'};
 const d2='77777777-7777-4777-8777-777777777777';
 const m2={...m,recordedCreditTotalMinor:'600',recordedRefundTotalMinor:'300',
  documents:[
   {...m.documents[0],recordedCreditMinor:'400',recordedRefundMinor:'200',
    creditLessRecordedRefundMinor:'200'},
   {...baseDoc('100','MANUAL_BANK'),documentId:d2,refundRecordId:d2,
    recordedCreditMinor:'200',recordedRefundMinor:'100',
    creditLessRecordedRefundMinor:'100'}
  ]};
 assert.equal(run(s,m2).status,'MIXED_CHANNELS_UNVERIFIED');
});
test('GL05AT-RS rejects forged source count, payout, channel, and method',()=>{
 const {s,m}=fixture(),x=s.recordedRefundSource!;
 blocked({...s,recordedRefundSource:{...x,recordedRefundMinor:'199'}},m,'refund sum');
 blocked({...s,recordedRefundSource:{...x,originalCollectedMinor:'601'}},m,'collected');
 blocked({...s,cashPayoutSource:{...s.cashPayoutSource!,
  internalPayoutRecords:'2'}},m,'phantom payout');
 blocked({...s,cashPayoutSource:{...s.cashPayoutSource!,
  invalidInternalPayoutRecords:'1'}},m,'invalid event');
 blocked({...s,recordedRefundChannels:{...s.recordedRefundChannels!,
  manualBankCount:'1',manualBankMinor:'200'}},m,'extra channel');
 blocked(s,{...m,documents:[{...m.documents[0],refundMethod:'MANUAL_BANK'}]},'method forged');
 blocked(s,{...m,documents:[...m.documents,m.documents[0]]},'duplicate doc');
 blocked({...s,coverage:{...s.coverage!,fullDocuments:'1'}},m,'mixed full');
 blocked(s,{...m,independentRefundSettlementVerified:true} as
  unknown as PartialDocumentMoneyReview,'forged settlement');
});
test('GL05AT-RS SOURCE SQL requires zero cash variance before CLOSED_MATCHED',()=>{
 assert.match(returnCashShiftCloseSourceSql,/sh\.variance_minor=0/);
 assert.match(returnCashShiftCloseSourceSql,/sh\.variance_minor=sh\.counted_cash_minor-sh\.expected_cash_minor/);
 assert.match(returnCashShiftCloseSourceSql,/COUNT\(\*\) FILTER\(WHERE x.state='CLOSED_MATCHED'\)/);
});
