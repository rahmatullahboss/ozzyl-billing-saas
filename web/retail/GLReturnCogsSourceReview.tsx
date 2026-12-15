import React,{useState} from 'react';
import './gl-fiscal-calendar.css';
type TrackedOriginal={
 mode:'TRACKED_ORIGINAL_COGS_PREFLIGHT_READ_ONLY';
 status:'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED'|'BLOCKED'|'NOT_TRACKED';
 invoiceId:string;lineCount:string;handoverCount:string;
 handoverPieces:string;physicalSaleEvents:number;
 historicalCostMinor:string|null;blockers:string[];
 originalInvoiceJournalAvailable:false;
 trackedOriginalCogsWriterAvailable:false;canPostJournal:false;
};
type TrackedJournal={
 mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY';
 status:'PAIRED_POSTED_RECEIPTS_MATCHED'|'NO_TRACKED_JOURNALS'|
  'LEGACY_ONLY_NO_TRACKED_JOURNALS'|'INCOMPLETE_OR_SOURCE_CONFLICT';
 invoiceId:string;postedOriginalCogsMinor:string|null;
 invoiceReceiptDigest:string|null;cogsReceiptDigest:string|null;
 blockers:string[];
 historicalPhysicalSourceRecomputed:false;refundOrReturnReconciled:false;
 inventoryAssetBalanceReconciled:false;canPostJournal:false;
};
type PartialDocumentCostReview={
 mode:'GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY';
 status:'NOT_APPLICABLE'|'BLOCKED'|'PHYSICAL_COST_CANDIDATE_UNCERTIFIED';
 originalBookedCogsMinor:string|null;provisionalRestoredCostMinor:string|null;
 remainingOriginalCogsMinor:string|null;
 documents:readonly {documentId:string;restockedPieces:string;allocatedCostMinor:string;
  physicalMovementCount:string;firstRestockedAt:string}[];
 blockers:readonly string[];requiresNewLockedPostingEvidence:true;
 independentSettlementVerified:false;inventoryAssetBalanceReconciled:false;canPostJournal:false;
};
type PartialAdjustment={
 mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED';
 status:'NOT_APPLICABLE'|'BLOCKED'|'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED';
 invoiceId:string;originalBookedCogsMinor:string|null;
 physicalAssetDebitMinor:string|null;cogsExpenseCreditMinor:string|null;
 documentedCreditMinor:string|null;recordedRefundMinor:string|null;
 unprovenCreditRemainderMinor:string|null;
 lines:readonly {documentId:string;restockedPieces:string;
  inventoryAssetDebitMinor:string;cogsExpenseCreditMinor:string;
  documentedCreditMinor:string;recordedRefundMinor:string;
  creditLessRecordedRefundMinor:string}[];
 blockers:readonly string[];
 independentSettlementVerified:false;receivableAndTaxSplitVerified:false;
 chartAccountMappingVerified:false;accountingPeriodOpenVerified:false;
 inventoryAssetReconciled:false;originalAndReturnSourceLocked:false;
 canPostJournal:false;
};
type PartialTaxReceivableReview={
 mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED';
 status:'NOT_APPLICABLE'|'BLOCKED'|'RECORDED_DUE_CANDIDATE_UNPOSTED';
 taxStatus:'UNVERIFIED'|'SOURCE_REQUIRES_PRIVILEGED_READBACK'|'SNAPSHOT_ABSENT'|'ZERO_TAX_ORIGINAL_MATCHED'|'ORIGINAL_TAX_MATCHED_SPLIT_UNALLOCATED';
 invoiceTotalMinor:string|null;invoicePaidMinor:string|null;
 documentCreditMinor:string|null;recordedRefundMinor:string|null;
 remainingRecordedInvoiceMinor:string|null;remainingRecordedPaymentMinor:string|null;
 remainingRecordedDueMinor:string|null;originalTaxMinor:string|null;
 taxAllocationMinor:null;receivableJournalVerified:false;
 independentRefundSettlementVerified:false;taxAdjustmentPosted:false;
 canPostJournal:false;blockers:readonly string[];
};
type PartialRefundSettlementReview={
 mode:'GL05AT_RS_PARTIAL_REFUND_EVIDENCE_ONLY';
 invoiceId:string;
 status:'NOT_APPLICABLE'|'BLOCKED'|'NO_RECORDED_REFUND'|
 'CASH_PAYOUT_RECORD_MISSING'|'CASH_SHIFT_OPEN'|
 'INTERNAL_CASH_EVIDENCE_UNSETTLED'|'MANUAL_NONCASH_UNVERIFIED'|
 'MIXED_CHANNELS_UNVERIFIED';
 recordedRefundMinor:string|null;
 cashRecordedMinor:string|null;
 cashPayoutMinor:string|null;
 manualBankRecordedMinor:string|null;
 manualMobileRecordedMinor:string|null;
 internalClosedShiftCount:string|null;
 independentRefundSettlementVerified:false;
 cashExternalHandoverVerified:false;
 bankOrMobileStatementVerified:false;
 cashDrawerJournalPosted:false;
 canPostJournal:false;
 blockers:readonly string[];
};
type Report={
 partialRefundSettlementReview?:PartialRefundSettlementReview;
 partialAdjustmentReview?:PartialAdjustment;
 partialTaxReceivableReview?:PartialTaxReceivableReview;
 partialDocumentCostReview?:PartialDocumentCostReview;
 partialDocumentMoneyReview?:PartialDocumentMoneyReview;
 mode:'RETURN_COGS_SOURCE_REVIEW_ONLY';
 status:'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED'|'BLOCKED';
 adjustmentScope:'INVOICE_UNVERIFIED'|'DOCUMENT_SCOPE_UNVERIFIED'|
  'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE'|'TRACKED_FULL_WRITER_NOT_AVAILABLE'|
  'TRACKED_ORIGINAL_COGS_WRITER_NOT_AVAILABLE'|'LEGACY_FULL_SOURCE_PROOF_REQUIRED'|'LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE'|
  'NO_LEGACY_PHYSICAL_RETURN';
 journalReadbackStatus:'READBACK_UNAVAILABLE'|'ORIGINAL_NOT_BOOKED'|'NOT_POSTED'|
  'POSTED_JOURNAL_RECEIPT_MATCHED'|'SOURCE_CONFLICT';
 invoiceId:string;originalSaleEvents:number;returnEvents:number;returnDocuments:string;
 physicalReturnDocuments:string|null;
 sourceCostMinor:string|null;originalBookedCogsMinor:string|null;
 costAllocationMode:'CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY';
 costAllocations:readonly {
  returnMovementId:string;originalSaleMovementId:string;
  invoiceLineId:string;documentKind:string;
  returnedPieces:string;costMinor:string;
  cumulativeReturnedPieces:string;cumulativeRestoredCostMinor:string;
  remainingPieces:string;remainingUnrestoredCostMinor:string;
 }[];
 trackedOriginal:TrackedOriginal|null;
 trackedJournal:TrackedJournal|null;
 blockers:string[];originalSaleCostProven:boolean;
 documentCoverage?:{
  fullDocuments:string;partialDocuments:string;refundRecords:string;
  nonRestockReceivedLines:string;undeliveredPartialLines:string;
  fullWithoutRestockLines:string;legacyPhysicalRefundDocuments:string;
 }|null;
 partialPhysicalCoverageMatched:boolean;
 partialPhysicalCoverage:{
  lineCount:string;physicalLineCount:string;verifiedPhysicalLineCount:string;
  missingOrMismatchedLines:string;expectedRestockPieces:string;
  observedRestockPieces:string;orphanReturnMovements:string;
  documentsWithoutPhysicalRestock:string;ambiguousOriginalSaleLines:string;
 }|null;
 recordedRefundSourceMatched:boolean;
 recordedRefundChannelsMatched:boolean;
 recordedRefundChannels:{
  cashCount:string;cashMinor:string;manualBankCount:string;manualBankMinor:string;
  manualMobileCount:string;manualMobileMinor:string;
  exchangeCreditCount:string;exchangeCreditMinor:string;
 }|null;
 externalSettlementStatus:'NO_REFUNDS'|'INTERNAL_CASH_NOT_INDEPENDENT'|
  'MANUAL_NONCASH_UNVERIFIED'|'EXCHANGE_CREDIT_NOT_CASH'|
  'MIXED_CHANNELS_UNVERIFIED'|'SOURCE_CONFLICT';
 externalSettlementVerified:false;
 cashPayoutSourceMatched:boolean;
 cashShiftCloseSourceMatched:boolean;
 cashShiftCloseStatus:'NO_INTERNAL_PAYOUTS'|'OPEN_SHIFTS_PENDING'|'CLOSED_SHIFTS_MATCHED'|'SOURCE_CONFLICT';
 cashShiftCloseSource:{
  payoutShiftCount:string;closedMatchedShiftCount:string;
  openShiftCount:string;invalidShiftCount:string;
 }|null;
 cashPayoutStatus:'NO_CASH_REFUNDS'|'RECORDED_CASH_NOT_FULLY_DISBURSED'|'INTERNAL_DRAWER_PAYOUT_MATCHED'|'SOURCE_CONFLICT';
 cashPayoutSource:{
  cashRefundRecords:string;cashRefundRecordedMinor:string;
  internalPayoutRecords:string;internalPayoutMinor:string;
  cashRecordedOnlyRecords:string;invalidInternalPayoutRecords:string;
 }|null;
 recordedRefundSource:{
  originalPaidMinor:string;originalInvoiceTotalMinor:string;originalCollectedMinor:string;
  recordedRefundMinor:string;documentRefundMinor:string;documentCreditMinor:string;
  standaloneLegacyRefundMinor:string;partialRefundMismatchDocuments:string;
  fullRefundMismatchDocuments:string;recordedRefundCount:string;
 }|null;
 custodyEvidence?:{
  locationRequired:number;locationProven:number;
  batchRequired:number;batchProven:number;
  serialRequired:number;serialProven:number;
 };
 refundMoneyReconciled:false;allReturnsCovered:boolean;
 journalReceiptDigestReplayed:boolean;inventoryAssetBalanceReconciled:false;
 postedReversalJournal:boolean;canPostJournal:false
};
type PartialDocumentMoneyReview={
 mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY';
 status:'NOT_APPLICABLE'|'BLOCKED'|'DOCUMENT_SOURCE_MATCHED_UNSETTLED';
 originalTrackedPairMatched:boolean;independentRefundSettlementVerified:false;
 receivableOffsetVerified:false;inventoryAssetReconciled:false;
 sourceLockedJournalVerified:false;canPostJournal:false;
 documents:readonly {
  documentId:string;physicalCostMinor:string;restockedPieces:string;
  recordedCreditMinor:string;recordedRefundMinor:string;
  creditLessRecordedRefundMinor:string;refundRecordId:string|null;
  refundMethod:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'|null;
 }[];
 recordedCreditTotalMinor:string|null;recordedRefundTotalMinor:string|null;
 physicalCostTotalMinor:string|null;remainingCreditUnprovenMinor:string|null;
 blockers:readonly string[];
};
const refundAdvice:Record<PartialRefundSettlementReview['status'],string>={
 NOT_APPLICABLE:'এই invoice-এ পরীক্ষাযোগ্য Partial Return নেই।',
 BLOCKED:'Document, refund channel, drawer বা cash count-এর প্রমাণে অসামঞ্জস্য আছে। আগে উৎসের হিসাব মিলিয়ে নিন।',
 NO_RECORDED_REFUND:'কোনো refund record নেই। টাকা ফেরত দেওয়া হয়েছে—এমন দাবি নয়।',
 CASH_PAYOUT_RECORD_MISSING:'Cash refund শুধু রেকর্ড করা আছে; Owner-এর Physical Cash Payout ও drawer event অনুপস্থিত।',
 CASH_SHIFT_OPEN:'Internal cash payout পাওয়া গেছে, কিন্তু সংশ্লিষ্ট Cash Shift এখনও open। Count ও close reconciliation প্রয়োজন।',
 INTERNAL_CASH_EVIDENCE_UNSETTLED:'Cash payout ও zero-variance closed shift-এর অভ্যন্তরীণ প্রমাণ মিলে গেছে; স্বাধীন cash handover/settlement এখনও প্রমাণিত নয়।',
 MANUAL_NONCASH_UNVERIFIED:'Manual Bank/Mobile refund রেকর্ড করা হয়েছে; ব্যাংক বা provider-এর স্বাধীন settlement statement মেলানো বাকি।',
 MIXED_CHANNELS_UNVERIFIED:'Cash ও Bank/Mobile মিশ্র refund। প্রতিটি channel-এর receipt এবং স্বাধীন settlement আলাদাভাবে মিলাতে হবে।'
};
function validPartialRefundSettlement(p:PartialRefundSettlementReview,r:Report){
 if(p.mode!=='GL05AT_RS_PARTIAL_REFUND_EVIDENCE_ONLY'||
  p.invoiceId!==r.invoiceId||p.canPostJournal!==false||
  p.independentRefundSettlementVerified!==false||
  p.cashExternalHandoverVerified!==false||
  p.bankOrMobileStatementVerified!==false||
  p.cashDrawerJournalPosted!==false||
  !Object.prototype.hasOwnProperty.call(refundAdvice,p.status)||
  !Array.isArray(p.blockers)||p.blockers.length>30||
  p.blockers.some(x=>typeof x!=='string'||x.length>100))return false;
 const amounts=[p.recordedRefundMinor,p.cashRecordedMinor,p.cashPayoutMinor,
  p.manualBankRecordedMinor,p.manualMobileRecordedMinor,p.internalClosedShiftCount];
 if(['NOT_APPLICABLE','BLOCKED'].includes(p.status))
  return amounts.every(v=>v===null)&&
   (p.status==='NOT_APPLICABLE'?p.blockers.length===0:p.blockers.length>0);
 if(p.blockers.length||!amounts.every(moneySafe)||
  !r.partialDocumentMoneyReview||!r.recordedRefundChannels||
  !r.cashPayoutSource||!r.cashShiftCloseSource)return false;
 if(p.recordedRefundMinor!==r.partialDocumentMoneyReview.recordedRefundTotalMinor||
  p.cashRecordedMinor!==r.recordedRefundChannels.cashMinor||
  p.cashPayoutMinor!==r.cashPayoutSource.internalPayoutMinor||
  p.manualBankRecordedMinor!==r.recordedRefundChannels.manualBankMinor||
  p.manualMobileRecordedMinor!==r.recordedRefundChannels.manualMobileMinor||
  p.internalClosedShiftCount!==r.cashShiftCloseSource.closedMatchedShiftCount)return false;
 const cash=BigInt(p.cashRecordedMinor!),payout=BigInt(p.cashPayoutMinor!),
  external=BigInt(p.manualBankRecordedMinor!)+BigInt(p.manualMobileRecordedMinor!),
  refund=BigInt(p.recordedRefundMinor!);
 if(cash+external!==refund||payout>cash)return false;
 switch(p.status){
  case 'NO_RECORDED_REFUND':return refund===0n&&payout===0n;
  case 'CASH_PAYOUT_RECORD_MISSING':return cash>payout;
  case 'CASH_SHIFT_OPEN':return cash>0n&&cash===payout&&
   BigInt(r.cashShiftCloseSource.openShiftCount)>0n;
  case 'INTERNAL_CASH_EVIDENCE_UNSETTLED':return cash>0n&&cash===payout&&
   external===0n&&BigInt(p.internalClosedShiftCount!)>0n&&
   r.cashShiftCloseSource.openShiftCount==='0'&&r.cashShiftCloseSource.invalidShiftCount==='0';
  case 'MANUAL_NONCASH_UNVERIFIED':return external>0n&&cash===0n;
  case 'MIXED_CHANNELS_UNVERIFIED':return cash>0n&&external>0n;
  default:return false;
 }
}
const moneyNumber=/^(0|[1-9][0-9]*)$/;
const moneySafe=(v:unknown):v is string=>typeof v==='string'&&
 moneyNumber.test(v)&&BigInt(v)<=9007199254740991n;
