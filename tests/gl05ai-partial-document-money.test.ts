import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessPartialDocumentMoneyReview,type PartialDocumentMoneySourceRow}
 from '../src/retail/gl-partial-return-document-money.js';
import type {ReturnSource} from '../src/retail/gl-return-cogs-source.js';
import type {PartialDocumentCostReview} from '../src/retail/gl-partial-return-document-cost.js';
const invoice=randomUUID(),a=randomUUID(),b=randomUUID(),f=randomUUID();
const t0='2026-12-11T08:00:00.000000Z',t1='2026-12-11T08:10:00.000000Z';
const physical=():PartialDocumentCostReview=>({
 mode:'GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY',
 status:'PHYSICAL_COST_CANDIDATE_UNCERTIFIED',
 originalBookedCogsMinor:'100',provisionalRestoredCostMinor:'100',
 remainingOriginalCogsMinor:'0',documents:[
  {documentId:a,restockedPieces:'1',allocatedCostMinor:'50',
   physicalMovementCount:'1',firstRestockedAt:t0},
  {documentId:b,restockedPieces:'1',allocatedCostMinor:'50',
   physicalMovementCount:'1',firstRestockedAt:t1}],
 blockers:[],requiresNewLockedPostingEvidence:true,
 independentSettlementVerified:false,inventoryAssetBalanceReconciled:false,canPostJournal:false
});
const row=(id:string,credit:string,refund:string,refId:string|null,
 time:string):PartialDocumentMoneySourceRow=>({
 documentId:id,creditMinor:credit,refundMinor:refund,
 documentRecordedAt:time,documentRecordedOnly:true,
 lineCreditMinor:credit,lineCount:'1',restockedLineCount:'1',restockedPieces:'1',
 refundRecordId:refId,refundRecordInvoiceId:refId?invoice:null,
 recordedRefundMinor:refId?refund:null,
 refundRecordedAt:refId?time:null,refundMethod:refId?'CASH':null,
 refundRecordedOnly:refId?true:null
});
const rows=()=>[row(a,'800','200',f,t0),row(b,'900','0',null,t1)];
const source=():ReturnSource=>({
 invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,
 documentCount:'3',journalEvidence:null,original:null,trackedOriginal:null,
 trackedJournal:{mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY',
  status:'PAIRED_POSTED_RECEIPTS_MATCHED',invoiceId:invoice,postedOriginalCogsMinor:'100',
  invoiceReceiptDigest:'a'.repeat(64),cogsReceiptDigest:'b'.repeat(64),
  blockers:[],historicalPhysicalSourceRecomputed:false,refundOrReturnReconciled:false,
  inventoryAssetBalanceReconciled:false,canPostJournal:false},
 saleEvents:[],returns:[],salesOverflow:false,returnsOverflow:false,
 coverage:{fullDocuments:'0',partialDocuments:'2',refundRecords:'1',
  nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
  fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'},
 partialPhysicalCoverage:null,recordedRefundSource:{
  originalPaidMinor:'2500',originalInvoiceTotalMinor:'2500',originalCollectedMinor:'2500',
  recordedRefundMinor:'200',documentRefundMinor:'200',documentCreditMinor:'1700',
  standaloneLegacyRefundMinor:'0',partialRefundMismatchDocuments:'0',
  fullRefundMismatchDocuments:'0',recordedRefundCount:'1'
 },recordedRefundChannels:{
  cashCount:'1',cashMinor:'200',manualBankCount:'0',manualBankMinor:'0',
  manualMobileCount:'0',manualMobileMinor:'0',exchangeCreditCount:'0',exchangeCreditMinor:'0'
 },cashPayoutSource:null,cashShiftCloseSource:null
});
const inspect=(s:ReturnSource=source(),p:PartialDocumentCostReview=physical(),
 r:readonly PartialDocumentMoneySourceRow[]|null=rows(),overflow=false)=>
 assessPartialDocumentMoneyReview(s,p,r,overflow);
test('GL05AI different BDT credit vs WAC physical cost and recorded refund per immutable document',()=>{
 const p=inspect();
 assert.equal(p.status,'DOCUMENT_SOURCE_MATCHED_UNSETTLED');
 assert.equal(p.physicalCostTotalMinor,'100');
 assert.equal(p.recordedCreditTotalMinor,'1700');
 assert.equal(p.recordedRefundTotalMinor,'200');
 assert.equal(p.remainingCreditUnprovenMinor,'1500');
 assert.deepEqual(p.documents.map(x=>[x.documentId,x.physicalCostMinor,
  x.recordedCreditMinor,x.recordedRefundMinor,x.creditLessRecordedRefundMinor]),
  [[a,'50','800','200','600'],[b,'50','900','0','900']].sort((x,y)=>x[0].localeCompare(y[0])));
 assert.equal(p.originalTrackedPairMatched,true);
 assert.equal(p.independentRefundSettlementVerified,false);
 assert.equal(p.receivableOffsetVerified,false);
 assert.equal(p.sourceLockedJournalVerified,false);
 assert.equal(p.inventoryAssetReconciled,false);
 assert.equal(p.canPostJournal,false);
});
test('GL05AI ordering of document money rows is not a source of proof',()=>{
 const p=inspect(source(),physical(),rows().reverse());
 assert.equal(p.status,'DOCUMENT_SOURCE_MATCHED_UNSETTLED');
 assert.deepEqual(p.documents.map(x=>x.documentId),[a,b].sort());
});
test('GL05AI document, money and receipt negative cases never expose positive amounts',()=>{
 const src=source(),valid=rows(),phys=physical();
 const bad:[string,ReturnSource,PartialDocumentCostReview,readonly PartialDocumentMoneySourceRow[]|null,boolean][]=[
  ['no source',src,phys,null,false],
  ['overflow',src,phys,valid,true],
  ['duplicate document',src,phys,[valid[0],valid[0]],false],
  ['forged document',src,phys,[valid[0],{...valid[1],documentId:randomUUID()}],false],
  ['wrong refund amount',src,phys,[{...valid[0],recordedRefundMinor:'199'},valid[1]],false],
  ['refund cross invoice',src,phys,[{...valid[0],refundRecordInvoiceId:randomUUID()},valid[1]],false],
  ['refund missing',src,phys,[{...valid[0],refundRecordId:null},valid[1]],false],
  ['duplicate refund',src,phys,[valid[0],{...valid[1],refundRecordId:f}],false],
  ['refund nonrecorded',src,phys,[{...valid[0],refundRecordedOnly:false},valid[1]],false],
  ['document nonrecorded',src,phys,[{...valid[0],documentRecordedOnly:false},valid[1]],false],
  ['refund earlier',src,phys,[{...valid[0],refundRecordedAt:'2026-12-10T08:00:00.000000Z'},valid[1]],false],
  ['invalid timezone',src,phys,[{...valid[0],documentRecordedAt:'2026-12-11T08:00:00+00:00'},valid[1]],false],
  ['payment wrong method',src,phys,[{...valid[0],refundMethod:'PROVIDER_SETTLED'},valid[1]],false],
  ['credit altered',src,phys,[{...valid[0],lineCreditMinor:'799'},valid[1]],false],
  ['unrestocked second line',src,phys,[{...valid[1],lineCount:'2',restockedLineCount:'1'},valid[0]],false],
  ['physical quantity discrepancy',src,phys,[{...valid[0],restockedPieces:'2'},valid[1]],false],
  ['zero refund forged row',src,phys,[valid[0],{...valid[1],refundRecordId:randomUUID()}],false],
  ['credits overflow',src,phys,[{...valid[0],creditMinor:'9007199254740992'},valid[1]],false],
  ['refund exceeds credit',src,phys,[{...valid[0],refundMinor:'900'},valid[1]],false],
  ['wrong original tracked', {...src,trackedJournal:null},phys,valid,false],
  ['original booked total mismatch',
   {...src,trackedJournal:{...src.trackedJournal!,postedOriginalCogsMinor:'101'}},phys,valid,false],
  ['bad physical',src,{...phys,status:'BLOCKED'},valid,false],
  ['wrong channel count', {...src,recordedRefundChannels:{...src.recordedRefundChannels!,cashCount:'2'}},phys,valid,false],
  ['wrong global money', {...src,recordedRefundSource:{...src.recordedRefundSource!,documentRefundMinor:'199'}},phys,valid,false],
  ['extra legacy record', {...src,coverage:{...src.coverage!,legacyPhysicalRefundDocuments:'1'}},phys,valid,false],
  ['full return mixed', {...src,coverage:{...src.coverage!,fullDocuments:'1'}},phys,valid,false],
  ['documents count missing', {...src,coverage:{...src.coverage!,partialDocuments:'3'}},phys,valid,false],
 ];
 for(const [label,s,p,r,o]of bad){
  const x=inspect(s,p,r,o);
  assert.equal(x.status,'BLOCKED',label);
  assert.equal(x.documents.length,0,label);
  assert.equal(x.recordedCreditTotalMinor,null,label);
  assert.equal(x.physicalCostTotalMinor,null,label);
  assert.equal(x.canPostJournal,false,label);
  assert.ok(x.blockers.length>0,label);
 }
});
test('GL05AI no Partial Return is not a settlement proof',()=>{
 const s=source();s.coverage={...s.coverage!,partialDocuments:'0'};
 const p=inspect(s,{...physical(),status:'NOT_APPLICABLE',documents:[]},[],false);
 assert.equal(p.status,'NOT_APPLICABLE');
 assert.equal(p.canPostJournal,false);assert.equal(p.independentRefundSettlementVerified,false);
});
test('GL05AI changing source credit does not alter or infer physical cost',()=>{
 const s=source();const x=inspect(s,physical(),rows().map(r=>({...r})));
 assert.equal(x.documents.reduce((sum,d)=>sum+BigInt(d.physicalCostMinor),0n),100n);
 assert.equal(x.recordedCreditTotalMinor,'1700');
 assert.notEqual(x.recordedCreditTotalMinor,x.physicalCostTotalMinor);
});
