import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessReturnCogsSource,type SaleProof,type ReturnProof,type ReturnSource} from '../src/retail/gl-return-cogs-source.js';
const invoiceId=randomUUID(),line=randomUUID(),product=randomUUID(),saleId=randomUUID();
const sale:SaleProof={id:saleId,invoiceLineId:line,productId:product,
 saleAt:'2020-05-04T05:00:01.000000Z',deltaPieces:'-2',beforePieces:'10',afterPieces:'8',
 costMinor:'80',assetBefore:'300',assetAfter:'220',
 unknownBefore:'0',unknownAfter:'0',sourceProven:true,
 evidenceId:randomUUID(),sourceEvidence:[{kind:'APPROVED_OPENING',referenceId:randomUUID(),sourceVersion:'2020-05-01'}]};
const ret=(qty='1',cost='40',documentId=randomUUID()):ReturnProof=>({
 returnAt:'2020-05-05T05:00:00.000000Z',id:randomUUID(),invoiceLineId:line,productId:product,kind:'REFUND',
 deltaPieces:qty,beforePieces:'8',afterPieces:String(8+Number(qty)),
 originSaleId:saleId,documentId,documentKind:'LEGACY_REFUND',documentProven:true,
 costMinor:cost,assetBefore:'220',assetAfter:String(220+Number(cost)),
 unknownBefore:'0',unknownAfter:'0',sourceProven:true,
 evidenceId:randomUUID(),sourceEvidence:sale.sourceEvidence,
 custodyEvidence:{locationRequired:false,locationProven:false,
  batchRequired:false,batchProven:false,
  serialRequired:false,serialProven:false}
});
const stored={cogsJournalId:randomUUID(),cogsDebitMinor:'80',cogsCreditMinor:'80',
 cogsAuditCount:'1',cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoiceId};
const state=(returns:ReturnProof[]= [ret()]):ReturnSource=>({
 invoiceId,invoiceFound:true,invoiceTrackedOrder:false,journalEvidence:null,
 partialPhysicalCoverage:{lineCount:'0',physicalLineCount:'0',verifiedPhysicalLineCount:'0',
  missingOrMismatchedLines:'0',expectedRestockPieces:'0',observedRestockPieces:'0',
  orphanReturnMovements:'0',documentsWithoutPhysicalRestock:'0',ambiguousOriginalSaleLines:'0'},
 documentCount:String(returns.length),
 cashShiftCloseSource:{payoutShiftCount:'0',closedMatchedShiftCount:'0',
  openShiftCount:'0',invalidShiftCount:'0'},
 cashPayoutSource:{
  cashRefundRecords:String(returns.length),cashRefundRecordedMinor:String(returns.length*40),
  internalPayoutRecords:'0',internalPayoutMinor:'0',
  cashRecordedOnlyRecords:String(returns.length),invalidInternalPayoutRecords:'0'
 },
 recordedRefundChannels:{cashCount:String(returns.length),cashMinor:String(returns.length*40),
  manualBankCount:'0',manualBankMinor:'0',manualMobileCount:'0',manualMobileMinor:'0',
  exchangeCreditCount:'0',exchangeCreditMinor:'0'},
 recordedRefundSource:{
  originalPaidMinor:'100',originalInvoiceTotalMinor:'100',originalCollectedMinor:'100',
  recordedRefundMinor:String(returns.length*40),documentRefundMinor:'0',
  documentCreditMinor:'0',standaloneLegacyRefundMinor:String(returns.length*40),
  partialRefundMismatchDocuments:'0',fullRefundMismatchDocuments:'0',
  recordedRefundCount:String(returns.length)
 },
 saleEvents:[sale],returns,original:stored,
 coverage:{fullDocuments:'0',partialDocuments:'0',refundRecords:String(returns.length),
  nonRestockReceivedLines:'0',undeliveredPartialLines:'0',fullWithoutRestockLines:'0',
  legacyPhysicalRefundDocuments:String(returns.length)},
 salesOverflow:false,returnsOverflow:false
});
test('GL05Q full original sale and one physical return can show candidate only',()=>{
 const x=assessReturnCogsSource(state());
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.sourceCostMinor,'40');
 assert.equal(x.originalBookedCogsMinor,'80');
 assert.equal(x.postedReversalJournal,false);
 assert.equal(x.canPostJournal,false);
 assert.equal(x.inventoryAssetBalanceReconciled,false);
 assert.equal(x.journalReceiptDigestReplayed,false);
});
test('GL05Q partial returns: cumulative original quantity and rounded cost bounded',()=>{
 const x=assessReturnCogsSource(state([ret('1','40'),ret('1','40')]));
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.sourceCostMinor,'80');
 const over=assessReturnCogsSource(state([ret('1','40'),ret('1','40'),ret('1','40')]));
 assert.equal(over.status,'BLOCKED');
 assert.ok(over.blockers.includes('RETURN_CUMULATIVE_COST_OVER_CEILING'));
 assert.equal(over.sourceCostMinor,null);
});
test('GL05Q tampered cost, missing original link/source/doc/audit fail closed',()=>{
 const bad=[
 state([{...ret(),originSaleId:null}]),
 state([{...ret(),costMinor:'41',assetAfter:'261'}]),
 state([{...ret(),sourceProven:false}]),
 state([{...ret(),documentProven:false}]),
 {...state(),original:{...stored,cogsAuditCount:'0'}},
 {...state(),salesOverflow:true},
 {...state(),documentCount:'2'},
 {...state(),saleEvents:[{...sale,sourceProven:false}]},
 {...state(),returns:[]}
 ];
 for(const v of bad){
  const x=assessReturnCogsSource(v);
  assert.equal(x.status,'BLOCKED');
  assert.equal(x.sourceCostMinor,null);
  assert.equal(x.canPostJournal,false);
 }
});
test('GL05Q known missing return source is NOT zero-cost reversal',()=>{
 const x=assessReturnCogsSource({...state([]),documentCount:'1'});
 assert.equal(x.status,'BLOCKED');
 assert.equal(x.sourceCostMinor,null);
 assert.ok(x.blockers.includes('NO_PHYSICAL_RETURN_SOURCE'));
});

