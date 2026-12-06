import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessTrackedJournalReadback,type TrackedJournalReadback} from '../src/retail/gl-tracked-original-journal-readback.js';

const invoice=randomUUID(),issue=randomUUID(),cogs=randomUUID(),sha='a'.repeat(64),sha2='b'.repeat(64);
const valid:TrackedJournalReadback={
 invoiceId:issue,invoiceSourceKind:'TRACKED_INVOICE_ISSUED',invoiceSourceId:invoice,
 invoiceSourceDigest:sha,invoiceReceiptDigest:sha,
 invoiceEffectiveDay:'2020-05-04',invoiceDebitMinor:'800',invoiceCreditMinor:'800',
 invoiceAuditCount:'1',invoiceReceiptReplayed:true,invoiceLinesMatched:true,
 cogsId:cogs,cogsSourceKind:'TRACKED_SALE_COGS_VERIFIED',cogsSourceId:invoice,
 cogsSourceDigest:sha2,cogsReceiptDigest:sha2,
 cogsEffectiveDay:'2020-05-04',cogsDebitMinor:'80',cogsCreditMinor:'80',
 cogsAuditCount:'1',cogsReceiptReplayed:true,cogsLinesMatched:true,
 legacyInvoiceJournalCount:'0',legacyCogsJournalCount:'0',
 trackedJournalCount:'2',trackedAuditedJournalCount:'2'
};
test('GL05AE paired immutable tracked original is READBACK ONLY, never physical source replay',()=>{
 const r=assessTrackedJournalReadback(invoice,valid);
 assert.equal(r.status,'PAIRED_POSTED_RECEIPTS_MATCHED');
 assert.equal(r.postedOriginalCogsMinor,'80');
 assert.equal(r.canPostJournal,false);
 assert.equal(r.historicalPhysicalSourceRecomputed,false);
 assert.equal(r.refundOrReturnReconciled,false);
 assert.equal(r.inventoryAssetBalanceReconciled,false);
 assert.deepEqual(r.blockers,[]);
});
test('GL05AE absent journal and legacy-only source kinds are not tracked',()=>{
 const none={...valid,invoiceId:null,invoiceSourceKind:null,invoiceSourceId:null,
  invoiceSourceDigest:null,invoiceReceiptDigest:null,invoiceEffectiveDay:null,
  invoiceDebitMinor:null,invoiceCreditMinor:null,invoiceAuditCount:'0',
  invoiceReceiptReplayed:false,invoiceLinesMatched:false,
  cogsId:null,cogsSourceKind:null,cogsSourceId:null,cogsSourceDigest:null,
  cogsReceiptDigest:null,cogsEffectiveDay:null,cogsDebitMinor:null,
  cogsCreditMinor:null,cogsAuditCount:'0',
  cogsReceiptReplayed:false,cogsLinesMatched:false,trackedJournalCount:'0',
  trackedAuditedJournalCount:'0'} as TrackedJournalReadback;
 assert.equal(assessTrackedJournalReadback(invoice,none).status,'NO_TRACKED_JOURNALS');
 const legacy={...none,legacyInvoiceJournalCount:'1',legacyCogsJournalCount:'1'};
 assert.equal(assessTrackedJournalReadback(invoice,legacy).status,'LEGACY_ONLY_NO_TRACKED_JOURNALS');
 assert.equal(assessTrackedJournalReadback(invoice,null).status,'INCOMPLETE_OR_SOURCE_CONFLICT');
});
test('GL05AE source-kind, audit, amount and source receipt tamper fail closed',()=>{
 const cases:Partial<TrackedJournalReadback>[]=[
  {invoiceSourceKind:'INVOICE_ISSUED'},
  {cogsSourceKind:'SALE_COGS_VERIFIED'},
  {invoiceSourceId:randomUUID()},{cogsSourceId:randomUUID()},
  {cogsId:issue},{invoiceId:'not-a-journal-uuid'},
  {invoiceSourceDigest:'x'.repeat(64)},{cogsReceiptDigest:'0'.repeat(63)},
  {invoiceReceiptReplayed:false},{cogsReceiptReplayed:false},
  {invoiceLinesMatched:false},{cogsLinesMatched:false},
  {invoiceAuditCount:'0'},{cogsAuditCount:'2'},
  {trackedJournalCount:'1'},{trackedAuditedJournalCount:'1'},
  {legacyInvoiceJournalCount:'1'},{legacyCogsJournalCount:'1'},
  {invoiceDebitMinor:'801'},{invoiceCreditMinor:'-800'},
  {cogsCreditMinor:'79'},{cogsDebitMinor:'0'},
  {cogsDebitMinor:'9223372036854775808'},
  {invoiceEffectiveDay:'2020-02-31'},
  {cogsEffectiveDay:'2020-05-05'},
  {invoiceEffectiveDay:'2020-05-04+06:00'}
 ];
 for(const bad of cases){
  const r=assessTrackedJournalReadback(invoice,{...valid,...bad});
  assert.equal(r.status,'INCOMPLETE_OR_SOURCE_CONFLICT',JSON.stringify(bad));
  assert.equal(r.postedOriginalCogsMinor,null);
  assert.equal(r.canPostJournal,false);
  assert.ok(r.blockers.length>0);
 }
});
test('GL05AE incomplete pair never has positive booked original amount',()=>{
 for(const bad of [
  {cogsId:null,cogsAuditCount:'0',trackedJournalCount:'1',trackedAuditedJournalCount:'1'},
  {invoiceId:null,invoiceAuditCount:'0',trackedJournalCount:'1',trackedAuditedJournalCount:'1'}
 ]){
  const r=assessTrackedJournalReadback(invoice,{...valid,...bad});
  assert.equal(r.status,'INCOMPLETE_OR_SOURCE_CONFLICT');
  assert.equal(r.postedOriginalCogsMinor,null);
 }
});
