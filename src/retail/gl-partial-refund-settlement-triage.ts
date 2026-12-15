/** GL05AT-RS — source-only partial refund payout readiness, NOT settlement.
 * Review is derived exclusively from the Owner's same repeatable-read
 * ReturnSource and GL05AI document money, never from payment-method labels
 * alone. A closed drawer is not independent bank/cash settlement or a GL entry.
 */
import type {ReturnSource} from './gl-return-cogs-source.js';
import type {PartialDocumentMoneyReview} from './gl-partial-return-document-money.js';

export type PartialRefundSettlementTriage={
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
const MAX=9007199254740991n,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count=(s:unknown):bigint|null=>typeof s==='string'&&
 /^(0|[1-9][0-9]{0,15})$/.test(s)&&BigInt(s)<=MAX?BigInt(s):null;
const common={
 mode:'GL05AT_RS_PARTIAL_REFUND_EVIDENCE_ONLY' as const,
 independentRefundSettlementVerified:false as const,
 cashExternalHandoverVerified:false as const,
 bankOrMobileStatementVerified:false as const,
 cashDrawerJournalPosted:false as const,canPostJournal:false as const
};
const blocked=(invoiceId:string,blockers:Iterable<string>,
 status:'NOT_APPLICABLE'|'BLOCKED'='BLOCKED'):PartialRefundSettlementTriage=>({
 ...common,status,invoiceId,recordedRefundMinor:null,cashRecordedMinor:null,
 cashPayoutMinor:null,manualBankRecordedMinor:null,manualMobileRecordedMinor:null,
 internalClosedShiftCount:null,blockers:[...blockers]
});
/** Positively matching a source is not authorization to move money.
 * The write-side settlement/journal engine must separately re-lock and
 * independently reconcile a provider or original cash handover receipt.
 */
export function assessPartialRefundSettlementTriage(
 source:ReturnSource,review:PartialDocumentMoneyReview
):PartialRefundSettlementTriage{
 if(!source||!uuid.test(source.invoiceId))
  return blocked(source?.invoiceId??'', ['INVALID_INVOICE_SCOPE']);
 const coverage=source.coverage;
 if(coverage?.partialDocuments==='0'&&review?.status==='NOT_APPLICABLE')
  return blocked(source.invoiceId,[],'NOT_APPLICABLE');
 if(source.invoiceFound!==true||source.invoiceTrackedOrder!==true||
  !review||review.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||
  review.mode!=='PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY'||
  review.originalTrackedPairMatched!==true||
  review.independentRefundSettlementVerified!==false||
  review.receivableOffsetVerified!==false||
  review.sourceLockedJournalVerified!==false||
  review.canPostJournal!==false||
  !Array.isArray(review.blockers)||review.blockers.length>0||
  !Array.isArray(review.documents)||review.documents.length<1||
  review.documents.length>50)
  return blocked(source.invoiceId,['PARTIAL_DOCUMENT_MONEY_UNVERIFIED']);
 const m=source.recordedRefundSource,c=source.recordedRefundChannels,
   payout=source.cashPayoutSource,shift=source.cashShiftCloseSource;
 if(!coverage||!m||!c||!payout||!shift)
  return blocked(source.invoiceId,['REFUND_CHANNEL_OR_SHIFT_SOURCE_MISSING']);
 const issues=new Set<string>();
 const partial=count(coverage.partialDocuments),full=count(coverage.fullDocuments),
  legacy=count(coverage.legacyPhysicalRefundDocuments),refCount=count(coverage.refundRecords);
 if(partial===null||partial!==BigInt(review.documents.length)||full!==0n||
   legacy!==0n||refCount===null||refCount>500n)
  issues.add('MIXED_OR_UNBOUNDED_DOCUMENTS');
 const recorded=count(review.recordedRefundTotalMinor),
  credit=count(review.recordedCreditTotalMinor),
  globalRefund=count(m.recordedRefundMinor),documentRefund=count(m.documentRefundMinor),
  refTotal=count(m.recordedRefundCount),originalPaid=count(m.originalPaidMinor),
  collected=count(m.originalCollectedMinor),
  mismatch=count(m.partialRefundMismatchDocuments),
  fullMismatch=count(m.fullRefundMismatchDocuments);
 if(recorded===null||credit===null||credit<recorded||
   globalRefund!==recorded||documentRefund!==recorded||
   refTotal!==refCount||mismatch!==0n||fullMismatch!==0n||
   originalPaid===null||collected!==originalPaid||recorded>originalPaid||
   count(m.standaloneLegacyRefundMinor)!==0n)
  issues.add('RECORDED_DOCUMENT_MONEY_PARITY_FAILED');
 const cashN=count(c.cashCount),cashValue=count(c.cashMinor),
  bankN=count(c.manualBankCount),bankValue=count(c.manualBankMinor),
  mobileN=count(c.manualMobileCount),mobileValue=count(c.manualMobileMinor),
  exchangeN=count(c.exchangeCreditCount),exchangeValue=count(c.exchangeCreditMinor);
 if([cashN,cashValue,bankN,bankValue,mobileN,mobileValue,
    exchangeN,exchangeValue].some(v=>v===null)||
   cashN!+bankN!+mobileN!+exchangeN! !==refCount||
   cashValue!+bankValue!+mobileValue!+exchangeValue! !==recorded||
   exchangeN!==0n||exchangeValue!==0n)
  issues.add('CHANNEL_TOTAL_OR_UNSUPPORTED_EXCHANGE');
 const payCount=count(payout.internalPayoutRecords),paidValue=count(payout.internalPayoutMinor),
  cashRows=count(payout.cashRefundRecords),cashRowsAmount=count(payout.cashRefundRecordedMinor),
  only=count(payout.cashRecordedOnlyRecords),invalid=count(payout.invalidInternalPayoutRecords);
 if([payCount,paidValue,cashRows,cashRowsAmount,only,invalid].some(v=>v===null)||
   cashRows!==cashN||cashRowsAmount!==cashValue||payCount!>cashRows!||
   paidValue!>cashValue!||only!==cashRows!-payCount!||invalid!==0n)
  issues.add('CASH_PAYOUT_RECEIPT_PARITY_FAILED');
 const shiftTotal=count(shift.payoutShiftCount),closed=count(shift.closedMatchedShiftCount),
  open=count(shift.openShiftCount),bad=count(shift.invalidShiftCount);
 if([shiftTotal,closed,open,bad].some(v=>v===null)||
  shiftTotal!>payCount!||shiftTotal!==closed!+open!+bad!||
  bad!>0n|| (payCount!>0n&&shiftTotal===0n))
  issues.add('CASH_SHIFT_COUNT_OR_VARIANCE_UNVERIFIED');
 const seen=new Set<string>();
 const methodCounts={CASH:0n,MANUAL_BANK:0n,MANUAL_MOBILE:0n};
 const methodAmounts={CASH:0n,MANUAL_BANK:0n,MANUAL_MOBILE:0n};
 let sumRefund=0n,sumCredit=0n;
 for(const d of review.documents){
  if(!d||!uuid.test(d.documentId)||seen.has(d.documentId)){
   issues.add('DUPLICATE_OR_MALFORMED_DOCUMENT');continue;
  }
  seen.add(d.documentId);
  const f=count(d.recordedRefundMinor),x=count(d.recordedCreditMinor),
   diff=count(d.creditLessRecordedRefundMinor);
  if(f===null||x===null||diff===null||f>x||diff!==x-f||
   (f===0n)!==(d.refundMethod===null)||
   (f===0n)!==(d.refundRecordId===null)||
   (f>0n&&!['CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(d.refundMethod??''))){
   issues.add('DOCUMENT_REFUND_METHOD_OR_AMOUNT_UNVERIFIED');continue;
  }
  sumRefund+=f;sumCredit+=x;
  if(sumRefund>MAX||sumCredit>MAX)issues.add('REFUND_TOTAL_OVERFLOW');
  if(f>0n){
   const method=d.refundMethod as keyof typeof methodCounts;
   methodCounts[method]++;methodAmounts[method]+=f;
  }
 }
 if(sumRefund!==recorded||sumCredit!==credit||
   methodCounts.CASH!==cashN||methodAmounts.CASH!==cashValue||
   methodCounts.MANUAL_BANK!==bankN||methodAmounts.MANUAL_BANK!==bankValue||
   methodCounts.MANUAL_MOBILE!==mobileN||methodAmounts.MANUAL_MOBILE!==mobileValue)
  issues.add('DOCUMENT_TO_CHANNEL_MISMATCH');
 if(issues.size)return blocked(source.invoiceId,issues);
 const payload={...common,invoiceId:source.invoiceId,
  recordedRefundMinor:recorded!.toString(),cashRecordedMinor:cashValue!.toString(),
  cashPayoutMinor:paidValue!.toString(),
  manualBankRecordedMinor:bankValue!.toString(),
  manualMobileRecordedMinor:mobileValue!.toString(),
  internalClosedShiftCount:closed!.toString(),blockers:[] as readonly string[]};
 if(recorded===0n)return {...payload,status:'NO_RECORDED_REFUND'};
 const haveManual=bankValue!>0n||mobileValue!>0n;
 // No positive source permits an independent settlement claim.
 if(cashValue!>0n&&(only!>0n||paidValue!==cashValue))
  return {...payload,status:'CASH_PAYOUT_RECORD_MISSING'};
 if(cashValue!>0n&&open!>0n)return {...payload,status:'CASH_SHIFT_OPEN'};
 if(haveManual&&cashValue!>0n)return {...payload,status:'MIXED_CHANNELS_UNVERIFIED'};
 if(haveManual)return {...payload,status:'MANUAL_NONCASH_UNVERIFIED'};
 return {...payload,status:'INTERNAL_CASH_EVIDENCE_UNSETTLED'};
}
