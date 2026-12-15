/** GL05AN — Owner Return review of recorded due after document credits.
 * Strictly read-only. A recorded refund is NOT independently settled.
 * Do not promote the candidate due, source tax snapshot or split to a GL/AR writer.
 */
import type {ReturnSource} from './gl-return-cogs-source.js';
import type {PartialDocumentMoneyReview} from './gl-partial-return-document-money.js';
import type {PartialAdjustmentReview} from './gl-partial-return-adjustment-review.js';

export type InvoiceFinancialSource={
 invoiceTotalMinor:string;invoicePaidMinor:string;invoiceDiscountMinor:string;
 lineGrossMinor:string;lineCount:string;
 taxSnapshotCount:string|null;taxSubtotalMinor:string|null;
 taxMinor:string|null;taxTotalMinor:string|null;
 taxRateBps:string|null;taxPolicyVersion:string|null;
 taxCalculationMode:string|null;
};
export type PartialTaxReceivableReview={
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
const base={
 mode:'GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED' as const,
 taxAllocationMinor:null,receivableJournalVerified:false as const,
 independentRefundSettlementVerified:false as const,
 taxAdjustmentPosted:false as const,canPostJournal:false as const
};
const MAX=9007199254740991n;
const minor=/^(0|[1-9][0-9]{0,15})$/;
const numeric=(v:unknown):bigint|null=>
 typeof v==='string'&&minor.test(v)&&BigInt(v)<=MAX?BigInt(v):null;
const empty=(status:'BLOCKED'|'NOT_APPLICABLE',issues:Iterable<string>):PartialTaxReceivableReview=>({
 ...base,status,taxStatus:'UNVERIFIED',invoiceTotalMinor:null,invoicePaidMinor:null,
 documentCreditMinor:null,recordedRefundMinor:null,
 remainingRecordedInvoiceMinor:null,remainingRecordedPaymentMinor:null,
 remainingRecordedDueMinor:null,originalTaxMinor:null,blockers:[...issues]
});
export function assessPartialTaxReceivableReview(
 source:ReturnSource, money:PartialDocumentMoneyReview,
 adjustment:PartialAdjustmentReview
):PartialTaxReceivableReview{
 if(money.status==='NOT_APPLICABLE'&&adjustment.status==='NOT_APPLICABLE')
  return empty('NOT_APPLICABLE',[]);
 const issues=new Set<string>();
 const financial=source.invoiceFinancialSource;
 if(!source.invoiceFound||source.invoiceTrackedOrder!==true||!financial)
  issues.add('ORIGINAL_INVOICE_FINANCIAL_SOURCE_REQUIRED');
 if(money.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||money.blockers.length||
   adjustment.status!=='DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED'||adjustment.blockers.length||
   money.canPostJournal!==false||adjustment.canPostJournal!==false)
  issues.add('PARTIAL_RETURN_DOCUMENT_PARITY_REQUIRED');
 const total=numeric(financial?.invoiceTotalMinor),paid=numeric(financial?.invoicePaidMinor);
 const discount=numeric(financial?.invoiceDiscountMinor),gross=numeric(financial?.lineGrossMinor);
 const lineCount=numeric(financial?.lineCount),snapshotCount=numeric(financial?.taxSnapshotCount);
 const credit=numeric(money.recordedCreditTotalMinor);
 const refund=numeric(money.recordedRefundTotalMinor);
 const collected=numeric(source.recordedRefundSource?.originalCollectedMinor);
 if(total===null||total===0n||paid===null||paid>total||
  discount===null||gross===null||discount>gross||
  lineCount===null||lineCount<1n||lineCount>1000n||(snapshotCount!==null&&snapshotCount>1n)||
  collected!==paid||source.recordedRefundSource?.originalInvoiceTotalMinor!==financial?.invoiceTotalMinor||
  source.recordedRefundSource?.originalPaidMinor!==financial?.invoicePaidMinor)
  issues.add('ORIGINAL_INVOICE_PAYMENT_OR_LINE_MISMATCH');
 if(credit===null||refund===null||credit<=0n||credit>total!||refund>paid!||
  refund>credit||adjustment.documentedCreditMinor!==money.recordedCreditTotalMinor||
  adjustment.recordedRefundMinor!==money.recordedRefundTotalMinor||
  source.recordedRefundSource?.documentCreditMinor!==money.recordedCreditTotalMinor||
  source.recordedRefundSource?.recordedRefundMinor!==money.recordedRefundTotalMinor)
  issues.add('RETURN_CREDIT_REFUND_TOTAL_MISMATCH');
 const remainder=total!==null&&credit!==null?total-credit:null;
 const received=paid!==null&&refund!==null?paid-refund:null;
 const due=remainder!==null&&received!==null?remainder-received:null;
 if(remainder===null||received===null||due===null||
   remainder<0n||received<0n||due<0n||
   remainder>MAX||received>MAX||due>MAX)
  issues.add('NEGATIVE_OR_OVERFLOWED_RECEIVABLE');
 let taxStatus:PartialTaxReceivableReview['taxStatus']='UNVERIFIED',taxOriginal:bigint|null=null;
 if(snapshotCount===null){
  if(gross===null||discount===null||total===null||gross-discount>total)
   issues.add('ORIGINAL_TAX_DIFF_UNVERIFIED');
  else taxStatus='SOURCE_REQUIRES_PRIVILEGED_READBACK';
 }else if(snapshotCount===0n){
  if(gross!==null&&discount!==null&&total!==null&&gross-discount===total)
   taxStatus='SNAPSHOT_ABSENT';
  else issues.add('MISSING_TAX_SNAPSHOT_WITH_UNKNOWN_ORIGINAL_TAX');
 }else if(snapshotCount===1n){
  const subtotal=numeric(financial?.taxSubtotalMinor),tax=numeric(financial?.taxMinor);
  const taxTotal=numeric(financial?.taxTotalMinor),policy=numeric(financial?.taxPolicyVersion);
  const rate=numeric(financial?.taxRateBps);
  if(subtotal===null||tax===null||taxTotal===null||policy===null||rate===null||
     rate>10000n||financial?.taxCalculationMode!=='EXCLUSIVE'||
     gross===null||discount===null||total===null||
     gross-discount!==subtotal||subtotal+tax!==total||
     taxTotal!==total||tax!==(subtotal*rate+5000n)/10000n)
   issues.add('ORIGINAL_TAX_SNAPSHOT_MISMATCH');
  else{
   taxOriginal=tax;
   taxStatus=tax===0n?'ZERO_TAX_ORIGINAL_MATCHED':'ORIGINAL_TAX_MATCHED_SPLIT_UNALLOCATED';
  }
 }else issues.add('TAX_SNAPSHOT_CARDINALITY_UNVERIFIED');
 if(issues.size)return empty('BLOCKED',issues);
 return {...base,status:'RECORDED_DUE_CANDIDATE_UNPOSTED',taxStatus,
  invoiceTotalMinor:total!.toString(),invoicePaidMinor:paid!.toString(),
  documentCreditMinor:credit!.toString(),recordedRefundMinor:refund!.toString(),
  remainingRecordedInvoiceMinor:remainder!.toString(),
  remainingRecordedPaymentMinor:received!.toString(),
  remainingRecordedDueMinor:due!.toString(),
  originalTaxMinor:taxOriginal?.toString()??null,blockers:[]};
}
