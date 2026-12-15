/** GL05Q. Existing immutable sale, original cost and physical return source
 * check. No new migration: reuses GL05M stored COGS journal Owner reader,
 * originalCogsSourceProofSql, and existing return/stock evidence tables.
 * A positive result is a READ-ONLY COST CANDIDATE, NOT a posting admission.
 */
import type {PoolClient} from 'pg';
import {originalCogsSourceProofSql} from './original-cogs-source-proof.js';
import {returnCustodyWitnessSql} from './gl-return-custody-witness.js';
import {fullReturnOriginalSaleJoinSql,partialReturnOriginalSaleJoinSql,returnDocumentIdentitySql} from './gl-return-document-link.js';
import {returnPartialPhysicalCoverageSql,type PartialPhysicalCoverage} from './gl-return-partial-physical-coverage.js';
import {returnRecordedRefundSourceSql} from './gl-return-recorded-refund-source.js';
import {returnCashPayoutEvidenceSql} from './gl-return-cash-payout-evidence.js';
import {returnCashShiftCloseSourceSql} from './gl-return-cash-shift-close-source.js';
import {returnRecordedRefundChannelsSql} from './gl-return-refund-channels.js';
import {classifyReturnJournalReadback,type ReturnJournalReadback} from './gl-return-journal-readback.js';
import {loadTrackedOriginalSourceTx,type TrackedOriginalAssessment} from './gl-tracked-original-source.js';
import {loadTrackedJournalReadbackTx,type TrackedJournalAssessment} from './gl-tracked-original-journal-readback.js';
import {assessPartialDocumentCostReview} from './gl-partial-return-document-cost.js';
import {assessPartialDocumentMoneyReview,type PartialDocumentMoneySourceRow} from './gl-partial-return-document-money.js';
import {assessPartialAdjustmentReview} from './gl-partial-return-adjustment-review.js';
import {assessPartialRefundSettlementTriage} from './gl-partial-refund-settlement-triage.js';
import {assessPartialTaxReceivableReview,type InvoiceFinancialSource} from './gl-partial-tax-receivable-review.js';
import {partialTaxReceivableSourceSql} from './gl-partial-tax-receivable-sql.js';
import {partialDocumentMoneyReadbackSql} from './gl-partial-return-document-money-sql.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unsigned=/^(0|[1-9][0-9]*)$/,signed=/^(0|-?[1-9][0-9]*|[1-9][0-9]*)$/;
const MAX=9007199254740991n;
const parse=(x:unknown,negative=false):bigint|null=>{
 if(typeof x!=='string'||!(negative?signed:unsigned).test(x))return null;
 const n=BigInt(x);return n<=MAX&&n>=-MAX?n:null;
};
export type SaleProof={
 id:string;invoiceLineId:string;productId:string;deltaPieces:string;beforePieces:string;
 afterPieces:string;saleAt:string;costMinor:string|null;assetBefore:string|null;assetAfter:string|null;
 unknownBefore:string|null;unknownAfter:string|null;sourceProven:boolean;
 evidenceId:string|null;sourceEvidence:unknown;
};
export type ReturnCustodyEvidence={
 locationRequired:boolean;locationProven:boolean;
 batchRequired:boolean;batchProven:boolean;
 serialRequired:boolean;serialProven:boolean;
};
export type ReturnProof={
 id:string;invoiceLineId:string;productId:string;kind:string;deltaPieces:string;
 beforePieces:string;afterPieces:string;returnAt:string;originSaleId:string|null;
 documentId:string|null;documentKind:string|null;documentProven:boolean;
 costMinor:string|null;assetBefore:string|null;assetAfter:string|null;
 unknownBefore:string|null;unknownAfter:string|null;sourceProven:boolean;
 evidenceId:string|null;sourceEvidence:unknown;
 custodyEvidence:ReturnCustodyEvidence|null;
};
export type BookedOriginal={
 cogsJournalId:string|null;cogsDebitMinor:string|null;cogsCreditMinor:string|null;
 cogsAuditCount:string|null;cogsSourceKind:string|null;cogsSourceId:string|null;
};
/** Source-owned document classes. A recorded refund is not physical restock. */
export type ReturnCoverage={
 fullDocuments:string;partialDocuments:string;refundRecords:string;
 nonRestockReceivedLines:string;undeliveredPartialLines:string;
 fullWithoutRestockLines:string;legacyPhysicalRefundDocuments:string;
};
export type RecordedRefundSource={
 originalPaidMinor:string;originalInvoiceTotalMinor:string;originalCollectedMinor:string;
 recordedRefundMinor:string;documentRefundMinor:string;documentCreditMinor:string;
 standaloneLegacyRefundMinor:string;partialRefundMismatchDocuments:string;
 fullRefundMismatchDocuments:string;recordedRefundCount:string;
};
export type CashPayoutSource={
 cashRefundRecords:string;cashRefundRecordedMinor:string;
 internalPayoutRecords:string;internalPayoutMinor:string;
 cashRecordedOnlyRecords:string;invalidInternalPayoutRecords:string;
};
export type CashShiftCloseSource={
 payoutShiftCount:string;closedMatchedShiftCount:string;
 openShiftCount:string;invalidShiftCount:string;
};
export type RecordedRefundChannels={
 cashCount:string;cashMinor:string;
 manualBankCount:string;manualBankMinor:string;
 manualMobileCount:string;manualMobileMinor:string;
 exchangeCreditCount:string;exchangeCreditMinor:string;
};
export type ReturnSource={
 invoiceId:string;invoiceFound:boolean;invoiceTrackedOrder:boolean|null;documentCount:string;
 journalEvidence:ReturnJournalReadback|null;
 trackedOriginal?:TrackedOriginalAssessment|null;
 trackedJournal?:TrackedJournalAssessment|null;
 saleEvents:readonly SaleProof[];returns:readonly ReturnProof[];
 original:BookedOriginal|null;coverage:ReturnCoverage|null;
 partialPhysicalCoverage:PartialPhysicalCoverage|null;
 recordedRefundSource:RecordedRefundSource|null;
 cashPayoutSource:CashPayoutSource|null;
 cashShiftCloseSource:CashShiftCloseSource|null;
 recordedRefundChannels:RecordedRefundChannels|null;
 salesOverflow:boolean;returnsOverflow:boolean;
 partialDocumentMoneyRows?:readonly PartialDocumentMoneySourceRow[]|null;
 partialDocumentMoneyOverflow?:boolean;
  invoiceFinancialSource?:InvoiceFinancialSource|null;
};
const divRound=(cost:bigint,quantity:bigint,sold:bigint)=>
 (2n*cost*quantity+sold)/(2n*sold);