test('GL05Q duplicated stock movement or cost evidence never doubles a reversal candidate',()=>{
 const first=ret();
 const repeatedMovement={...first,documentId:randomUUID()};
 const repeatedEvidence={...ret(),evidenceId:first.evidenceId};
 for(const second of [repeatedMovement,repeatedEvidence]){
  const result=assessReturnCogsSource(state([first,second]));
  assert.equal(result.status,'BLOCKED');
  assert.ok(result.blockers.includes('RETURN_SOURCE_EVIDENCE_DUPLICATED'));
  assert.equal(result.sourceCostMinor,null);
  assert.equal(result.canPostJournal,false);
 }
});

test('GL05R full tracked return is disclosed but not certified as COGS reversal',()=>{
 const x=assessReturnCogsSource({...state(),documentCount:'1',
  coverage:{fullDocuments:'1',partialDocuments:'0',refundRecords:'0',
   nonRestockReceivedLines:'0',undeliveredPartialLines:'0',fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'}});
 assert.equal(x.status,'BLOCKED');
 assert.ok(x.blockers.includes('FULL_TRACKED_RETURN_COST_CUSTODY_UNVERIFIED'));
 assert.equal(x.canPostJournal,false);
});
test('GL05R damaged non-restocked goods and undelivered cancellations fail closed',()=>{
 const c={fullDocuments:'0',partialDocuments:'1',refundRecords:'0',
  nonRestockReceivedLines:'1',undeliveredPartialLines:'1',fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'};
 const x=assessReturnCogsSource({...state(),coverage:c});
 assert.equal(x.status,'BLOCKED');
 assert.ok(x.blockers.includes('NONRESTOCKABLE_RETURN_COST_NOT_REVERSIBLE'));
 assert.ok(x.blockers.includes('UNDELIVERED_CANCELLATION_NOT_SALE_COGS'));
 assert.equal(x.sourceCostMinor,null);
});
test('GL05R full unstocked lines or mismatched document counts remain unverified',()=>{
 const x=assessReturnCogsSource({...state(),documentCount:'1',
  coverage:{fullDocuments:'1',partialDocuments:'0',refundRecords:'0',
   nonRestockReceivedLines:'0',undeliveredPartialLines:'0',fullWithoutRestockLines:'1',legacyPhysicalRefundDocuments:'0'}});
 assert.equal(x.status,'BLOCKED');
 assert.ok(x.blockers.includes('FULL_RETURN_WITHOUT_PHYSICAL_RESTOCK'));
 const mismatch=assessReturnCogsSource({...state(),coverage:{
  fullDocuments:'1',partialDocuments:'1',refundRecords:'1',
  nonRestockReceivedLines:'0',undeliveredPartialLines:'0',fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'}});
 assert.ok(mismatch.blockers.includes('RETURN_DOCUMENT_CLASSIFICATION_UNVERIFIED'));
 const missing=assessReturnCogsSource({...state(),coverage:null});
 assert.ok(missing.blockers.includes('RETURN_DOCUMENT_CLASSIFICATION_UNVERIFIED'));
});

test('GL05S active location source requires exact original-location stock witness',()=>{
 const r=ret();
 const x=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,locationRequired:true,locationProven:false}}]));
 assert.equal(x.status,'BLOCKED');
 assert.ok(x.blockers.includes('RETURN_LOCATION_CUSTODY_UNVERIFIED'));
 assert.equal(x.sourceCostMinor,null);
 const verified=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,locationRequired:true,locationProven:true}}]));
 assert.equal(verified.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(verified.custodyEvidence.locationRequired,1);
 assert.equal(verified.custodyEvidence.locationProven,1);
 assert.equal(verified.canPostJournal,false);
});
test('GL05S pharmacy original batch source requires exact quarantine return linkage',()=>{
 const r=ret();
 const bad=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,batchRequired:true,batchProven:false}}]));
 assert.ok(bad.blockers.includes('RETURN_BATCH_CUSTODY_UNVERIFIED'));
 const found=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,batchRequired:true,batchProven:true}}]));
 assert.equal(found.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(found.custodyEvidence.batchProven,1);
 assert.equal(found.postedReversalJournal,false);
});
test('GL05S serial custody must have matched RETURNED and RESTOCKED identities',()=>{
 const r=ret();
 const missing=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,serialRequired:true,serialProven:false}}]));
 assert.equal(missing.status,'BLOCKED');
 assert.ok(missing.blockers.includes('RETURN_SERIAL_CUSTODY_UNVERIFIED'));
 const seen=assessReturnCogsSource(state([{...r,
  custodyEvidence:{...r.custodyEvidence!,serialRequired:true,serialProven:true}}]));
 assert.equal(seen.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(seen.custodyEvidence.serialRequired,1);
 assert.equal(seen.canPostJournal,false);
});
test('GL05S absent or malformed runtime custody witness always fails closed',()=>{
 const r=ret();
 for(const broken of [null,
  {...r.custodyEvidence!,serialRequired:'true'},
  {...r.custodyEvidence!,locationRequired:true,unexpectedFlag:false}]){
  const result=assessReturnCogsSource(state([{...r,custodyEvidence:broken as typeof r.custodyEvidence}]));
  assert.equal(result.status,'BLOCKED');
  assert.ok(result.blockers.includes('RETURN_CUSTODY_EVIDENCE_UNAVAILABLE'));
  assert.equal(result.sourceCostMinor,null);
 }
});

