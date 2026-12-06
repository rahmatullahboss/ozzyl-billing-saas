import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {classifyReturnJournalReadback,type ReturnJournalReadback} from '../src/retail/gl-return-journal-readback.js';

const invoice=randomUUID(),originalId=randomUUID(),revId=randomUUID();
const digest='b'.repeat(64),revDigest='c'.repeat(64);
const booked={cogsJournalId:originalId,cogsDebitMinor:'80',cogsCreditMinor:'80',
 cogsAuditCount:'1',cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoice};
const proof=():ReturnJournalReadback=>({
 originalId,originalReceiptDigest:digest,originalCostMinor:'80',originalAuditCount:'1',
 originalReceiptReplayed:true,
 reversalId:revId,reversalSourceId:originalId,reversalReversesId:originalId,
 reversalSourceDigest:digest,reversalReceiptDigest:revDigest,
 reversalDebitMinor:'80',reversalCreditMinor:'80',
 reversalEffectiveDay:'2026-12-06',reversalAuditCount:'1',
 reversalLineReplayed:true,reversalReceiptReplayed:true,refundMoneyJournalCount:'1'
});
test('GL05Z reports missing reader and absent original without fabricating posted journal',()=>{
 assert.equal(classifyReturnJournalReadback(invoice,null,booked),'READBACK_UNAVAILABLE');
 assert.equal(classifyReturnJournalReadback(invoice,{
  ...proof(),originalId:null,originalReceiptDigest:null,originalCostMinor:null,
  originalAuditCount:'0',originalReceiptReplayed:false,
  reversalId:null,reversalSourceId:null,reversalReversesId:null,
  reversalSourceDigest:null,reversalReceiptDigest:null,
  reversalDebitMinor:null,reversalCreditMinor:null,reversalEffectiveDay:null,
  reversalAuditCount:'0',reversalLineReplayed:false,reversalReceiptReplayed:false,
  refundMoneyJournalCount:'0'
 },null),'ORIGINAL_NOT_BOOKED');
});
test('GL05Z original booked and no matching reversal is NOT_POSTED',()=>{
 const p={...proof(),reversalId:null,reversalSourceId:null,
  reversalReversesId:null,reversalSourceDigest:null,reversalReceiptDigest:null,
  reversalDebitMinor:null,reversalCreditMinor:null,reversalEffectiveDay:null,
  reversalAuditCount:'0',reversalLineReplayed:false,reversalReceiptReplayed:false,
  refundMoneyJournalCount:'0'};
 assert.equal(classifyReturnJournalReadback(invoice,p,booked),'NOT_POSTED');
});
test('GL05Z only fully replayed immutable reversal+audit and recorded refund proves posted journal evidence',()=>{
 assert.equal(classifyReturnJournalReadback(invoice,proof(),booked),
  'POSTED_JOURNAL_RECEIPT_MATCHED');
});
test('GL05Z tampered journal receipts, line direction, amount, actor audit and refund count fail closed',()=>{
 for(const delta of [
  {originalAuditCount:'0'},{originalReceiptReplayed:false},{originalCostMinor:'40'},
  {reversalSourceId:randomUUID()},{reversalReversesId:randomUUID()},
  {reversalSourceDigest:'0'.repeat(64)},{reversalReceiptDigest:'bad'},
  {reversalDebitMinor:'40'},{reversalCreditMinor:'41'},
  {reversalAuditCount:'0'},{reversalLineReplayed:false},
  {reversalReceiptReplayed:false},{refundMoneyJournalCount:'0'},
  {refundMoneyJournalCount:'2'},{reversalEffectiveDay:null}
 ]){
  assert.equal(classifyReturnJournalReadback(invoice,{...proof(),...delta},booked),
   'SOURCE_CONFLICT',JSON.stringify(delta));
 }
});
test('GL05Z source ownership and original ledger mismatches fail closed',()=>{
 for(const delta of [
  {cogsJournalId:randomUUID()},{cogsDebitMinor:'79'},
  {cogsCreditMinor:'79'},{cogsAuditCount:'0'},
  {cogsSourceKind:'INVOICE_ISSUED'},{cogsSourceId:randomUUID()}
 ]){
  assert.equal(classifyReturnJournalReadback(invoice,proof(),{...booked,...delta}),
   'SOURCE_CONFLICT',JSON.stringify(delta));
 }
});