function validPartialMoney(p:PartialDocumentMoneyReview,c?:PartialDocumentCostReview){
 if(p.mode!=='PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY'||
  !['BLOCKED','NOT_APPLICABLE','DOCUMENT_SOURCE_MATCHED_UNSETTLED'].includes(p.status)||
  p.canPostJournal!==false||p.independentRefundSettlementVerified!==false||
  p.receivableOffsetVerified!==false||p.inventoryAssetReconciled!==false||
  p.sourceLockedJournalVerified!==false||
  !Array.isArray(p.documents)||p.documents.length>500||
  !Array.isArray(p.blockers)||p.blockers.length>40||
  p.blockers.some(x=>typeof x!=='string'||x.length>100))return false;
 if(p.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED')
  return p.originalTrackedPairMatched===false&&p.documents.length===0&&
   p.recordedCreditTotalMinor===null&&p.recordedRefundTotalMinor===null&&
   p.physicalCostTotalMinor===null&&p.remainingCreditUnprovenMinor===null&&
   (p.status==='NOT_APPLICABLE'?p.blockers.length===0:p.blockers.length>0);
 if(!c||c.status!=='PHYSICAL_COST_CANDIDATE_UNCERTIFIED'||
  p.originalTrackedPairMatched!==true||p.blockers.length||
  p.documents.length!==c.documents.length||
  ![p.recordedCreditTotalMinor,p.recordedRefundTotalMinor,
    p.physicalCostTotalMinor,p.remainingCreditUnprovenMinor].every(moneySafe))return false;
 const seen=new Set<string>();
 let credit=0n,refund=0n,cost=0n;
 for(const d of p.documents){
  if(!uuid.test(d.documentId)||seen.has(d.documentId)||
   ![d.physicalCostMinor,d.restockedPieces,d.recordedCreditMinor,
     d.recordedRefundMinor,d.creditLessRecordedRefundMinor].every(moneySafe)||
   ![null,'CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(d.refundMethod)||
   (d.refundRecordId!==null&&!uuid.test(d.refundRecordId)))return false;
  const physical=c.documents.find(x=>x.documentId===d.documentId);
  if(!physical||physical.restockedPieces!==d.restockedPieces||
   physical.allocatedCostMinor!==d.physicalCostMinor||
   BigInt(d.recordedRefundMinor)>BigInt(d.recordedCreditMinor)||
   BigInt(d.creditLessRecordedRefundMinor)!==
    BigInt(d.recordedCreditMinor)-BigInt(d.recordedRefundMinor)||
   ((d.refundRecordId===null)!==(d.refundMethod===null)))return false;
  seen.add(d.documentId);credit+=BigInt(d.recordedCreditMinor);
  refund+=BigInt(d.recordedRefundMinor);cost+=BigInt(d.physicalCostMinor);
 }
 return credit===BigInt(p.recordedCreditTotalMinor!)&&
  refund===BigInt(p.recordedRefundTotalMinor!)&&
  cost===BigInt(p.physicalCostTotalMinor!)&&
  credit-refund===BigInt(p.remainingCreditUnprovenMinor!)&&
  c.provisionalRestoredCostMinor===p.physicalCostTotalMinor;
}

function validPartialAdjustment(p:PartialAdjustment,r:Report){
 if(p.mode!=='GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED'||
  p.invoiceId!==r.invoiceId||
  !['NOT_APPLICABLE','BLOCKED','DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED'].includes(p.status)||
  p.canPostJournal!==false||p.independentSettlementVerified!==false||
  p.receivableAndTaxSplitVerified!==false||p.chartAccountMappingVerified!==false||
  p.accountingPeriodOpenVerified!==false||p.inventoryAssetReconciled!==false||
  p.originalAndReturnSourceLocked!==false||
  !Array.isArray(p.lines)||p.lines.length>500||
  !Array.isArray(p.blockers)||p.blockers.length>40||
  p.blockers.some(x=>typeof x!=='string'||x.length>100))return false;
 const totals=[p.originalBookedCogsMinor,p.physicalAssetDebitMinor,
  p.cogsExpenseCreditMinor,p.documentedCreditMinor,
  p.recordedRefundMinor,p.unprovenCreditRemainderMinor];
 if(p.status!=='DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED')
  return p.lines.length===0&&totals.every(v=>v===null)&&
   (p.status==='NOT_APPLICABLE'?p.blockers.length===0:p.blockers.length>0);
 const cost=r.partialDocumentCostReview,moneyReview=r.partialDocumentMoneyReview;
 if(!cost||!moneyReview||!r.trackedJournal||
  r.trackedJournal.status!=='PAIRED_POSTED_RECEIPTS_MATCHED'||
  cost.status!=='PHYSICAL_COST_CANDIDATE_UNCERTIFIED'||
  moneyReview.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||
  p.blockers.length!==0||p.lines.length!==cost.documents.length||
  p.lines.length!==moneyReview.documents.length||
  !totals.every(v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(v))||
  p.originalBookedCogsMinor!==r.trackedJournal.postedOriginalCogsMinor||
  p.originalBookedCogsMinor!==cost.originalBookedCogsMinor||
  p.physicalAssetDebitMinor!==p.cogsExpenseCreditMinor||
  p.physicalAssetDebitMinor!==cost.provisionalRestoredCostMinor||
  p.physicalAssetDebitMinor!==moneyReview.physicalCostTotalMinor||
  p.documentedCreditMinor!==moneyReview.recordedCreditTotalMinor||
  p.recordedRefundMinor!==moneyReview.recordedRefundTotalMinor||
  p.unprovenCreditRemainderMinor!==moneyReview.remainingCreditUnprovenMinor)return false;
 const seen=new Set<string>();let totalCost=0n,totalCredit=0n,totalRefund=0n;
 for(const x of p.lines){
  if(!uuid.test(x.documentId)||seen.has(x.documentId)||
   ![x.restockedPieces,x.inventoryAssetDebitMinor,x.cogsExpenseCreditMinor,
     x.documentedCreditMinor,x.recordedRefundMinor,
     x.creditLessRecordedRefundMinor].every(v=>
      typeof v==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(v)))return false;
  const physical=cost.documents.find(y=>y.documentId===x.documentId);
  const money=moneyReview.documents.find(y=>y.documentId===x.documentId);
  if(!physical||!money||x.restockedPieces!==physical.restockedPieces||
   x.restockedPieces!==money.restockedPieces||
   x.inventoryAssetDebitMinor!==physical.allocatedCostMinor||
   x.cogsExpenseCreditMinor!==x.inventoryAssetDebitMinor||
   x.documentedCreditMinor!==money.recordedCreditMinor||
   x.recordedRefundMinor!==money.recordedRefundMinor||
   x.creditLessRecordedRefundMinor!==money.creditLessRecordedRefundMinor||
   BigInt(x.documentedCreditMinor)-BigInt(x.recordedRefundMinor)!==
    BigInt(x.creditLessRecordedRefundMinor))return false;
  seen.add(x.documentId);
  totalCost+=BigInt(x.inventoryAssetDebitMinor);
  totalCredit+=BigInt(x.documentedCreditMinor);
  totalRefund+=BigInt(x.recordedRefundMinor);
 }
 return totalCost===BigInt(p.physicalAssetDebitMinor!)&&
  totalCredit===BigInt(p.documentedCreditMinor!)&&
  totalRefund===BigInt(p.recordedRefundMinor!)&&
  totalCredit-totalRefund===BigInt(p.unprovenCreditRemainderMinor!);
}

function validPartialTaxReceivable(p:PartialTaxReceivableReview,r:Report){
 const amounts=[p.invoiceTotalMinor,p.invoicePaidMinor,p.documentCreditMinor,
  p.recordedRefundMinor,p.remainingRecordedInvoiceMinor,
  p.remainingRecordedPaymentMinor,p.remainingRecordedDueMinor];
 const flags=p.mode==='GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED'&&
  p.taxAllocationMinor===null&&p.canPostJournal===false&&
  p.receivableJournalVerified===false&&p.independentRefundSettlementVerified===false&&
  p.taxAdjustmentPosted===false&&
  ['NOT_APPLICABLE','BLOCKED','RECORDED_DUE_CANDIDATE_UNPOSTED'].includes(p.status)&&
  ['UNVERIFIED','SOURCE_REQUIRES_PRIVILEGED_READBACK','SNAPSHOT_ABSENT','ZERO_TAX_ORIGINAL_MATCHED',
   'ORIGINAL_TAX_MATCHED_SPLIT_UNALLOCATED'].includes(p.taxStatus)&&
  Array.isArray(p.blockers)&&p.blockers.length<=40&&
  p.blockers.every(x=>typeof x==='string'&&x.length<=100);
 if(!flags)return false;
 if(p.status!=='RECORDED_DUE_CANDIDATE_UNPOSTED')
  return p.taxStatus==='UNVERIFIED'&&amounts.every(v=>v===null)&&
   p.originalTaxMinor===null&&
   (p.status==='NOT_APPLICABLE'?p.blockers.length===0:p.blockers.length>0);
 if(p.blockers.length!==0||!amounts.every(moneySafe)||
   !r.partialDocumentMoneyReview||r.partialDocumentMoneyReview.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||
   !r.partialAdjustmentReview||r.partialAdjustmentReview.status!=='DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED'||
   p.documentCreditMinor!==r.partialDocumentMoneyReview.recordedCreditTotalMinor||
   p.recordedRefundMinor!==r.partialDocumentMoneyReview.recordedRefundTotalMinor||
   p.taxStatus==='UNVERIFIED')return false;
 const [total,paid,credit,refund,remaining,received,due]=amounts.map(x=>BigInt(x!));
 if(total<=0n||paid>total||credit<=0n||credit>total||
  refund>paid||refund>credit||remaining!==total-credit||
  received!==paid-refund||due!==remaining-received||due<0n)return false;
 if(p.taxStatus==='SNAPSHOT_ABSENT'||p.taxStatus==='SOURCE_REQUIRES_PRIVILEGED_READBACK')
  return p.originalTaxMinor===null;
 if(!moneySafe(p.originalTaxMinor)||BigInt(p.originalTaxMinor!)>total)return false;
 return p.taxStatus==='ZERO_TAX_ORIGINAL_MATCHED'?
  p.originalTaxMinor==='0':BigInt(p.originalTaxMinor!)>0n;
}

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function money(minor:string|null){
 if(minor===null||!/^(0|[1-9]\d*)$/.test(minor))return 'যাচাই হয়নি';
 const n=BigInt(minor);
 return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
}
function valid(r:Report,id:string){
 const pass=r.status==='COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED';
 return r.mode==='RETURN_COGS_SOURCE_REVIEW_ONLY'&&
  r.invoiceId===id&&['COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED','BLOCKED'].includes(r.status)&&
  Number.isInteger(r.originalSaleEvents)&&r.originalSaleEvents>=0&&r.originalSaleEvents<=500&&
  Number.isInteger(r.returnEvents)&&r.returnEvents>=0&&r.returnEvents<=500&&
  /^(0|[1-9]\d*)$/.test(r.returnDocuments)&&
  (r.physicalReturnDocuments===null||/^(0|[1-9]\d*)$/.test(r.physicalReturnDocuments))&&
  typeof r.cashPayoutSourceMatched==='boolean'&&
  typeof r.cashShiftCloseSourceMatched==='boolean'&&
  ['NO_INTERNAL_PAYOUTS','OPEN_SHIFTS_PENDING','CLOSED_SHIFTS_MATCHED','SOURCE_CONFLICT'].includes(r.cashShiftCloseStatus)&&
  (!r.cashShiftCloseSource||(Object.values(r.cashShiftCloseSource).length===4&&
   Object.values(r.cashShiftCloseSource).every(v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v))))&&
  ['NO_CASH_REFUNDS','RECORDED_CASH_NOT_FULLY_DISBURSED','INTERNAL_DRAWER_PAYOUT_MATCHED','SOURCE_CONFLICT'].includes(r.cashPayoutStatus)&&
  (!r.cashPayoutSource||Object.values(r.cashPayoutSource).length===6&&
    Object.values(r.cashPayoutSource).every(v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v)))&&
  typeof r.recordedRefundSourceMatched==='boolean'&&
  typeof r.recordedRefundChannelsMatched==='boolean'&&
  r.externalSettlementVerified===false&&
  ['NO_REFUNDS','INTERNAL_CASH_NOT_INDEPENDENT','MANUAL_NONCASH_UNVERIFIED',
   'EXCHANGE_CREDIT_NOT_CASH','MIXED_CHANNELS_UNVERIFIED','SOURCE_CONFLICT'].includes(r.externalSettlementStatus)&&
  (!r.recordedRefundChannels||(Object.values(r.recordedRefundChannels).length===8&&
    Object.values(r.recordedRefundChannels).every(v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v))))&&
  (!r.recordedRefundSource||Object.values(r.recordedRefundSource).every(v=>
   typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v)))&&
  r.refundMoneyReconciled===false&&r.inventoryAssetBalanceReconciled===false&&
  typeof r.journalReceiptDigestReplayed==='boolean'&&
  typeof r.postedReversalJournal==='boolean'&&r.canPostJournal===false&&
  ['INVOICE_UNVERIFIED','DOCUMENT_SCOPE_UNVERIFIED','PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE',
   'TRACKED_FULL_WRITER_NOT_AVAILABLE','TRACKED_ORIGINAL_COGS_WRITER_NOT_AVAILABLE',
   'LEGACY_FULL_SOURCE_PROOF_REQUIRED','LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE',
   'NO_LEGACY_PHYSICAL_RETURN'].includes(r.adjustmentScope)&&
  ['READBACK_UNAVAILABLE','ORIGINAL_NOT_BOOKED','NOT_POSTED',
   'POSTED_JOURNAL_RECEIPT_MATCHED','SOURCE_CONFLICT'].includes(r.journalReadbackStatus)&&
  r.postedReversalJournal===(r.journalReadbackStatus==='POSTED_JOURNAL_RECEIPT_MATCHED')&&
  r.journalReceiptDigestReplayed===r.postedReversalJournal&&
  (r.trackedOriginal===null||(
   r.trackedOriginal.mode==='TRACKED_ORIGINAL_COGS_PREFLIGHT_READ_ONLY'&&
   r.trackedOriginal.invoiceId===id&&
   ['PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED','BLOCKED','NOT_TRACKED'].includes(r.trackedOriginal.status)&&
   r.trackedOriginal.originalInvoiceJournalAvailable===false&&
   r.trackedOriginal.trackedOriginalCogsWriterAvailable===false&&
   r.trackedOriginal.canPostJournal===false&&
   /^(0|[1-9][0-9]*)$/.test(r.trackedOriginal.lineCount)&&
   /^(0|[1-9][0-9]*)$/.test(r.trackedOriginal.handoverCount)&&
   /^(0|[1-9][0-9]*)$/.test(r.trackedOriginal.handoverPieces)&&
   Number.isInteger(r.trackedOriginal.physicalSaleEvents)&&
   r.trackedOriginal.physicalSaleEvents>=0&&r.trackedOriginal.physicalSaleEvents<=500&&
   Array.isArray(r.trackedOriginal.blockers)&&
   r.trackedOriginal.blockers.every(x=>typeof x==='string'&&x.length<=100)&&
   (r.trackedOriginal.status==='PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED'?
    r.trackedOriginal.blockers.length===0&&
    typeof r.trackedOriginal.historicalCostMinor==='string'&&
    /^[1-9][0-9]*$/.test(r.trackedOriginal.historicalCostMinor):
    r.trackedOriginal.historicalCostMinor===null)))&&
  (r.trackedJournal===null||(
   r.trackedJournal.mode==='TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY'&&
   r.trackedJournal.invoiceId===id&&
   ['PAIRED_POSTED_RECEIPTS_MATCHED','NO_TRACKED_JOURNALS',
    'LEGACY_ONLY_NO_TRACKED_JOURNALS','INCOMPLETE_OR_SOURCE_CONFLICT'].includes(r.trackedJournal.status)&&
   r.trackedJournal.historicalPhysicalSourceRecomputed===false&&
   r.trackedJournal.refundOrReturnReconciled===false&&
   r.trackedJournal.inventoryAssetBalanceReconciled===false&&
   r.trackedJournal.canPostJournal===false&&
   Array.isArray(r.trackedJournal.blockers)&&
   r.trackedJournal.blockers.every(x=>typeof x==='string'&&x.length<=120)&&
   (r.trackedJournal.status==='PAIRED_POSTED_RECEIPTS_MATCHED'?
    r.trackedJournal.blockers.length===0&&
    typeof r.trackedJournal.postedOriginalCogsMinor==='string'&&
    /^[1-9][0-9]*$/.test(r.trackedJournal.postedOriginalCogsMinor)&&
    /^[0-9a-f]{64}$/.test(r.trackedJournal.invoiceReceiptDigest??'')&&
    /^[0-9a-f]{64}$/.test(r.trackedJournal.cogsReceiptDigest??''):
    r.trackedJournal.postedOriginalCogsMinor===null)))&&
  typeof r.partialPhysicalCoverageMatched==='boolean'&&
  (r.partialPhysicalCoverage===null||(
   Object.keys(r.partialPhysicalCoverage).length===9&&
   Object.values(r.partialPhysicalCoverage).every(v=>
    typeof v==='string'&&/^(0|[1-9][0-9]*)$/.test(v))))&&
  (!r.documentCoverage||Object.values(r.documentCoverage).every(v=>
   typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v)))&&
  (!r.custodyEvidence||(Object.values(r.custodyEvidence).length===6&&
   Object.values(r.custodyEvidence).every(x=>Number.isSafeInteger(x)&&x>=0&&x<=500)))&&
  r.costAllocationMode==='CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY'&&
  Array.isArray(r.costAllocations)&&r.costAllocations.length<=500&&
  (pass?r.costAllocations.length===r.returnEvents:r.costAllocations.length===0)&&
  r.costAllocations.every(a=>Object.keys(a).length===10&&
   uuid.test(a.returnMovementId)&&uuid.test(a.originalSaleMovementId)&&
   uuid.test(a.invoiceLineId)&&
   ['LEGACY_REFUND','FULL','PARTIAL'].includes(a.documentKind)&&
   [a.returnedPieces,a.costMinor,a.cumulativeReturnedPieces,
    a.cumulativeRestoredCostMinor,a.remainingPieces,
    a.remainingUnrestoredCostMinor].every(n=>/^(0|[1-9][0-9]{0,15})$/.test(n)))&&
  (!r.partialDocumentCostReview||(
   r.partialDocumentCostReview.mode==='GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY'&&
   ['NOT_APPLICABLE','BLOCKED','PHYSICAL_COST_CANDIDATE_UNCERTIFIED'].includes(r.partialDocumentCostReview.status)&&
   r.partialDocumentCostReview.canPostJournal===false&&
   r.partialDocumentCostReview.requiresNewLockedPostingEvidence===true&&
   r.partialDocumentCostReview.independentSettlementVerified===false&&
   r.partialDocumentCostReview.inventoryAssetBalanceReconciled===false&&
   Array.isArray(r.partialDocumentCostReview.blockers)&&
   r.partialDocumentCostReview.blockers.every(b=>typeof b==='string'&&b.length<=100)&&
   Array.isArray(r.partialDocumentCostReview.documents)&&r.partialDocumentCostReview.documents.length<=500&&
   (r.partialDocumentCostReview.status==='PHYSICAL_COST_CANDIDATE_UNCERTIFIED'?
     r.partialDocumentCostReview.blockers.length===0&&
     [r.partialDocumentCostReview.originalBookedCogsMinor,
      r.partialDocumentCostReview.provisionalRestoredCostMinor,
      r.partialDocumentCostReview.remainingOriginalCogsMinor].every(v=>typeof v==='string'&&/^(0|[1-9][0-9]*)$/.test(v))&&
     r.partialDocumentCostReview.documents.length>0&&
     r.partialDocumentCostReview.documents.every(x=>uuid.test(x.documentId)&&
      /^(0|[1-9][0-9]*)$/.test(x.restockedPieces)&&
      /^(0|[1-9][0-9]*)$/.test(x.allocatedCostMinor)&&
      /^(0|[1-9][0-9]*)$/.test(x.physicalMovementCount)&&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(x.firstRestockedAt)):
     r.partialDocumentCostReview.documents.length===0&&
     r.partialDocumentCostReview.originalBookedCogsMinor===null&&
     r.partialDocumentCostReview.provisionalRestoredCostMinor===null&&
     r.partialDocumentCostReview.remainingOriginalCogsMinor===null)))&&
  (!r.partialDocumentMoneyReview||validPartialMoney(
   r.partialDocumentMoneyReview,r.partialDocumentCostReview))&&
  (!r.partialAdjustmentReview||validPartialAdjustment(r.partialAdjustmentReview,r))&&
   (!r.partialTaxReceivableReview||validPartialTaxReceivable(r.partialTaxReceivableReview,r))&&
  (!r.partialRefundSettlementReview||validPartialRefundSettlement(r.partialRefundSettlementReview,r))&&
   r.allReturnsCovered===pass&&r.originalSaleCostProven===pass&&
  Array.isArray(r.blockers)&&r.blockers.every(b=>typeof b==='string'&&b.length<=100)&&
  (pass?r.blockers.length===0&&r.sourceCostMinor!==null&&r.originalBookedCogsMinor!==null&&
    /^(0|[1-9]\d*)$/.test(r.sourceCostMinor)&&
    /^(0|[1-9]\d*)$/.test(r.originalBookedCogsMinor):
    r.blockers.length>0&&r.sourceCostMinor===null&&r.originalBookedCogsMinor===null);
}
export function GLReturnCogsSourceReview({shopId}:{shopId:string}){
 const [invoiceId,setInvoiceId]=useState(''),[busy,setBusy]=useState(false),
  [error,setError]=useState(''),[report,setReport]=useState<Report|null>(null);
 async function check(){
  if(busy||!uuid.test(invoiceId))return;
  setBusy(true);setError('');setReport(null);
  try{
   const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/return-cogs-source/'+encodeURIComponent(invoiceId),
    {credentials:'same-origin'});
   if(!res.ok)throw Error(res.status===403?'Owner permission নেই।':
    'Return COGS Source পাওয়া যায়নি (HTTP '+res.status+')');
   const r=await res.json() as Report;
   if(!valid(r,invoiceId))throw Error('Return COGS Source proof অসম্পূর্ণ।');
   setReport(r);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="return cogs source review">
  <details><summary>Return / Partial Return — Original COGS Source</summary>
   <p className="g17-fiscal-note">Original SALE, physical restock, Opening/GRN source ও
    booked COGS Journal যাচাই করুন। শুধু Source Candidate; financial refund,
    partial return reversal journal বা Inventory Asset-এর পূর্ণ reconciliation নয়।</p>
   <label>Invoice ID (UUID)
    <input aria-label="Return COGS invoice ID" maxLength={36}
     placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={invoiceId}
     onChange={e=>{setInvoiceId(e.target.value.trim().toLowerCase());setReport(null);setError('');}}/>
   </label>
   <div className="g17-fiscal-actions">
    <button type="button" disabled={busy||!uuid.test(invoiceId)}
     onClick={()=>void check()}>{busy?'যাচাই হচ্ছে…':'Check Return COGS Source'}</button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {report&&<div aria-label="return cogs source result">
    <p role="status">{report.status==='BLOCKED'?
     'Return COGS Source যাচাই অসম্পূর্ণ — reversal candidate বন্ধ':
     'মূল Return Cost Source মেলেছে; এটি এখনো unposted candidate'}</p>
    <p>Original Sale Events: {report.originalSaleEvents} ·
     Return/Restock Events: {report.returnEvents} ·
     Physical Return Documents: {report.physicalReturnDocuments??'যাচাই হয়নি'} ·
     Total Return/Refund Records: {report.returnDocuments}</p>
    {report.documentCoverage&&<p>Full tracked docs: {report.documentCoverage.fullDocuments} ·
     Partial docs: {report.documentCoverage.partialDocuments} ·
     Refund-money records: {report.documentCoverage.refundRecords} ·
     Standalone legacy refund documents: {report.documentCoverage.legacyPhysicalRefundDocuments} ·
     Non-restocked received lines: {report.documentCoverage.nonRestockReceivedLines} ·
     Undelivered cancellations: {report.documentCoverage.undeliveredPartialLines} ·
     Full return without restock: {report.documentCoverage.fullWithoutRestockLines}</p>}
    {report.trackedOriginal&&<section aria-label="tracked original handover source review">
     <p>Tracked original handover: {report.trackedOriginal.status} ·
      Invoice lines: {report.trackedOriginal.lineCount} ·
      Handover receipts: {report.trackedOriginal.handoverCount} /
      {report.trackedOriginal.handoverPieces} pieces ·
      Physical SALE movements: {report.trackedOriginal.physicalSaleEvents}</p>
     <p>Verified historical physical COGS candidate: {money(report.trackedOriginal.historicalCostMinor)} ·
      Original Invoice Journal: NOT ENABLED ·
      Tracked Original COGS Writer: NOT ENABLED</p>
     {!!report.trackedOriginal.blockers.length&&
      <p>Tracked original blockers: {report.trackedOriginal.blockers.join(', ')}</p>}
     <p className="g17-fiscal-note">Only a handover/location/source-cost preflight;
      it does not attest to revenue recognition, a posted GL journal or bank settlement.</p>
    </section>}
    {report.trackedJournal&&<section aria-label="tracked original stored accounting journal readback">
     <p>Tracked original accounting journals: {report.trackedJournal.status} ·
      Stored original COGS: {money(report.trackedJournal.postedOriginalCogsMinor)}</p>
     {!!report.trackedJournal.blockers.length&&
      <p>Journal readback blockers: {report.trackedJournal.blockers.join(', ')}</p>}
     <p className="g17-fiscal-note">Immutable journal/audit receipts only; physical source was
      not recomputed against historical orders. Partial Return reversal, bank settlement,
      and Inventory Asset reconciliation remain unverified. Journal Posting: OFF.</p>
    </section>}
    {report.documentCoverage&&Number(report.documentCoverage.partialDocuments)>0&&
     <p>Partial document physical coverage: {report.partialPhysicalCoverageMatched?'MATCHED':'INCOMPLETE'} ·
      Exact restored lines {report.partialPhysicalCoverage?.verifiedPhysicalLineCount??'?'}/
      {report.partialPhysicalCoverage?.physicalLineCount??'?'} ·
      Expected vs actual pieces {report.partialPhysicalCoverage?.expectedRestockPieces??'?'}/
      {report.partialPhysicalCoverage?.observedRestockPieces??'?'} ·
      Missing/mismatched {report.partialPhysicalCoverage?.missingOrMismatchedLines??'?'} ·
      Orphan movements {report.partialPhysicalCoverage?.orphanReturnMovements??'?'} ·
      Ambiguous original SALE lines {report.partialPhysicalCoverage?.ambiguousOriginalSaleLines??'?'}
     </p>}
    {report.custodyEvidence&&<p>Location custody: {report.custodyEvidence.locationProven}/{report.custodyEvidence.locationRequired} ·
     Pharmacy batch custody: {report.custodyEvidence.batchProven}/{report.custodyEvidence.batchRequired} ·
     Serial returned/restocked: {report.custodyEvidence.serialProven}/{report.custodyEvidence.serialRequired}</p>}
    <p>Original paid: {money(report.recordedRefundSource?.originalPaidMinor??null)} ·
     Recorded collection: {money(report.recordedRefundSource?.originalCollectedMinor??null)} ·
     Recorded refunds: {money(report.recordedRefundSource?.recordedRefundMinor??null)} ·
     Document refunds: {money(report.recordedRefundSource?.documentRefundMinor??null)}</p>
    {report.recordedRefundChannels&&<p>Refund channels (recorded): CASH {money(report.recordedRefundChannels.cashMinor)} ·
     Manual bank {money(report.recordedRefundChannels.manualBankMinor)} ·
     Manual mobile {money(report.recordedRefundChannels.manualMobileMinor)} ·
     Exchange credit (noncash) {money(report.recordedRefundChannels.exchangeCreditMinor)} ·
     Independent settlement: {report.externalSettlementStatus}</p>}
    <p>Recorded refund source parity: {report.recordedRefundSourceMatched?'MATCHED (recorded only)':'UNVERIFIED'} ·
     External settlement / cash payout: NOT VERIFIED</p>
    {report.cashPayoutSource&&<p>Cash refund records: {report.cashPayoutSource.cashRefundRecords} ·
     Recorded cash refunds: {money(report.cashPayoutSource.cashRefundRecordedMinor)} ·
     Internal drawer payouts: {report.cashPayoutSource.internalPayoutRecords} /
     {money(report.cashPayoutSource.internalPayoutMinor)} ·
     Recorded-only: {report.cashPayoutSource.cashRecordedOnlyRecords} ·
     Payout evidence: {report.cashPayoutStatus}</p>}
    {report.cashShiftCloseSource&&<p>Drawer shift close evidence: {report.cashShiftCloseStatus} ·
     Closed matched: {report.cashShiftCloseSource.closedMatchedShiftCount} ·
     Open pending: {report.cashShiftCloseSource.openShiftCount} ·
     Invalid snapshot: {report.cashShiftCloseSource.invalidShiftCount}</p>}
    <p className="g17-fiscal-note">Internal drawer witness is not external bank/mobile settlement,
     independent cash-count verification, or bank transfer confirmation.</p>
    {report.partialRefundSettlementReview&&report.partialRefundSettlementReview.status!=='NOT_APPLICABLE'&&
     <details aria-label="partial return refund evidence actions" open>
      <summary>Partial Return — Refund Evidence &amp; Next Action (read-only)</summary>
      <p>Review: {report.partialRefundSettlementReview.status} ·
       Recorded refund {money(report.partialRefundSettlementReview.recordedRefundMinor)} ·
       Cash payout evidence {money(report.partialRefundSettlementReview.cashPayoutMinor)}</p>
      <p>Manual bank {money(report.partialRefundSettlementReview.manualBankRecordedMinor)} ·
       Manual mobile {money(report.partialRefundSettlementReview.manualMobileRecordedMinor)} ·
       Zero-variance closed shifts {report.partialRefundSettlementReview.internalClosedShiftCount??'যাচাই হয়নি'}</p>
      <p>{refundAdvice[report.partialRefundSettlementReview.status]}</p>
      {!!report.partialRefundSettlementReview.blockers.length&&
       <p>Blocked: {report.partialRefundSettlementReview.blockers.join(', ')}</p>}
      <p className="g17-fiscal-note">
       Independent settlement: NOT VERIFIED · Cash handover: NOT VERIFIED ·
       Cash/Bank refund GL journal: NOT POSTED · Posting: OFF.
      </p>
     </details>}
    {report.partialDocumentCostReview&&report.partialDocumentCostReview.status!=='NOT_APPLICABLE'&&
     <details aria-label="partial document cost ceiling review">
      <summary>Partial Return — Document-wise Cost Ceiling (unposted)</summary>
      <p>Cost review: {report.partialDocumentCostReview.status} ·
       Original booked COGS: {money(report.partialDocumentCostReview.originalBookedCogsMinor)} ·
       Cumulative physical COGS: {money(report.partialDocumentCostReview.provisionalRestoredCostMinor)} ·
       Remaining original cost: {money(report.partialDocumentCostReview.remainingOriginalCogsMinor)}</p>
      {report.partialDocumentCostReview.documents.length>0&&<ol>
       {report.partialDocumentCostReview.documents.map(d=><li key={d.documentId}>
        Document {d.documentId.slice(0,8)} · {d.restockedPieces} pieces ·
        Cost {money(d.allocatedCostMinor)} · {d.physicalMovementCount} physical movements
       </li>)}
      </ol>}
      {!!report.partialDocumentCostReview.blockers.length&&
       <p>Blocked: {report.partialDocumentCostReview.blockers.join(', ')}</p>}
      <p className="g17-fiscal-note">এটি কোনো refund payment, posted adjustment, independently verified
       settlement, Inventory Asset balance বা journal posting অনুমোদন নয়।</p>
     </details>}
    {report.partialDocumentMoneyReview&&report.partialDocumentMoneyReview.status!=='NOT_APPLICABLE'&&
     <details aria-label="partial document money source review">
      <summary>Partial Return — Document Credit and Recorded Refund (unsettled)</summary>
      <p>Per-document money evidence: {report.partialDocumentMoneyReview.status} ·
       Recorded credit: {money(report.partialDocumentMoneyReview.recordedCreditTotalMinor)} ·
       Recorded refund: {money(report.partialDocumentMoneyReview.recordedRefundTotalMinor)} ·
       Physical COGS restored candidate: {money(report.partialDocumentMoneyReview.physicalCostTotalMinor)} ·
       Credit less recorded refund: {money(report.partialDocumentMoneyReview.remainingCreditUnprovenMinor)}
      </p>
      {report.partialDocumentMoneyReview.documents.length>0&&<ol>
       {report.partialDocumentMoneyReview.documents.map(d=><li key={d.documentId}>
        Document {d.documentId.slice(0,8)} · {d.restockedPieces} restocked pieces ·
        Physical cost {money(d.physicalCostMinor)} ·
        Credit {money(d.recordedCreditMinor)} ·
        Recorded refund {money(d.recordedRefundMinor)} ·
        Difference {money(d.creditLessRecordedRefundMinor)}
        {d.refundMethod?' ('+d.refundMethod+' recorded)':''}
       </li>)}
      </ol>}
      {!!report.partialDocumentMoneyReview.blockers.length&&
       <p>Blocked: {report.partialDocumentMoneyReview.blockers.join(', ')}</p>}
      <p className="g17-fiscal-note">Credit ও refund কেবল সংরক্ষিত নথির হিসাব।
       Difference-কে due adjustment, independently settled refund, GL journal, বা
       reconciled Inventory Asset হিসেবে গণ্য করা যাবে না। Posting: OFF.</p>
     </details>}
    {report.partialAdjustmentReview&&report.partialAdjustmentReview.status!=='NOT_APPLICABLE'&&
     <details aria-label="partial Return unposted GL direction">
      <summary>Partial Return — Journal Direction (not posted)</summary>
      <p>Review: {report.partialAdjustmentReview.status} ·
       Inventory Asset DEBIT candidate {money(report.partialAdjustmentReview.physicalAssetDebitMinor)} ·
       COGS Expense CREDIT candidate {money(report.partialAdjustmentReview.cogsExpenseCreditMinor)}</p>
      <p>Recorded credit {money(report.partialAdjustmentReview.documentedCreditMinor)} ·
       Recorded refund (not settled) {money(report.partialAdjustmentReview.recordedRefundMinor)} ·
       Unproven remainder {money(report.partialAdjustmentReview.unprovenCreditRemainderMinor)}</p>
      {report.partialAdjustmentReview.lines.length>0&&<ol>
       {report.partialAdjustmentReview.lines.map(d=><li key={d.documentId}>
        Document {d.documentId.slice(0,8)} · Stock debit {money(d.inventoryAssetDebitMinor)} ·
        COGS credit {money(d.cogsExpenseCreditMinor)}
       </li>)}
      </ol>}
      {!!report.partialAdjustmentReview.blockers.length&&
       <p>Blocked: {report.partialAdjustmentReview.blockers.join(', ')}</p>}
      <p className="g17-fiscal-note">শুধু যাচাইয়ের নমুনা; Revenue/Tax split,
       Receivable offset, external settlement, account mapping, open period,
       stock ledger reconciliation ও source locks প্রমাণিত নয়। Posting: OFF.</p>
     </details>}
    {report.partialTaxReceivableReview&&report.partialTaxReceivableReview.status!=='NOT_APPLICABLE'&&
      <details aria-label="partial return tax and receivable review">
       <summary>Partial Return — Tax &amp; Remaining Due (read-only)</summary>
       <p>Financial source: {report.partialTaxReceivableReview.status} ·
        Original invoice {money(report.partialTaxReceivableReview.invoiceTotalMinor)} ·
        Original paid {money(report.partialTaxReceivableReview.invoicePaidMinor)}</p>
       <p>Recorded credit {money(report.partialTaxReceivableReview.documentCreditMinor)} ·
        Recorded refund (not settled) {money(report.partialTaxReceivableReview.recordedRefundMinor)}</p>
       <p>Remaining invoice {money(report.partialTaxReceivableReview.remainingRecordedInvoiceMinor)} ·
        Net recorded payment {money(report.partialTaxReceivableReview.remainingRecordedPaymentMinor)} ·
        Candidate remaining due {money(report.partialTaxReceivableReview.remainingRecordedDueMinor)}</p>
       <p>Original tax evidence: {report.partialTaxReceivableReview.taxStatus} ·
        Original tax {money(report.partialTaxReceivableReview.originalTaxMinor)}</p>
       {!!report.partialTaxReceivableReview.blockers.length&&
        <p>Blocked: {report.partialTaxReceivableReview.blockers.join(', ')}</p>}
       <p className="g17-fiscal-note">এটি কেবল original tax ও recorded credit থেকে সম্ভাব্য due হিসাব।
        Return-এর tax allocation, Accounts Receivable journal adjustment, independent
        Cash/Bank/Mobile settlement কিংবা GL reconciliation সম্পন্ন হয়েছে—এমন প্রমাণ নয়।
        Posting: OFF.</p>
      </details>}
     <p>Original Booked COGS: {money(report.originalBookedCogsMinor)}</p>
    <p>Candidate Return Cost: {money(report.sourceCostMinor)}</p>
    {report.costAllocations.length>0&&
     <details aria-label="cumulative return cost breakdown">
      <summary>Cost allocation — cumulative rounding ({report.costAllocations.length} events)</summary>
      <p className="g17-fiscal-note">Source review only. Historical SALE cost is allocated in UTC
       physical Return order; the final unit carries any residual paisa.
       No refund payout or journal posting is inferred.</p>
      <ol>
       {report.costAllocations.map(a=>
        <li key={a.returnMovementId}>
         Line {a.invoiceLineId.slice(0,8)} · {a.documentKind} ·
         Returned {a.returnedPieces} pieces · Cost {money(a.costMinor)} ·
         Cumulative {a.cumulativeReturnedPieces} pieces / {money(a.cumulativeRestoredCostMinor)} ·
         Remaining {a.remainingPieces} pieces / {money(a.remainingUnrestoredCostMinor)}
        </li>)}
      </ol>
     </details>}
    <p>COGS posting scope: {report.adjustmentScope} ·
     Immutable journal readback: {report.journalReadbackStatus}</p>
    {!!report.blockers.length&&<p>কারণ: {report.blockers.join(', ')}</p>}
    <p className="g17-fiscal-note">Financial Refund Reconciled: NO ·
     COGS Reversal Journal Receipt Matched: {report.postedReversalJournal?'YES (journal/audit only)':'NO'} ·
     Journal Receipt Digest Replayed: {report.journalReceiptDigestReplayed?'YES':'NO'} ·
     Inventory Asset Balance Reconciled: NO · Journal Posting: OFF</p>
   </div>}
  </details>
 </section>;
}