test('GL05T partial Return refund-money record is not a second physical document',()=>{
 const r={...ret(),kind:'RETURN',documentKind:'PARTIAL'};
 const x=assessReturnCogsSource({
  ...state([r]),documentCount:'2',
  partialPhysicalCoverage:{...state().partialPhysicalCoverage!,lineCount:'1',physicalLineCount:'1',verifiedPhysicalLineCount:'1',expectedRestockPieces:'1',observedRestockPieces:'1'},
  recordedRefundSource:{...state([r]).recordedRefundSource!,
   documentRefundMinor:'40',standaloneLegacyRefundMinor:'0'},
  coverage:{fullDocuments:'0',partialDocuments:'1',refundRecords:'1',
   nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
   fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'}
 });
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.returnDocuments,'2');
 assert.equal(x.physicalReturnDocuments,'1');
 assert.equal(x.sourceCostMinor,'40');
 assert.equal(x.refundMoneyReconciled,false);
 assert.equal(x.canPostJournal,false);
});
test('GL05T full tracked return and its paid refund are one physical document only',()=>{
 const r={...ret(),kind:'RETURN',documentKind:'FULL'};
 const x=assessReturnCogsSource({
  ...state([r]),documentCount:'2',
  recordedRefundSource:{...state([r]).recordedRefundSource!,
   documentRefundMinor:'40',standaloneLegacyRefundMinor:'0'},
  coverage:{fullDocuments:'1',partialDocuments:'0',refundRecords:'1',
   nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
   fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'}
 });
 assert.equal(x.status,'BLOCKED');
 assert.equal(x.physicalReturnDocuments,'1');
 assert.ok(x.blockers.includes('FULL_TRACKED_RETURN_COST_CUSTODY_UNVERIFIED'));
 assert.ok(!x.blockers.includes('RETURN_PHYSICAL_DOCUMENT_COVERAGE_UNVERIFIED'));
 assert.equal(x.canPostJournal,false);
});
test('GL05T document kind and independent physical counts must agree',()=>{
 const bad=assessReturnCogsSource(state([{...ret(),documentKind:'PARTIAL'}]));
 assert.equal(bad.status,'BLOCKED');
 assert.ok(bad.blockers.includes('RETURN_DOCUMENT_KIND_UNVERIFIED'));
 const missing=assessReturnCogsSource({...state(),
  coverage:{...state().coverage!,legacyPhysicalRefundDocuments:'0'}});
 assert.equal(missing.status,'BLOCKED');
 assert.ok(missing.blockers.includes('RETURN_PHYSICAL_DOCUMENT_COVERAGE_UNVERIFIED'));
 const bogus=assessReturnCogsSource({...state(),
  coverage:{...state().coverage!,legacyPhysicalRefundDocuments:'2'}});
 assert.equal(bogus.status,'BLOCKED');
 assert.ok(bogus.blockers.includes('RETURN_DOCUMENT_CLASSIFICATION_UNVERIFIED'));
});

test('GL05U recorded partial refunds match document amount, not event count',()=>{
 const r={...ret(),kind:'RETURN',documentKind:'PARTIAL'};
 const scenario={...state([r]),documentCount:'3',partialPhysicalCoverage:{...state().partialPhysicalCoverage!,lineCount:'1',physicalLineCount:'1',verifiedPhysicalLineCount:'1',expectedRestockPieces:'1',observedRestockPieces:'1'},
  coverage:{
  fullDocuments:'0',partialDocuments:'1',refundRecords:'2',
  nonRestockReceivedLines:'0',undeliveredPartialLines:'0',
  fullWithoutRestockLines:'0',legacyPhysicalRefundDocuments:'0'
 },cashPayoutSource:{...state([r]).cashPayoutSource!,
  cashRefundRecords:'2',cashRefundRecordedMinor:'40',cashRecordedOnlyRecords:'2'},
 recordedRefundChannels:{...state([r]).recordedRefundChannels!,
  cashCount:'2',cashMinor:'40'},
 recordedRefundSource:{...state([r]).recordedRefundSource!,
  recordedRefundMinor:'40',documentRefundMinor:'40',standaloneLegacyRefundMinor:'0',
  recordedRefundCount:'2'}};
 const x=assessReturnCogsSource(scenario);
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.recordedRefundSourceMatched,true);
 assert.equal(x.refundMoneyReconciled,false);
 assert.equal(x.canPostJournal,false);
});
test('GL05U mismatched payment, document refund, credit, duplicate money fail closed',()=>{
 const bad=[
  {originalCollectedMinor:'99'},
  {recordedRefundMinor:'41'},
  {recordedRefundMinor:'101',standaloneLegacyRefundMinor:'101'},
  {documentCreditMinor:'101'},
  {partialRefundMismatchDocuments:'1'},
  {fullRefundMismatchDocuments:'1'},
  {recordedRefundCount:'501'},
  {originalPaidMinor:'101'},
  {documentRefundMinor:'-1'}
 ];
 for(const delta of bad){
  const x=assessReturnCogsSource({...state(),
   recordedRefundSource:{...state().recordedRefundSource!,...delta}});
  assert.equal(x.status,'BLOCKED');
  assert.ok(x.blockers.includes('RECORDED_REFUND_DOCUMENT_SOURCE_MISMATCH'));
  assert.equal(x.recordedRefundSourceMatched,false);
  assert.equal(x.sourceCostMinor,null);
  assert.equal(x.canPostJournal,false);
 }
});
test('GL05U partial and standalone legacy refund cannot be mixed as one source',()=>{
 const src=state();
 const x=assessReturnCogsSource({...src,coverage:{
  ...src.coverage!,partialDocuments:'1'},documentCount:'2',
  recordedRefundSource:{...src.recordedRefundSource!,documentRefundMinor:'0',
   standaloneLegacyRefundMinor:'40'}});
 assert.equal(x.status,'BLOCKED');
 assert.ok(x.blockers.includes('MIXED_PARTIAL_AND_LEGACY_REFUND_SOURCE_UNVERIFIED'));
});