// Stable PostgreSQL UTC to_char with microseconds, independent of session timezone.
const utcTime=/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\.[0-9]{6}Z$/;
const validTime=(s:unknown):s is string=>
 typeof s==='string'&&utcTime.test(s)&&
 !Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,19)===s.slice(0,19);
export type ReturnCostAllocation={
 returnMovementId:string;originalSaleMovementId:string;
 invoiceLineId:string;documentKind:string;
 returnedPieces:string;costMinor:string;
 cumulativeReturnedPieces:string;cumulativeRestoredCostMinor:string;
 remainingPieces:string;remainingUnrestoredCostMinor:string;
};
export function assessReturnCogsSource(source:ReturnSource){
 const blockers=new Set<string>();
 const journalReadbackStatus=classifyReturnJournalReadback(
  source.invoiceId,source.journalEvidence,source.original);
 if(journalReadbackStatus==='SOURCE_CONFLICT')blockers.add('JOURNAL_REVERSAL_READBACK_SOURCE_CONFLICT');
 if(!uuid.test(source.invoiceId)||!source.invoiceFound)blockers.add('INVOICE_NOT_FOUND');
 const documents=parse(source.documentCount);
 if(documents===null||documents>500n)blockers.add('RETURN_DOCUMENT_COVERAGE_UNVERIFIED');
 const coverage=source.coverage;
 const classes=coverage?([
  coverage.fullDocuments,coverage.partialDocuments,coverage.refundRecords,
  coverage.nonRestockReceivedLines,coverage.undeliveredPartialLines,
  coverage.fullWithoutRestockLines,coverage.legacyPhysicalRefundDocuments
 ].map(x=>parse(x))):[];
 if(classes.length!==7||classes.some(n=>n===null||n>500n)||
    (documents!==null&&classes.length===7&&
     classes.slice(0,3).reduce<bigint>((sum,n)=>sum+(n??0n),0n)!==documents)||
    (classes.length===7&&classes[6]!==null&&classes[2]!==null&&
      (classes[6]!>classes[2]!||(classes[0]!>0n&&classes[6]!>0n))))
  blockers.add('RETURN_DOCUMENT_CLASSIFICATION_UNVERIFIED');
 else{
  // Full tracked custody has not been matched to immutable original SALE
  // and location/serial evidence; do not promote cost to an accounting write.
  if(classes[0]!>0n)blockers.add('FULL_TRACKED_RETURN_COST_CUSTODY_UNVERIFIED');
  if(classes[3]!>0n)blockers.add('NONRESTOCKABLE_RETURN_COST_NOT_REVERSIBLE');
  if(classes[4]!>0n)blockers.add('UNDELIVERED_CANCELLATION_NOT_SALE_COGS');
  if(classes[5]!>0n)blockers.add('FULL_RETURN_WITHOUT_PHYSICAL_RESTOCK');
 }
 // GL05AB: every restocked line of each partial Return document must match
 // exactly one immutable physical movement and a unique original SALE.
 // One matched line never certifies other missing/unhanded/cancelled lines.
 const physical=source.partialPhysicalCoverage;
 const physicalValues=physical?([
  physical.lineCount,physical.physicalLineCount,
  physical.verifiedPhysicalLineCount,physical.missingOrMismatchedLines,
  physical.expectedRestockPieces,physical.observedRestockPieces,
  physical.orphanReturnMovements,physical.documentsWithoutPhysicalRestock,
  physical.ambiguousOriginalSaleLines
 ].map(v=>parse(v))):[];
 const partialDocs=classes.length===7?classes[1]:null;
 const partialVerified=physicalValues.length===9&&physicalValues.every(v=>v!==null)&&
  physicalValues[0]!<=500n&&physicalValues[1]!<=physicalValues[0]!&&
  physicalValues[1]===physicalValues[2]&&physicalValues[3]===0n&&
  physicalValues[4]===physicalValues[5]&&physicalValues[6]===0n&&
  physicalValues[7]===0n&&physicalValues[8]===0n&&
  (partialDocs===0n?physicalValues.every(v=>v===0n):
   partialDocs!==null&&partialDocs>0n&&physicalValues[1]!>0n);
 if(!partialVerified)blockers.add('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH');
 const m=source.recordedRefundSource;
 const values=m?([
  m.originalPaidMinor,m.originalInvoiceTotalMinor,m.originalCollectedMinor,
  m.recordedRefundMinor,m.documentRefundMinor,m.documentCreditMinor,
  m.standaloneLegacyRefundMinor,m.partialRefundMismatchDocuments,
  m.fullRefundMismatchDocuments,m.recordedRefundCount
 ].map(x=>parse(x))):[];
 const recordedRefundSourceMatched=values.length===10&&values.every(v=>v!==null)&&
  values[0]!<=values[1]!&&values[2]===values[0]&&
  values[3]!<=values[2]!&&values[5]!<=values[1]!&&
  values[3]===values[4]!+values[6]!&&
  values[7]===0n&&values[8]===0n&&values[9]!<=500n;
 if(!recordedRefundSourceMatched)blockers.add('RECORDED_REFUND_DOCUMENT_SOURCE_MISMATCH');
 const channel=source.recordedRefundChannels;
 const channels=channel?([
  channel.cashCount,channel.cashMinor,channel.manualBankCount,channel.manualBankMinor,
  channel.manualMobileCount,channel.manualMobileMinor,
  channel.exchangeCreditCount,channel.exchangeCreditMinor
 ].map(x=>parse(x))):[];
 const recordedRefundChannelsMatched=channels.length===8&&channels.every(n=>n!==null)&&
  channels[0]!+channels[2]!+channels[4]!+channels[6]===values[9]&&
  channels[1]!+channels[3]!+channels[5]!+channels[7]===values[3]&&
  channels[0]===parse(source.cashPayoutSource?.cashRefundRecords)&&
  channels[1]===parse(source.cashPayoutSource?.cashRefundRecordedMinor)&&
  channels[0]!<=500n&&channels[2]!<=500n&&channels[4]!<=500n&&channels[6]!<=500n;
 if(!recordedRefundChannelsMatched)
  blockers.add('RECORDED_REFUND_CHANNEL_SOURCE_CONFLICT');
 const externalSettlementStatus=!recordedRefundChannelsMatched?'SOURCE_CONFLICT' as const:
  values[9]===0n?'NO_REFUNDS' as const:
  (channels[3]!>0n||channels[5]!>0n)&&channels[7]===0n?'MANUAL_NONCASH_UNVERIFIED' as const:
  channels[7]!>0n&&channels[1]===0n&&channels[3]===0n&&channels[5]===0n?
   'EXCHANGE_CREDIT_NOT_CASH' as const:
  channels[3]===0n&&channels[5]===0n&&channels[7]===0n?'INTERNAL_CASH_NOT_INDEPENDENT' as const:
  'MIXED_CHANNELS_UNVERIFIED' as const;
 if(classes.length===7&&classes[1]!>0n&&classes[6]!>0n)
  blockers.add('MIXED_PARTIAL_AND_LEGACY_REFUND_SOURCE_UNVERIFIED');
 const cash=source.cashPayoutSource;
 const cashValues=cash?([
  cash.cashRefundRecords,cash.cashRefundRecordedMinor,
  cash.internalPayoutRecords,cash.internalPayoutMinor,
  cash.cashRecordedOnlyRecords,cash.invalidInternalPayoutRecords
 ].map(x=>parse(x))):[];
 const cashPayoutSourceMatched=cashValues.length===6&&
  cashValues.every(v=>v!==null)&&cashValues[0]!<=500n&&
  cashValues[2]!<=cashValues[0]!&&cashValues[4]===cashValues[0]!-cashValues[2]!&&
  cashValues[1]!<=(values[3]??-1n)&&cashValues[3]!<=cashValues[1]!&&
  cashValues[5]===0n;
 if(!cashPayoutSourceMatched)
  blockers.add('INTERNAL_CASH_PAYOUT_SOURCE_CONFLICT');
 // No payout is not proof of settlement, but also never an assumed payout
 // and never independently blocks a physically verified original COGS source.
 const cashPayoutStatus=!cashPayoutSourceMatched?'SOURCE_CONFLICT' as const:
  cashValues[0]===0n?'NO_CASH_REFUNDS' as const:
  cashValues[4]!>0n?'RECORDED_CASH_NOT_FULLY_DISBURSED' as const:
  cashValues[1]===cashValues[3]?'INTERNAL_DRAWER_PAYOUT_MATCHED' as const:
   'SOURCE_CONFLICT' as const;
 if(cashPayoutStatus==='SOURCE_CONFLICT')
  blockers.add('INTERNAL_CASH_PAYOUT_SOURCE_CONFLICT');
 const shiftClose=source.cashShiftCloseSource;
 const shiftCounts=shiftClose?([
  shiftClose.payoutShiftCount,shiftClose.closedMatchedShiftCount,
  shiftClose.openShiftCount,shiftClose.invalidShiftCount
 ].map(x=>parse(x))):[];
 const cashShiftCloseSourceMatched=shiftCounts.length===4&&
  shiftCounts.every(v=>v!==null)&&shiftCounts[0]!<=500n&&
  shiftCounts[0]!<= (cashValues[2]??-1n)&&
  shiftCounts[0]===shiftCounts[1]!+shiftCounts[2]!+shiftCounts[3]!&&
  shiftCounts[3]===0n;
 if(!cashShiftCloseSourceMatched)
  blockers.add('CASH_SHIFT_CLOSE_SOURCE_CONFLICT');
 // An OPEN shift has no immutable close snapshot. Do not claim closure, but
 // leave physically proven COGS review independent from settlement.
 const cashShiftCloseStatus=!cashShiftCloseSourceMatched?'SOURCE_CONFLICT' as const:
  shiftCounts[0]===0n?'NO_INTERNAL_PAYOUTS' as const:
  shiftCounts[2]!>0n?'OPEN_SHIFTS_PENDING' as const:
  'CLOSED_SHIFTS_MATCHED' as const;
 if(source.salesOverflow||source.returnsOverflow||
   source.saleEvents.length>500||source.returns.length>500)
  blockers.add('RETURN_SOURCE_SCAN_BOUNDED');
 if(source.returns.length===0)blockers.add('NO_PHYSICAL_RETURN_SOURCE');
 // Tracked ORIGINAL preflight is evaluated BEFORE a Return is recorded.
 // Do not retroactively block a historical Return source solely because the
 // original order now has a Return; finance writers remain disabled.

 if(source.saleEvents.length===0)blockers.add('ORIGINAL_SALE_SOURCE_MISSING');
 if(documents===0n&&source.returns.length)blockers.add('RETURN_DOCUMENT_COVERAGE_UNVERIFIED');
 const sales=new Map<string,{qty:bigint;cost:bigint;lineId:string;productId:string;saleAt:string}>();
 let originalTotal=0n;
 for(const s of source.saleEvents){
  const delta=parse(s.deltaPieces,true),before=parse(s.beforePieces),
   after=parse(s.afterPieces),cost=parse(s.costMinor),assetBefore=parse(s.assetBefore),
   assetAfter=parse(s.assetAfter),unknownBefore=parse(s.unknownBefore),
   unknownAfter=parse(s.unknownAfter);
  if(!uuid.test(s.id)||!uuid.test(s.invoiceLineId)||!uuid.test(s.productId)||
   sales.has(s.id)||!s.evidenceId||!s.sourceProven||
   delta===null||delta>=0n||before===null||after===null||
   before+delta!==after||cost===null||cost===0n||
   assetBefore===null||assetAfter===null||assetBefore-assetAfter!==cost||
   unknownBefore!==0n||unknownAfter!==0n||
   !Array.isArray(s.sourceEvidence)||s.sourceEvidence.length<1||!validTime(s.saleAt))
   {blockers.add('ORIGINAL_SALE_COST_UNVERIFIED');continue;}
  sales.set(s.id,{qty:-delta,cost,lineId:s.invoiceLineId,productId:s.productId,saleAt:s.saleAt});
  originalTotal+=cost;
  if(originalTotal>MAX)blockers.add('ORIGINAL_COST_OVERFLOW');
 }
 // GL05AJ: a tracked order's booked cost belongs to its own signed paired
 // Invoice+COGS journals (SQL340), never the legacy immediate COGS reader.
 // This is a read-only cost-source candidate, NOT journal posting admission.
 const booked=source.original,tracked=source.invoiceTrackedOrder===true;
 const trackedPair=source.trackedJournal;
 const bookedCost=tracked?parse(trackedPair?.postedOriginalCogsMinor):
  parse(booked?.cogsDebitMinor);
 const bookedVerified=tracked?(
   !booked?.cogsJournalId&&
   trackedPair?.status==='PAIRED_POSTED_RECEIPTS_MATCHED'&&
   trackedPair.blockers.length===0&&
   /^[0-9a-f]{64}$/.test(trackedPair.invoiceReceiptDigest??'')&&
   /^[0-9a-f]{64}$/.test(trackedPair.cogsReceiptDigest??'')&&
   trackedPair.invoiceId===source.invoiceId&&
   trackedPair.canPostJournal===false&&
   trackedPair.refundOrReturnReconciled===false&&
   trackedPair.inventoryAssetBalanceReconciled===false
  ):(
   !!booked?.cogsJournalId&&booked.cogsSourceKind==='SALE_COGS_VERIFIED'&&
   booked.cogsSourceId===source.invoiceId&&booked.cogsAuditCount==='1'&&
   booked.cogsCreditMinor===booked.cogsDebitMinor
  );
 if(!bookedVerified||bookedCost===null||bookedCost===0n||
  bookedCost!==originalTotal||sales.size!==source.saleEvents.length)
  blockers.add('ORIGINAL_BOOKED_COGS_AND_AUDIT_UNVERIFIED');
 const aggregate=new Map<string,{returned:bigint;cost:bigint;original:bigint;sold:bigint}>();
 const costAllocations:ReturnCostAllocation[]=[];
 const documentIds=new Set<string>();let proposed=0n;
 const returnMovementIds=new Set<string>(),returnEvidenceIds=new Set<string>();
 const custodyTotals={
  locationRequired:0,locationProven:0,
  batchRequired:0,batchProven:0,
  serialRequired:0,serialProven:0
 };
 // Chronological cumulative rounding reserves the last residual penny for
 // the last physical unit, regardless of request or UUID ordering.
 const chronological=[...source.returns].sort((a,b)=>
  String(a.returnAt??'').localeCompare(String(b.returnAt??''))||
  String(a.id??'').localeCompare(String(b.id??'')));
 for(const r of chronological){
  // A duplicated JOIN/source row is not a second physical restock. Fail closed
  // even when it is associated with a distinct document identifier.
  if(returnMovementIds.has(r.id)||(r.evidenceId!==null&&returnEvidenceIds.has(r.evidenceId))){
   blockers.add('RETURN_SOURCE_EVIDENCE_DUPLICATED');continue;
  }
  returnMovementIds.add(r.id);
  if(r.evidenceId)returnEvidenceIds.add(r.evidenceId);
  const witness=r.custodyEvidence;
  if(!witness||Object.values(witness).length!==6||
     Object.values(witness).some(v=>typeof v!=='boolean'))
   blockers.add('RETURN_CUSTODY_EVIDENCE_UNAVAILABLE');
  else{
   for(const key of ['location','batch','serial'] as const){
    const neededKey=`${key}Required` as const;
    const provenKey=`${key}Proven` as const;
    if(witness[neededKey]){
     custodyTotals[neededKey]++;
     if(witness[provenKey])custodyTotals[provenKey]++;
     else blockers.add(`RETURN_${key.toUpperCase()}_CUSTODY_UNVERIFIED`);
    }
   }
  }
  const origin=r.originSaleId?sales.get(r.originSaleId):null;
  const qty=parse(r.deltaPieces,true),before=parse(r.beforePieces),
   after=parse(r.afterPieces),cost=parse(r.costMinor),ab=parse(r.assetBefore),
   aa=parse(r.assetAfter),ub=parse(r.unknownBefore),ua=parse(r.unknownAfter);
  if(!uuid.test(r.id)||!uuid.test(r.invoiceLineId)||!uuid.test(r.productId)||
   !['REFUND','RETURN'].includes(r.kind)||!origin||
   origin.lineId!==r.invoiceLineId||origin.productId!==r.productId)
   {blockers.add('ORIGINAL_SALE_RETURN_LINK_MISSING');continue;}
  if((r.kind==='REFUND'&&r.documentKind!=='LEGACY_REFUND')||
     (r.kind==='RETURN'&&!['FULL','PARTIAL'].includes(r.documentKind??'')))
   blockers.add('RETURN_DOCUMENT_KIND_UNVERIFIED');
  if(!r.documentProven||!r.documentId||!uuid.test(r.documentId))
   blockers.add('RETURN_DOCUMENT_NOT_PROVEN');
  else if(r.documentKind)
   documentIds.add(r.documentKind+':'+r.documentId);
  if(!r.evidenceId||!r.sourceProven||qty===null||qty<=0n||
    before===null||after===null||before+qty!==after||
    !validTime(r.returnAt)||r.returnAt<origin.saleAt||
    cost===null||ab===null||aa===null||aa-ab!==cost||
    ub!==0n||ua!==0n||!Array.isArray(r.sourceEvidence)||
    r.sourceEvidence.length<1)
   {blockers.add('RETURN_PHYSICAL_RESTOCK_COST_UNVERIFIED');continue;}
  const previous=aggregate.get(r.originSaleId!)??{
   returned:0n,cost:0n,original:origin.cost,sold:origin.qty};
  const nextQty=previous.returned+qty;
  if(nextQty>origin.qty){
   blockers.add('RETURN_CUMULATIVE_COST_OVER_CEILING');continue;
  }
  const expectedCumulative=divRound(origin.cost,nextQty,origin.qty);
  const expectedIncrement=expectedCumulative-previous.cost;
  if(cost!==expectedIncrement){
   blockers.add('RETURN_COST_ALLOCATION_MISMATCH');continue;
  }
  previous.returned=nextQty;previous.cost+=cost;
  aggregate.set(r.originSaleId!,previous);proposed+=cost;
  if(proposed>MAX)blockers.add('RETURN_COST_OVERFLOW');
  costAllocations.push({
   returnMovementId:r.id,originalSaleMovementId:r.originSaleId!,
   invoiceLineId:r.invoiceLineId,documentKind:r.documentKind??'UNKNOWN',
   returnedPieces:qty.toString(),costMinor:cost.toString(),
   cumulativeReturnedPieces:previous.returned.toString(),
   cumulativeRestoredCostMinor:previous.cost.toString(),
   remainingPieces:(origin.qty-previous.returned).toString(),
   remainingUnrestoredCostMinor:(origin.cost-previous.cost).toString()
  });
 }
 for(const a of aggregate.values())if(a.returned>a.sold||
   a.cost!==divRound(a.original,a.returned,a.sold)||
   a.cost>a.original)blockers.add('RETURN_CUMULATIVE_COST_OVER_CEILING');
 // Refund money records for a partial/full Return are not extra physical
 // Return documents. Compare to full + partial + standalone legacy refund.
 const physicalDocs=classes.length===7&&classes.every(n=>n!==null)
  ?classes[0]!+classes[1]!+classes[6]!:null;
 if(physicalDocs===null||BigInt(documentIds.size)!==physicalDocs ||
  (physicalValues.length===9&&physicalValues.every(v=>v!==null)&&
   BigInt(source.returns.filter(r=>r.documentKind==='PARTIAL').length)!==physicalValues[1]!))
  blockers.add('RETURN_PHYSICAL_DOCUMENT_COVERAGE_UNVERIFIED');
 const legacyFullSingle=classes.length===7&&classes[6]===1n&&
  source.returns.length===source.saleEvents.length&&
  source.returns.length>0&&source.returns.every(r=>r.kind==='REFUND')&&
  aggregate.size===sales.size&&aggregate.size>0&&
  [...aggregate.values()].every(a=>a.returned===a.sold)&&
  bookedCost!==null&&proposed===bookedCost;
 const adjustmentScope=(!source.invoiceFound||source.invoiceTrackedOrder===null)?'INVOICE_UNVERIFIED' as const:
  classes.length!==7||classes.some(v=>v===null)?'DOCUMENT_SCOPE_UNVERIFIED' as const:
  classes[1]!>0n?'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE' as const:
  classes[0]!>0n?'TRACKED_FULL_WRITER_NOT_AVAILABLE' as const:
  source.invoiceTrackedOrder?'TRACKED_ORIGINAL_COGS_WRITER_NOT_AVAILABLE' as const:
  classes[6]!>0n?(legacyFullSingle?'LEGACY_FULL_SOURCE_PROOF_REQUIRED' as const:
   'LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE' as const):
  'NO_LEGACY_PHYSICAL_RETURN' as const;
 const ready=blockers.size===0;
 const partialCostReview=assessPartialDocumentCostReview(source,costAllocations,partialVerified);
 const partialMoneyReview=assessPartialDocumentMoneyReview(
  source,partialCostReview,source.partialDocumentMoneyRows??null,
  source.partialDocumentMoneyOverflow===true);
 const partialAdjustmentReview=assessPartialAdjustmentReview(
  source,partialCostReview,partialMoneyReview);
 const partialTaxReceivableReview=assessPartialTaxReceivableReview(source,partialMoneyReview,partialAdjustmentReview);
 const partialRefundSettlementReview=assessPartialRefundSettlementTriage(source,partialMoneyReview);
 return {mode:'RETURN_COGS_SOURCE_REVIEW_ONLY' as const,
  status:ready?'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED' as const:'BLOCKED' as const,
  adjustmentScope,journalReadbackStatus,
  postedReversalJournal:journalReadbackStatus==='POSTED_JOURNAL_RECEIPT_MATCHED',
  journalReceiptDigestReplayed:journalReadbackStatus==='POSTED_JOURNAL_RECEIPT_MATCHED',
  invoiceId:source.invoiceId,originalSaleEvents:source.saleEvents.length,
  returnEvents:source.returns.length,returnDocuments:source.documentCount,
  physicalReturnDocuments:physicalDocs?.toString()??null,
  trackedOriginal:source.trackedOriginal??null,
  trackedJournal:source.trackedJournal??null,
  documentCoverage:source.coverage,
  partialPhysicalCoverage:source.partialPhysicalCoverage,
  partialPhysicalCoverageMatched:partialVerified,custodyEvidence:custodyTotals,
  recordedRefundSource:source.recordedRefundSource,
  recordedRefundSourceMatched,
  recordedRefundChannels:source.recordedRefundChannels,recordedRefundChannelsMatched,
  externalSettlementStatus,externalSettlementVerified:false as const,
  cashPayoutSource:source.cashPayoutSource,cashPayoutSourceMatched,cashPayoutStatus,
  cashShiftCloseSource:source.cashShiftCloseSource,
  cashShiftCloseSourceMatched,cashShiftCloseStatus,
  costAllocationMode:'CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY' as const,
  costAllocations:ready?costAllocations:[],
  partialDocumentCostReview:partialCostReview,
  partialDocumentMoneyReview:partialMoneyReview,
  partialAdjustmentReview,
  partialTaxReceivableReview,
  partialRefundSettlementReview,
  sourceCostMinor:ready?proposed.toString():null,
  originalBookedCogsMinor:ready?bookedCost!.toString():null,
  blockers:[...blockers],originalSaleCostProven:ready,
  refundMoneyReconciled:false as const,allReturnsCovered:ready,
  inventoryAssetBalanceReconciled:false as const,canPostJournal:false as const
 };
}
type Header={id:string;invoiceTrackedOrder:boolean|null;documentCount:string;
 invoiceFinancialSource:InvoiceFinancialSource|null;
 partialPhysicalCoverage:PartialPhysicalCoverage|null;cashShiftCloseSource:CashShiftCloseSource|null;recordedRefundChannels:RecordedRefundChannels|null}&ReturnCoverage&RecordedRefundSource&CashPayoutSource;
