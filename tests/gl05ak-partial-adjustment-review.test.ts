import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessPartialAdjustmentReview} from '../src/retail/gl-partial-return-adjustment-review.js';
import type {ReturnSource} from '../src/retail/gl-return-cogs-source.js';
import type {PartialDocumentCostReview} from '../src/retail/gl-partial-return-document-cost.js';
import type {PartialDocumentMoneyReview} from '../src/retail/gl-partial-return-document-money.js';

const invoice=randomUUID(),docA=randomUUID(),docB=randomUUID(),hex='a'.repeat(64);
const source=():ReturnSource=>({
 invoiceId:invoice,invoiceFound:true,invoiceTrackedOrder:true,documentCount:'2',
 coverage:{fullDocuments:'0',partialDocuments:'2',refundRecords:'1',
  legacyPhysicalRefundDocuments:'0',nonRestockReceivedLines:'0',
  undeliveredPartialLines:'0',fullWithoutRestockLines:'0'},
 trackedJournal:{mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY',
  status:'PAIRED_POSTED_RECEIPTS_MATCHED',invoiceId:invoice,
  postedOriginalCogsMinor:'100',invoiceReceiptDigest:hex,cogsReceiptDigest:hex,
  blockers:[],historicalPhysicalSourceRecomputed:false,
  refundOrReturnReconciled:false,inventoryAssetBalanceReconciled:false,canPostJournal:false},
 salesOverflow:false,returnsOverflow:false
} as unknown as ReturnSource);
const cost=():PartialDocumentCostReview=>({
 mode:'GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY',
 status:'PHYSICAL_COST_CANDIDATE_UNCERTIFIED',
 originalBookedCogsMinor:'100',provisionalRestoredCostMinor:'100',
 remainingOriginalCogsMinor:'0',documents:[
 {documentId:docA,restockedPieces:'1',allocatedCostMinor:'33',
  physicalMovementCount:'1',firstRestockedAt:'2026-12-13T10:00:00.000000Z'},
 {documentId:docB,restockedPieces:'2',allocatedCostMinor:'67',
  physicalMovementCount:'2',firstRestockedAt:'2026-12-13T10:01:00.000000Z'}
 ],blockers:[],requiresNewLockedPostingEvidence:true,
 independentSettlementVerified:false,inventoryAssetBalanceReconciled:false,
 canPostJournal:false
});
const money=():PartialDocumentMoneyReview=>({
 mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY',
 status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',
 originalTrackedPairMatched:true,independentRefundSettlementVerified:false,
 receivableOffsetVerified:false,inventoryAssetReconciled:false,
 sourceLockedJournalVerified:false,canPostJournal:false,
 documents:[
 {documentId:docA,restockedPieces:'1',physicalCostMinor:'33',
  recordedCreditMinor:'120',recordedRefundMinor:'40',
  creditLessRecordedRefundMinor:'80',refundRecordId:randomUUID(),refundMethod:'CASH'},
 {documentId:docB,restockedPieces:'2',physicalCostMinor:'67',
  recordedCreditMinor:'80',recordedRefundMinor:'0',
  creditLessRecordedRefundMinor:'80',refundRecordId:null,refundMethod:null}
 ],recordedCreditTotalMinor:'200',recordedRefundTotalMinor:'40',
 physicalCostTotalMinor:'100',remainingCreditUnprovenMinor:'160',blockers:[]
});
const check=(s=source(),c=cost(),m=money())=>assessPartialAdjustmentReview(s,c,m);
const blocked=(p:ReturnType<typeof check>)=>{
 assert.equal(p.status,'BLOCKED');assert.equal(p.lines.length,0);
 assert.equal(p.physicalAssetDebitMinor,null);
 assert.equal(p.recordedRefundMinor,null);
 assert.equal(p.canPostJournal,false);assert.ok(p.blockers.length>0);
};
test('GL05AK exact original 100 is fully restored in two documents, no posting authority',()=>{
 const p=check();
 assert.equal(p.status,'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED');
 assert.equal(p.originalBookedCogsMinor,'100');
 assert.equal(p.physicalAssetDebitMinor,'100');
 assert.equal(p.cogsExpenseCreditMinor,'100');
 assert.equal(p.documentedCreditMinor,'200');
 assert.equal(p.recordedRefundMinor,'40');
 assert.equal(p.unprovenCreditRemainderMinor,'160');
 assert.deepEqual(p.lines.map(l=>[l.documentId,l.inventoryAssetDebitMinor,
  l.cogsExpenseCreditMinor,l.creditLessRecordedRefundMinor]),[
  [docA,'33','33','80'],[docB,'67','67','80']
 ].sort((a,b)=>a[0]!.localeCompare(b[0]!)));
 assert.equal(p.chartAccountMappingVerified,false);
 assert.equal(p.receivableAndTaxSplitVerified,false);
 assert.equal(p.accountingPeriodOpenVerified,false);
 assert.equal(p.independentSettlementVerified,false);
 assert.equal(p.originalAndReturnSourceLocked,false);
 assert.equal(p.canPostJournal,false);
});
test('GL05AK shuffled document order stays deterministic',()=>{
 const m=money();const shuffled={...m,documents:[...m.documents].reverse()};
 assert.deepEqual(check(source(),cost(),shuffled).lines,check().lines);
});
test('GL05AK forged paired receipt, legacy, missing or half pair are rejected',()=>{
 const scenarios=[
  {trackedJournal:null},
  {trackedJournal:{...source().trackedJournal!,status:'INCOMPLETE_OR_SOURCE_CONFLICT'}},
  {trackedJournal:{...source().trackedJournal!,cogsReceiptDigest:'not a digest'}},
  {trackedJournal:{...source().trackedJournal!,postedOriginalCogsMinor:'99'}},
  {invoiceTrackedOrder:false},
  {invoiceFound:false},
  {coverage:{...source().coverage!,fullDocuments:'1'}},
  {coverage:{...source().coverage!,legacyPhysicalRefundDocuments:'1'}},
  {returnsOverflow:true}
 ];
 for(const patch of scenarios)blocked(check({...source(),...patch} as ReturnSource));
});
test('GL05AK mismatched physical cost, money or refund never leaks partial sums',()=>{
 const cases=[
  {documents:money().documents.map((r,i)=>i===0?{...r,physicalCostMinor:'34'}:r)},
  {documents:money().documents.map((r,i)=>i===0?{...r,creditLessRecordedRefundMinor:'79'}:r)},
  {documents:money().documents.map((r,i)=>i===0?{...r,recordedRefundMinor:'41'}:r)},
  {documents:money().documents.map((r,i)=>i===0?{...r,documentId:docB}:r)},
  {recordedCreditTotalMinor:'201'},
  {recordedRefundTotalMinor:'39'},
  {physicalCostTotalMinor:'99'},
  {remainingCreditUnprovenMinor:'159'},
  {originalTrackedPairMatched:false},
  {status:'BLOCKED'},
  {canPostJournal:true}
 ];
 for(const patch of cases)blocked(check(source(),cost(),{...money(),...patch} as PartialDocumentMoneyReview));
});
test('GL05AK physical ceiling, quantity, duplicate/missing docs or wrong count blocked',()=>{
 const cases=[
  {provisionalRestoredCostMinor:'101'},
  {originalBookedCogsMinor:'99'},
  {remainingOriginalCogsMinor:'1'},
  {documents:cost().documents.slice(1)},
  {documents:cost().documents.map((r,i)=>i===0?{...r,documentId:docB}:r)},
  {documents:cost().documents.map((r,i)=>i===0?{...r,restockedPieces:'2'}:r)},
  {documents:cost().documents.map((r,i)=>i===0?{...r,allocatedCostMinor:'34'}:r)},
  {canPostJournal:true}
 ];
 for(const patch of cases)blocked(check(source(),{...cost(),...patch} as PartialDocumentCostReview));
});
test('GL05AK no partial documents is not applicable and not a zero-value journal',()=>{
 const s=source();s.coverage={...s.coverage!,partialDocuments:'0'};
 const c={...cost(),status:'NOT_APPLICABLE' as const};
 const m={...money(),status:'NOT_APPLICABLE' as const};
 const p=check(s,c,m);
 assert.equal(p.status,'NOT_APPLICABLE');
 assert.deepEqual(p.lines,[]);assert.equal(p.physicalAssetDebitMinor,null);
 assert.equal(p.canPostJournal,false);
});
test('GL05AK not a settlement oracle even where recorded refund exactly equals credit',()=>{
 const m=money();
 const docs=m.documents.map(d=>({...d,recordedRefundMinor:d.recordedCreditMinor,
  creditLessRecordedRefundMinor:'0'}));
 const p=check(source(),cost(),{...m,documents:docs,
  recordedRefundTotalMinor:'200',remainingCreditUnprovenMinor:'0'});
 assert.equal(p.status,'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED');
 assert.equal(p.recordedRefundMinor,'200');
 assert.equal(p.independentSettlementVerified,false);
 assert.equal(p.canPostJournal,false);
});