test('GL05V recorded cash is not internally disbursed without payout event',()=>{
 const result=assessReturnCogsSource(state());
 assert.equal(result.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(result.cashPayoutStatus,'RECORDED_CASH_NOT_FULLY_DISBURSED');
 assert.equal(result.cashPayoutSourceMatched,true);
 assert.equal(result.refundMoneyReconciled,false);
 assert.equal(result.canPostJournal,false);
});
test('GL05V paired immutable drawer evidence changes status, never posts',()=>{
 const src=state();const result=assessReturnCogsSource({...src,
  cashPayoutSource:{...src.cashPayoutSource!,
   internalPayoutRecords:'1',internalPayoutMinor:'40',
   cashRecordedOnlyRecords:'0'}});
 assert.equal(result.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(result.cashPayoutStatus,'INTERNAL_DRAWER_PAYOUT_MATCHED');
 assert.equal(result.refundMoneyReconciled,false);
 assert.equal(result.canPostJournal,false);
});
test('GL05V absent/malformed, overpayment, impossible counts and invalid drawer pairs fail closed',()=>{
 const base=state();const corrupt=[
  null,{internalPayoutMinor:'41'},
  {internalPayoutRecords:'2'},{cashRecordedOnlyRecords:'1',internalPayoutRecords:'1'},
  {invalidInternalPayoutRecords:'1'},
  {cashRefundRecordedMinor:'101'},{cashRefundRecords:'501'},
  {internalPayoutRecords:'1',internalPayoutMinor:'40',cashRecordedOnlyRecords:'1'},
  {cashRefundRecordedMinor:'-1'}
 ];
 for(const change of corrupt){
  const result=assessReturnCogsSource({...base,
   cashPayoutSource:change===null?null:{...base.cashPayoutSource!,...change}});
  assert.equal(result.status,'BLOCKED');
  assert.ok(result.blockers.includes('INTERNAL_CASH_PAYOUT_SOURCE_CONFLICT'));
  assert.equal(result.cashPayoutStatus,'SOURCE_CONFLICT');
  assert.equal(result.canPostJournal,false);
 }
});
test('GL05V no cash refunds is not proof that a payout happened',()=>{
 const src=state();const result=assessReturnCogsSource({...src,
  cashPayoutSource:{cashRefundRecords:'0',cashRefundRecordedMinor:'0',
   internalPayoutRecords:'0',internalPayoutMinor:'0',
   cashRecordedOnlyRecords:'0',invalidInternalPayoutRecords:'0'}});
 assert.equal(result.cashPayoutSourceMatched,true);
 assert.equal(result.cashPayoutStatus,'NO_CASH_REFUNDS');
 assert.equal(result.canPostJournal,false);
});

test('GL05W zero internal cash payouts means no shift-close claim',()=>{
 const x=assessReturnCogsSource(state());
 assert.equal(x.cashShiftCloseSourceMatched,true);
 assert.equal(x.cashShiftCloseStatus,'NO_INTERNAL_PAYOUTS');
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.refundMoneyReconciled,false);
 assert.equal(x.canPostJournal,false);
});
test('GL05W internal payout with CLOSED matching shift distinguishes source from external settlement',()=>{
 const start=state(), payout={...start.cashPayoutSource!,
  internalPayoutRecords:'1',internalPayoutMinor:'40',cashRecordedOnlyRecords:'0'};
 const x=assessReturnCogsSource({...start,cashPayoutSource:payout,
  cashShiftCloseSource:{payoutShiftCount:'1',closedMatchedShiftCount:'1',
   openShiftCount:'0',invalidShiftCount:'0'}});
 assert.equal(x.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(x.cashPayoutStatus,'INTERNAL_DRAWER_PAYOUT_MATCHED');
 assert.equal(x.cashShiftCloseStatus,'CLOSED_SHIFTS_MATCHED');
 assert.equal(x.cashShiftCloseSourceMatched,true);
 assert.equal(x.canPostJournal,false);
});
test('GL05W payout in OPEN shift is pending, not falsely closed',()=>{
 const start=state(), payout={...start.cashPayoutSource!,
  internalPayoutRecords:'1',internalPayoutMinor:'40',cashRecordedOnlyRecords:'0'};
 const x=assessReturnCogsSource({...start,cashPayoutSource:payout,
  cashShiftCloseSource:{payoutShiftCount:'1',closedMatchedShiftCount:'0',
   openShiftCount:'1',invalidShiftCount:'0'}});
 assert.equal(x.cashShiftCloseStatus,'OPEN_SHIFTS_PENDING');
 assert.equal(x.cashShiftCloseSourceMatched,true);
 assert.equal(x.refundMoneyReconciled,false);
 assert.equal(x.canPostJournal,false);
});
test('GL05W wrong shift snapshot, orphan and inflated shift counts fail closed',()=>{
 const start=state(), payout={...start.cashPayoutSource!,
  internalPayoutRecords:'1',internalPayoutMinor:'40',cashRecordedOnlyRecords:'0'};
 for(const close of [
  null,
  {payoutShiftCount:'1',closedMatchedShiftCount:'0',openShiftCount:'0',invalidShiftCount:'1'},
  {payoutShiftCount:'2',closedMatchedShiftCount:'2',openShiftCount:'0',invalidShiftCount:'0'},
  {payoutShiftCount:'1',closedMatchedShiftCount:'1',openShiftCount:'1',invalidShiftCount:'0'},
  {payoutShiftCount:'1',closedMatchedShiftCount:'bad',openShiftCount:'0',invalidShiftCount:'0'}
 ]){
  const x=assessReturnCogsSource({...start,cashPayoutSource:payout,
   cashShiftCloseSource:close});
  assert.equal(x.status,'BLOCKED');
  assert.equal(x.cashShiftCloseSourceMatched,false);
  assert.equal(x.cashShiftCloseStatus,'SOURCE_CONFLICT');
  assert.ok(x.blockers.includes('CASH_SHIFT_CLOSE_SOURCE_CONFLICT'));
  assert.equal(x.sourceCostMinor,null);
  assert.equal(x.canPostJournal,false);
 }
});

test('GL05X CASH recorded refunds are not independent cash handover',()=>{
 const r=assessReturnCogsSource(state());
 assert.equal(r.recordedRefundChannelsMatched,true);
 assert.equal(r.externalSettlementStatus,'INTERNAL_CASH_NOT_INDEPENDENT');
 assert.equal(r.externalSettlementVerified,false);
 assert.equal(r.canPostJournal,false);
});
test('GL05X manually recorded bank/mobile refund has no independent settlement proof',()=>{
 const original=state();
 const next={...original,
  recordedRefundChannels:{cashCount:'0',cashMinor:'0',
   manualBankCount:'1',manualBankMinor:'20',manualMobileCount:'1',
   manualMobileMinor:'20',exchangeCreditCount:'0',exchangeCreditMinor:'0'},
  cashPayoutSource:{cashRefundRecords:'0',cashRefundRecordedMinor:'0',
   internalPayoutRecords:'0',internalPayoutMinor:'0',cashRecordedOnlyRecords:'0',
   invalidInternalPayoutRecords:'0'}
 };
 const result=assessReturnCogsSource({...next,
  recordedRefundSource:{...next.recordedRefundSource!,recordedRefundCount:'2'}});
 assert.equal(result.recordedRefundChannelsMatched,true);
 assert.equal(result.externalSettlementStatus,'MANUAL_NONCASH_UNVERIFIED');
 assert.equal(result.externalSettlementVerified,false);
 assert.equal(result.canPostJournal,false);
});
test('GL05X exchange credit stays noncash and never confirms payout',()=>{
 const original=state();
 const result=assessReturnCogsSource({...original,
  recordedRefundChannels:{cashCount:'0',cashMinor:'0',manualBankCount:'0',
   manualBankMinor:'0',manualMobileCount:'0',manualMobileMinor:'0',
   exchangeCreditCount:'1',exchangeCreditMinor:'40'},
  cashPayoutSource:{cashRefundRecords:'0',cashRefundRecordedMinor:'0',
   internalPayoutRecords:'0',internalPayoutMinor:'0',cashRecordedOnlyRecords:'0',
   invalidInternalPayoutRecords:'0'}});
 assert.equal(result.externalSettlementStatus,'EXCHANGE_CREDIT_NOT_CASH');
 assert.equal(result.externalSettlementVerified,false);
 assert.equal(result.canPostJournal,false);
});
test('GL05X tampered/missing refund channel totals and counts fail closed',()=>{
 const original=state();
 for(const delta of [
  null,{manualBankMinor:'10'},{cashCount:'2'},
  {exchangeCreditCount:'-1'},{cashMinor:'bad'},
  {cashCount:'501'},{manualMobileCount:'2'}
 ]){
  const result=assessReturnCogsSource({...original,
   recordedRefundChannels:delta===null?null:{...original.recordedRefundChannels!,...delta}});
  assert.equal(result.recordedRefundChannelsMatched,false);
  assert.equal(result.externalSettlementStatus,'SOURCE_CONFLICT');
  assert.ok(result.blockers.includes('RECORDED_REFUND_CHANNEL_SOURCE_CONFLICT'));
  assert.equal(result.sourceCostMinor,null);
  assert.equal(result.canPostJournal,false);
 }
});

test('GL05X recorded CASH channel must match independent internal drawer source counts and money',()=>{
 const src=state();
 for(const cash of [
  {...src.cashPayoutSource!,cashRefundRecords:'0'},
  {...src.cashPayoutSource!,cashRefundRecordedMinor:'39'},
  null
 ]){
  const result=assessReturnCogsSource({...src,cashPayoutSource:cash});
  assert.equal(result.recordedRefundChannelsMatched,false);
  assert.ok(result.blockers.includes('RECORDED_REFUND_CHANNEL_SOURCE_CONFLICT'));
  assert.equal(result.sourceCostMinor,null);
  assert.equal(result.canPostJournal,false);
 }
});

test('GL05Z financial scope distinguishes legacy partial from full source and tracked incomplete writer',()=>{
 const partial=assessReturnCogsSource(state());
 assert.equal(partial.adjustmentScope,'LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE');
 assert.equal(partial.postedReversalJournal,false);
 assert.equal(partial.journalReadbackStatus,'READBACK_UNAVAILABLE');
 const full=assessReturnCogsSource(state([ret('2','80')]));
 assert.equal(full.adjustmentScope,'LEGACY_FULL_SOURCE_PROOF_REQUIRED');
 const trackedPartial={...state(),invoiceTrackedOrder:true,coverage:{
  ...state().coverage!,legacyPhysicalRefundDocuments:'0',partialDocuments:'1'
 }};
 const t=assessReturnCogsSource(trackedPartial);
 assert.equal(t.adjustmentScope,'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE');
 assert.equal(t.canPostJournal,false);
 const trackedFull=assessReturnCogsSource({...state(),invoiceTrackedOrder:true,
  coverage:{...state().coverage!,legacyPhysicalRefundDocuments:'0',fullDocuments:'1'}});
 assert.equal(trackedFull.adjustmentScope,'TRACKED_FULL_WRITER_NOT_AVAILABLE');
});

test('GL05AA three-unit source cost 100 allocates 33+34+33 by physical timeline (not input order)',()=>{
 const first={...ret('1','33'),returnAt:'2020-05-05T05:00:00.000000Z',
  beforePieces:'7',afterPieces:'8',assetBefore:'200',assetAfter:'233'};
 const second={...ret('1','34'),returnAt:'2020-05-06T05:00:00.000000Z',
  beforePieces:'8',afterPieces:'9',assetBefore:'233',assetAfter:'267'};
 const third={...ret('1','33'),returnAt:'2020-05-07T05:00:00.000000Z',
  beforePieces:'9',afterPieces:'10',assetBefore:'267',assetAfter:'300'};
 const orig={...sale,deltaPieces:'-3',beforePieces:'10',afterPieces:'7',
  costMinor:'100',assetBefore:'300',assetAfter:'200'};
 const receipts={...state([first,second,third]),saleEvents:[orig],
  original:{...stored,cogsDebitMinor:'100',cogsCreditMinor:'100'},
  recordedRefundSource:{...state([first,second,third]).recordedRefundSource!,
   originalPaidMinor:'300',originalInvoiceTotalMinor:'300',originalCollectedMinor:'300'}};
 const verified=assessReturnCogsSource({...receipts,returns:[third,first,second]});
 assert.equal(verified.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED',JSON.stringify(verified.blockers));
 assert.equal(verified.adjustmentScope,'LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE');
 assert.equal(verified.sourceCostMinor,'100');
 assert.equal(verified.costAllocationMode,'CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY');
 assert.deepEqual(verified.costAllocations.map(a=>a.costMinor),['33','34','33']);
 assert.deepEqual(verified.costAllocations.map(a=>a.cumulativeRestoredCostMinor),['33','67','100']);
 assert.deepEqual(verified.costAllocations.map(a=>a.cumulativeReturnedPieces),['1','2','3']);
 assert.deepEqual(verified.costAllocations.map(a=>a.remainingUnrestoredCostMinor),['67','33','0']);
 assert.equal(verified.canPostJournal,false);
 const wrongCumulative=assessReturnCogsSource({...receipts,
  returns:[first,{...second,costMinor:'33',assetAfter:'266'},third]});
 assert.equal(wrongCumulative.status,'BLOCKED');
 assert.ok(wrongCumulative.blockers.includes('RETURN_COST_ALLOCATION_MISMATCH'));
 assert.deepEqual(wrongCumulative.costAllocations,[]);
});
test('GL05AA invalid, reversed or tampered physical timestamps block source cost',()=>{
 const base=ret();
 for(const changed of [
  {...base,returnAt:'2019-05-05T05:00:00.000000Z'},
  {...base,returnAt:'2020-02-31T05:00:00.000000Z'},
  {...base,returnAt:'2020-05-05T05:00:00+06:00'},
  {...base,returnAt:''}
 ]){
  const output=assessReturnCogsSource(state([changed]));
  assert.equal(output.status,'BLOCKED',changed.returnAt);
  assert.equal(output.sourceCostMinor,null);
  assert.deepEqual(output.costAllocations,[]);
 }
 const badOriginal=assessReturnCogsSource({...state(),
  saleEvents:[{...sale,saleAt:'2020-02-31T05:00:00.000000Z'}]});
 assert.equal(badOriginal.status,'BLOCKED');
 assert.ok(badOriginal.blockers.includes('ORIGINAL_SALE_COST_UNVERIFIED'));
});
test('GL05AA single partial source allocation never becomes a posted financial journal',()=>{
 const output=assessReturnCogsSource(state());
 assert.equal(output.costAllocations.length,1);
 assert.equal(output.costAllocations[0].costMinor,'40');
 assert.equal(output.costAllocations[0].cumulativeReturnedPieces,'1');
 assert.equal(output.costAllocations[0].remainingUnrestoredCostMinor,'40');
 assert.equal(output.journalReadbackStatus,'READBACK_UNAVAILABLE');
 assert.equal(output.canPostJournal,false);
 assert.equal(output.postedReversalJournal,false);
});

test('GL05AB partial document all-line proof: candidate is read-only and exact once',()=>{
 const partialId=randomUUID();
 const first={...ret('1','40',partialId),kind:'RETURN',documentKind:'PARTIAL',
  returnAt:'2020-05-05T05:00:00.000000Z'};
 const second={...ret('1','40',partialId),kind:'RETURN',documentKind:'PARTIAL',
  returnAt:'2020-05-06T05:00:00.000000Z',beforePieces:'9',afterPieces:'10',
  assetBefore:'260',assetAfter:'300'};
 const baseline=state([second,first]);
 const partial:ReturnSource={...baseline,invoiceTrackedOrder:true,documentCount:'1',
  original:null,
  trackedJournal:{mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY',
   status:'PAIRED_POSTED_RECEIPTS_MATCHED',invoiceId,
   postedOriginalCogsMinor:'80',invoiceReceiptDigest:'a'.repeat(64),
   cogsReceiptDigest:'b'.repeat(64),blockers:[],
   historicalPhysicalSourceRecomputed:false,refundOrReturnReconciled:false,
   inventoryAssetBalanceReconciled:false,canPostJournal:false},
  coverage:{...baseline.coverage!,partialDocuments:'1',legacyPhysicalRefundDocuments:'0',
   refundRecords:'0'},
  partialPhysicalCoverage:{lineCount:'2',physicalLineCount:'2',
   verifiedPhysicalLineCount:'2',missingOrMismatchedLines:'0',
   expectedRestockPieces:'2',observedRestockPieces:'2',
   orphanReturnMovements:'0',documentsWithoutPhysicalRestock:'0',
   ambiguousOriginalSaleLines:'0'},
  recordedRefundSource:{...baseline.recordedRefundSource!,recordedRefundMinor:'0',
   documentRefundMinor:'0',documentCreditMinor:'80',standaloneLegacyRefundMinor:'0',
   recordedRefundCount:'0'},
  recordedRefundChannels:{...baseline.recordedRefundChannels!,
   cashCount:'0',cashMinor:'0'},
  cashPayoutSource:{...baseline.cashPayoutSource!,
   cashRefundRecords:'0',cashRefundRecordedMinor:'0',cashRecordedOnlyRecords:'0'}
 };
 const good=assessReturnCogsSource(partial);
 assert.equal(good.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED',good.blockers.join(','));
 assert.equal(good.partialPhysicalCoverageMatched,true);
 assert.equal(good.adjustmentScope,'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE');
 assert.equal(good.costAllocations.length,2);
 assert.equal(good.sourceCostMinor,'80');
 assert.equal(good.canPostJournal,false);
 for(const changes of [
  {verifiedPhysicalLineCount:'1',missingOrMismatchedLines:'1'},
  {physicalLineCount:'1',verifiedPhysicalLineCount:'1',expectedRestockPieces:'1',
   observedRestockPieces:'1'},
  {orphanReturnMovements:'1'},
  {ambiguousOriginalSaleLines:'1'},
  {documentsWithoutPhysicalRestock:'1'},
  {expectedRestockPieces:'3'},
  {lineCount:'501'},
  {missingOrMismatchedLines:'oops'}
 ]){
  const bad=assessReturnCogsSource({...partial,
   partialPhysicalCoverage:{...partial.partialPhysicalCoverage!,...changes}});
  assert.equal(bad.status,'BLOCKED',JSON.stringify(changes));
  assert.ok(bad.blockers.includes('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH')||
   bad.blockers.includes('RETURN_PHYSICAL_DOCUMENT_COVERAGE_UNVERIFIED'));
  assert.equal(bad.sourceCostMinor,null);
  assert.deepEqual(bad.costAllocations,[]);
  assert.equal(bad.canPostJournal,false);
 }
 const missing=assessReturnCogsSource({...partial,partialPhysicalCoverage:null});
 assert.ok(missing.blockers.includes('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH'));
 assert.equal(missing.sourceCostMinor,null);
});
test('GL05AB rejects a phantom partial movement without an original document',()=>{
 const prior=state();
 const broken=assessReturnCogsSource({...prior,partialPhysicalCoverage:{
  ...prior.partialPhysicalCoverage!,orphanReturnMovements:'1'}});
 assert.equal(broken.status,'BLOCKED');
 assert.ok(broken.blockers.includes('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH'));
 assert.equal(broken.postedReversalJournal,false);
});