export async function loadReturnCogsSourceTx(tx:PoolClient,shopId:string,invoiceId:string){
 if(!uuid.test(shopId)||!uuid.test(invoiceId))throw Error('GL05Q_INVALID_ID');
 const head=await tx.query<Header>(`SELECT i.id,i.tracked_order AS "invoiceTrackedOrder",
 ${partialTaxReceivableSourceSql},
  ${returnRecordedRefundSourceSql},
 ${returnCashPayoutEvidenceSql},
 ${returnCashShiftCloseSourceSql},
 ${returnRecordedRefundChannelsSql},
 ${returnPartialPhysicalCoverageSql},
 (SELECT count(*) FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)::text AS "refundRecords",
 (SELECT count(*) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)::text AS "fullDocuments",
 (SELECT count(*) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)::text AS "partialDocuments",
 (SELECT count(*) FROM invoice_order_partial_return_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id
   AND l.received_quantity>0 AND (NOT l.restockable OR l.restocked_pieces=0))::text AS "nonRestockReceivedLines",
 (SELECT count(*) FROM invoice_order_partial_return_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id
   AND l.unhanded_quantity>0)::text AS "undeliveredPartialLines",
 (SELECT count(*) FROM invoice_order_return_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id
   AND l.physical_restocked_pieces=0)::text AS "fullWithoutRestockLines",
 (SELECT count(*) FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id
    AND f.partial_return_id IS NULL AND NOT EXISTS(
      SELECT 1 FROM invoice_order_returns d WHERE d.shop_id=f.shop_id
       AND d.invoice_id=f.invoice_id))::text AS "legacyPhysicalRefundDocuments",
 ( (SELECT count(*) FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
  +(SELECT count(*) FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
  +(SELECT count(*) FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
 )::text AS "documentCount"
 FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shopId,invoiceId]);
 if(!head.rows[0])return assessReturnCogsSource({
  invoiceId,invoiceFound:false,invoiceTrackedOrder:null,journalEvidence:null,
  documentCount:'0',saleEvents:[],returns:[],
  original:null,coverage:null,partialPhysicalCoverage:null,invoiceFinancialSource:null,
  recordedRefundSource:null,cashPayoutSource:null,
  cashShiftCloseSource:null,recordedRefundChannels:null,
  salesOverflow:false,returnsOverflow:false});
 const journal=await tx.query<ReturnJournalReadback>(`SELECT
  original_id AS "originalId",original_receipt_digest AS "originalReceiptDigest",
  original_cost_minor AS "originalCostMinor",original_audit_count::text AS "originalAuditCount",
  original_receipt_replayed AS "originalReceiptReplayed",
  reversal_id AS "reversalId",reversal_source_id AS "reversalSourceId",
  reversal_reverses_id AS "reversalReversesId",
  reversal_source_digest AS "reversalSourceDigest",
  reversal_receipt_digest AS "reversalReceiptDigest",
  reversal_debit_minor AS "reversalDebitMinor",
  reversal_credit_minor AS "reversalCreditMinor",
  to_char(reversal_effective_day,'YYYY-MM-DD') AS "reversalEffectiveDay",
  reversal_audit_count::text AS "reversalAuditCount",
  reversal_line_replayed AS "reversalLineReplayed",
  reversal_receipt_replayed AS "reversalReceiptReplayed",
  refund_money_journal_count::text AS "refundMoneyJournalCount"
  FROM public.g17_cogs_reversal_journal_readback($1::uuid,$2::uuid)`,[shopId,invoiceId]);
 if(journal.rowCount!==1)throw Error('GL05Z_JOURNAL_READBACK_INCOMPLETE');
 const booked=await tx.query<BookedOriginal>(`SELECT
  cogs_journal_id AS "cogsJournalId",
  cogs_debit_minor AS "cogsDebitMinor",
  cogs_credit_minor AS "cogsCreditMinor",
  cogs_audit_count AS "cogsAuditCount",
  cogs_source_kind AS "cogsSourceKind",cogs_source_id AS "cogsSourceId"
  FROM public.g17_cogs_journal_reconciliation($1::uuid,$2::uuid)`,[shopId,invoiceId]);
 const sales=await tx.query<SaleProof>(`SELECT
  s.id,s.invoice_line_id AS "invoiceLineId",s.product_id AS "productId",
  to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "saleAt",
  s.delta_pieces::text AS "deltaPieces",s.before_pieces::text AS "beforePieces",
  s.after_pieces::text AS "afterPieces",se.cost_minor::text AS "costMinor",
  se.asset_before::text AS "assetBefore",se.asset_after::text AS "assetAfter",
  se.unknown_before::text AS "unknownBefore",se.unknown_after::text AS "unknownAfter",
  se.id AS "evidenceId",se.source_evidence AS "sourceEvidence",
  COALESCE(se.kind='SALE' AND se.product_id=s.product_id AND
   se.invoice_line_id=s.invoice_line_id AND
   se.physical_base=s.delta_pieces AND
   se.on_hand_before=s.before_pieces AND se.on_hand_after=s.after_pieces AND
   se.unknown_reason IS NULL AND
   ${originalCogsSourceProofSql('s','se')},false) AS "sourceProven"
  FROM stock_movements s
  JOIN invoice_lines l ON l.shop_id=s.shop_id AND l.id=s.invoice_line_id
  LEFT JOIN cogs_stock_events se ON se.shop_id=s.shop_id AND se.stock_movement_id=s.id
  WHERE s.shop_id=$1 AND l.invoice_id=$2 AND s.kind='SALE'
  ORDER BY s.id LIMIT 501`,[shopId,invoiceId]);
 const trackedOriginal=head.rows[0].invoiceTrackedOrder===true?
   await loadTrackedOriginalSourceTx(tx,shopId,invoiceId,sales.rows):null;
 // GL05AE side-by-side readback; its candidate SQL is NOT Production admitted.
 // Never reinterpret GL270/276 legacy rows or promote Return journal writer.
 let trackedJournal:TrackedJournalAssessment|null=null;
 if(head.rows[0].invoiceTrackedOrder===true){
  const capability=await tx.query<{available:boolean}>(
   "SELECT to_regprocedure('public.g17_tracked_original_journal_readback(uuid,uuid)') IS NOT NULL AS available");
  if(capability.rows[0]?.available===true)
   trackedJournal=await loadTrackedJournalReadbackTx(tx,shopId,invoiceId);
 }
 const partialMoney=await tx.query<PartialDocumentMoneySourceRow>(partialDocumentMoneyReadbackSql,[shopId,invoiceId]);
 const refunds=await tx.query<ReturnProof>(`SELECT
  r.id,r.invoice_line_id AS "invoiceLineId",r.product_id AS "productId",
  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "returnAt",
  r.kind,r.delta_pieces::text AS "deltaPieces",
  r.before_pieces::text AS "beforePieces",r.after_pieces::text AS "afterPieces",
  original.id AS "originSaleId",re.id AS "evidenceId",
  ${returnDocumentIdentitySql},
  ${returnCustodyWitnessSql},
  re.cost_minor::text AS "costMinor",
  re.asset_before::text AS "assetBefore",re.asset_after::text AS "assetAfter",
  re.unknown_before::text AS "unknownBefore",re.unknown_after::text AS "unknownAfter",
  re.source_evidence AS "sourceEvidence",
  COALESCE(re.kind=r.kind AND re.product_id=r.product_id AND
    re.invoice_line_id=r.invoice_line_id AND
    re.physical_base=r.delta_pieces AND
    re.on_hand_before=r.before_pieces AND re.on_hand_after=r.after_pieces AND
    re.source_evidence=se.source_evidence AND
    re.unknown_reason IS NULL AND
    ${originalCogsSourceProofSql('r','re')},false) AS "sourceProven"
 FROM stock_movements r
 JOIN invoice_lines l ON l.shop_id=r.shop_id AND l.id=r.invoice_line_id
 ${fullReturnOriginalSaleJoinSql}
 ${partialReturnOriginalSaleJoinSql}
 LEFT JOIN stock_movements original ON original.shop_id=r.shop_id
   AND original.id=COALESCE(r.reverses_id,full_original.id,partial_original.id,
    CASE WHEN (to_jsonb(r)->>'pharmacy_original_sale_movement_id')~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN (to_jsonb(r)->>'pharmacy_original_sale_movement_id')::uuid END)
   AND original.invoice_line_id=r.invoice_line_id
   AND original.product_id=r.product_id AND original.kind='SALE'
 LEFT JOIN cogs_stock_events se ON se.shop_id=original.shop_id
  AND se.stock_movement_id=original.id AND se.kind='SALE'
 LEFT JOIN cogs_stock_events re ON re.shop_id=r.shop_id
  AND re.stock_movement_id=r.id AND re.kind=r.kind
 WHERE r.shop_id=$1 AND l.invoice_id=$2 AND r.kind IN('REFUND','RETURN')
 ORDER BY r.created_at,r.id LIMIT 501`,[shopId,invoiceId]);
 return assessReturnCogsSource({invoiceId,invoiceFound:true,
  invoiceTrackedOrder:head.rows[0].invoiceTrackedOrder,
  journalEvidence:journal.rows[0],documentCount:head.rows[0].documentCount,
  trackedOriginal,trackedJournal,
  partialPhysicalCoverage:head.rows[0].partialPhysicalCoverage,
  coverage:{
   fullDocuments:head.rows[0].fullDocuments,
   partialDocuments:head.rows[0].partialDocuments,
   refundRecords:head.rows[0].refundRecords,
   nonRestockReceivedLines:head.rows[0].nonRestockReceivedLines,
   undeliveredPartialLines:head.rows[0].undeliveredPartialLines,
   fullWithoutRestockLines:head.rows[0].fullWithoutRestockLines,
   legacyPhysicalRefundDocuments:head.rows[0].legacyPhysicalRefundDocuments
  },
  cashShiftCloseSource:head.rows[0].cashShiftCloseSource,
  recordedRefundChannels:head.rows[0].recordedRefundChannels,
  cashPayoutSource:{
   cashRefundRecords:head.rows[0].cashRefundRecords,
   cashRefundRecordedMinor:head.rows[0].cashRefundRecordedMinor,
   internalPayoutRecords:head.rows[0].internalPayoutRecords,
   internalPayoutMinor:head.rows[0].internalPayoutMinor,
   cashRecordedOnlyRecords:head.rows[0].cashRecordedOnlyRecords,
   invalidInternalPayoutRecords:head.rows[0].invalidInternalPayoutRecords
  },
  recordedRefundSource:{
   originalPaidMinor:head.rows[0].originalPaidMinor,
   originalInvoiceTotalMinor:head.rows[0].originalInvoiceTotalMinor,
   originalCollectedMinor:head.rows[0].originalCollectedMinor,
   recordedRefundMinor:head.rows[0].recordedRefundMinor,
   documentRefundMinor:head.rows[0].documentRefundMinor,
   documentCreditMinor:head.rows[0].documentCreditMinor,
   standaloneLegacyRefundMinor:head.rows[0].standaloneLegacyRefundMinor,
   partialRefundMismatchDocuments:head.rows[0].partialRefundMismatchDocuments,
   fullRefundMismatchDocuments:head.rows[0].fullRefundMismatchDocuments,
   recordedRefundCount:head.rows[0].recordedRefundCount
  },
  original:booked.rows[0]??null,saleEvents:sales.rows.slice(0,500),
  returns:refunds.rows.slice(0,500),salesOverflow:sales.rows.length>500,
  returnsOverflow:refunds.rows.length>500,
  partialDocumentMoneyRows:partialMoney.rows.slice(0,500),
  partialDocumentMoneyOverflow:partialMoney.rows.length>500,
  invoiceFinancialSource:head.rows[0].invoiceFinancialSource});
}
