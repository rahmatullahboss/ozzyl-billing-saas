import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessReturnCogsSource,type ReturnSource}
 from '../src/retail/gl-return-cogs-source.js';
const invoiceId=randomUUID(),line=randomUUID(),product=randomUUID(),
 saleId=randomUUID(),documentId=randomUUID(),saleEvent=randomUUID(),returnEvent=randomUUID();
const evidenced=[{kind:'APPROVED_OPENING',referenceId:randomUUID(),sourceVersion:'2026-12-01'}];
const s=():ReturnSource=>({
 invoiceId,invoiceFound:true,invoiceTrackedOrder:true,
 documentCount:'1',journalEvidence:null,original:null,
 saleEvents:[{id:saleId,invoiceLineId:line,productId:product,
  saleAt:'2026-12-09T06:00:00.000000Z',deltaPieces:'-2',
  beforePieces:'10',afterPieces:'8',costMinor:'80',assetBefore:'300',assetAfter:'220',
  unknownBefore:'0',unknownAfter:'0',sourceProven:true,
  evidenceId:saleEvent,sourceEvidence:evidenced}],
 returns:[{id:randomUUID(),invoiceLineId:line,productId:product,
  returnAt:'2026-12-10T06:00:00.000000Z',kind:'RETURN',deltaPieces:'1',
  beforePieces:'8',afterPieces:'9',originSaleId:saleId,
  documentId,documentKind:'PARTIAL',documentProven:true,
  costMinor:'40',assetBefore:'220',assetAfter:'260',
  unknownBefore:'0',unknownAfter:'0',sourceProven:true,
  evidenceId:returnEvent,sourceEvidence:evidenced,
  custodyEvidence:{locationRequired:false,locationProven:false,
   batchRequired:false,batchProven:false,serialRequired:false,serialProven:false}}],
 trackedOriginal:null,
 trackedJournal:{mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY',
  status:'PAIRED_POSTED_RECEIPTS_MATCHED',invoiceId,postedOriginalCogsMinor:'80',
  invoiceReceiptDigest:'a'.repeat(64),cogsReceiptDigest:'b'.repeat(64),
  blockers:[],historicalPhysicalSourceRecomputed:false,
  refundOrReturnReconciled:false,inventoryAssetBalanceReconciled:false,
  canPostJournal:false},
 partialPhysicalCoverage:{lineCount:'1',physicalLineCount:'1',verifiedPhysicalLineCount:'1',
  missingOrMismatchedLines:'0',expectedRestockPieces:'1',observedRestockPieces:'1',
  orphanReturnMovements:'0',documentsWithoutPhysicalRestock:'0',
  ambiguousOriginalSaleLines:'0'},
 coverage:{fullDocuments:'0',partialDocuments:'1',refundRecords:'0',
  nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
  fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'},
 recordedRefundSource:{originalPaidMinor:'100',originalInvoiceTotalMinor:'100',
  originalCollectedMinor:'100',recordedRefundMinor:'0',documentRefundMinor:'0',
  documentCreditMinor:'40',standaloneLegacyRefundMinor:'0',
  partialRefundMismatchDocuments:'0',fullRefundMismatchDocuments:'0',
  recordedRefundCount:'0'},
 recordedRefundChannels:{cashCount:'0',cashMinor:'0',manualBankCount:'0',
  manualBankMinor:'0',manualMobileCount:'0',manualMobileMinor:'0',
  exchangeCreditCount:'0',exchangeCreditMinor:'0'},
 cashPayoutSource:{cashRefundRecords:'0',cashRefundRecordedMinor:'0',
  internalPayoutRecords:'0',internalPayoutMinor:'0',
  cashRecordedOnlyRecords:'0',invalidInternalPayoutRecords:'0'},
 cashShiftCloseSource:{payoutShiftCount:'0',closedMatchedShiftCount:'0',
  openShiftCount:'0',invalidShiftCount:'0'},
 salesOverflow:false,returnsOverflow:false
});
test('GL05AJ tracked invoice pair is recognized as historical COGS in read-only source',()=>{
 const r=assessReturnCogsSource(s());
 assert.equal(r.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED',
  JSON.stringify(r.blockers));
 assert.equal(r.originalBookedCogsMinor,'80');
 assert.equal(r.sourceCostMinor,'40');
 assert.equal(r.adjustmentScope,'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE');
 assert.equal(r.partialDocumentCostReview.status,'PHYSICAL_COST_CANDIDATE_UNCERTIFIED');
 assert.equal(r.canPostJournal,false);
 assert.equal(r.refundMoneyReconciled,false);
 assert.equal(r.externalSettlementVerified,false);
 assert.equal(r.inventoryAssetBalanceReconciled,false);
});
test('GL05AJ absent, incomplete, tampered or legacy journal never impersonates tracked pair',()=>{
 const ready=s();
 const variants=[
  {...ready,trackedJournal:null},
  {...ready,trackedJournal:{...ready.trackedJournal!,status:'INCOMPLETE_OR_SOURCE_CONFLICT' as const}},
  {...ready,trackedJournal:{...ready.trackedJournal!,postedOriginalCogsMinor:'79'}},
  {...ready,trackedJournal:{...ready.trackedJournal!,cogsReceiptDigest:null}},
  {...ready,trackedJournal:{...ready.trackedJournal!,invoiceId:randomUUID()}},
  {...ready,trackedJournal:{...ready.trackedJournal!,canPostJournal:true as false}},
  {...ready,trackedJournal:{...ready.trackedJournal!,blockers:['UNAUDITED']}},
  {...ready,trackedJournal:{...ready.trackedJournal!,refundOrReturnReconciled:true as false}},
  {...ready,original:{cogsJournalId:randomUUID(),cogsDebitMinor:'80',cogsCreditMinor:'80',
   cogsAuditCount:'1',cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoiceId}},
  {...ready,invoiceTrackedOrder:null},
  {...ready,invoiceTrackedOrder:false},
 ];
 for(let i=0;i<variants.length;i++){
  const x=assessReturnCogsSource(variants[i]);
  assert.equal(x.status,'BLOCKED','case '+i);
  assert.equal(x.originalBookedCogsMinor,null,'case '+i);
  assert.ok(x.blockers.includes('ORIGINAL_BOOKED_COGS_AND_AUDIT_UNVERIFIED'),'case '+i);
  assert.equal(x.canPostJournal,false,'case '+i);
 }
});
test('GL05AJ recorded refund and physical source conflicts still block tracked candidate',()=>{
 const source=s();
 const variants=[
  {...source,recordedRefundSource:{...source.recordedRefundSource!,recordedRefundMinor:'1'}},
  {...source,recordedRefundChannels:{...source.recordedRefundChannels!,cashMinor:'1'}},
  {...source,returns:[{...source.returns[0],sourceProven:false}]},
  {...source,returns:[{...source.returns[0],costMinor:'41',assetAfter:'261'}]},
  {...source,salesOverflow:true},
  {...source,coverage:{...source.coverage!,nonRestockReceivedLines:'1'}}
 ];
 for(const data of variants){
  const r=assessReturnCogsSource(data);
  assert.equal(r.status,'BLOCKED');assert.equal(r.sourceCostMinor,null);
  assert.equal(r.originalBookedCogsMinor,null);
  assert.equal(r.canPostJournal,false);
 }
});
