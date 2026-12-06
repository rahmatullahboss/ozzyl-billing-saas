/** GL05Z: immutable journal readback classification only.
 * Does not assert physical stock, inventory asset position or external refund
 * settlement. A positive status is journal/audit receipt evidence only.
 */
export type ReturnJournalReadback={
 originalId:string|null;originalReceiptDigest:string|null;
 originalCostMinor:string|null;originalAuditCount:string;
 originalReceiptReplayed:boolean;
 reversalId:string|null;reversalSourceId:string|null;
 reversalReversesId:string|null;reversalSourceDigest:string|null;
 reversalReceiptDigest:string|null;reversalDebitMinor:string|null;
 reversalCreditMinor:string|null;reversalEffectiveDay:string|null;
 reversalAuditCount:string;reversalLineReplayed:boolean;
 reversalReceiptReplayed:boolean;refundMoneyJournalCount:string;
};
export type ReturnJournalStatus=
 'READBACK_UNAVAILABLE'|'ORIGINAL_NOT_BOOKED'|'NOT_POSTED'|
 'POSTED_JOURNAL_RECEIPT_MATCHED'|'SOURCE_CONFLICT';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[0-9a-f]{64}$/;
const whole=/^(0|[1-9][0-9]*)$/;
export function classifyReturnJournalReadback(
 invoiceId:string,e:ReturnJournalReadback|null|undefined,
 booked:{cogsJournalId:string|null;cogsDebitMinor:string|null;
  cogsCreditMinor:string|null;cogsSourceId:string|null;
  cogsSourceKind:string|null;cogsAuditCount:string|null}|null
):ReturnJournalStatus{
 if(!e)return 'READBACK_UNAVAILABLE';
 if(!e.originalId){
  return e.reversalId!==null||e.originalReceiptDigest!==null||
   e.originalCostMinor!==null||e.originalAuditCount!=='0'||
   e.originalReceiptReplayed!==false
   ?'SOURCE_CONFLICT':'ORIGINAL_NOT_BOOKED';
 }
 if(!uuid.test(invoiceId)||!uuid.test(e.originalId)||!hash.test(e.originalReceiptDigest??'')||
   !whole.test(e.originalCostMinor??'')||e.originalCostMinor==='0'||
   e.originalAuditCount!=='1'||e.originalReceiptReplayed!==true||
   !booked||booked.cogsJournalId!==e.originalId||
   booked.cogsDebitMinor!==e.originalCostMinor||
   booked.cogsCreditMinor!==e.originalCostMinor||
   booked.cogsAuditCount!=='1'||booked.cogsSourceKind!=='SALE_COGS_VERIFIED'||
   booked.cogsSourceId!==invoiceId||!whole.test(e.refundMoneyJournalCount))
  return 'SOURCE_CONFLICT';
 if(e.reversalId===null){
  return e.reversalSourceId===null&&e.reversalReversesId===null&&
   e.reversalSourceDigest===null&&e.reversalReceiptDigest===null&&
   e.reversalDebitMinor===null&&e.reversalCreditMinor===null&&
   e.reversalAuditCount==='0'&&e.reversalLineReplayed===false&&
   e.reversalReceiptReplayed===false?'NOT_POSTED':'SOURCE_CONFLICT';
 }
 if(!uuid.test(e.reversalId)||e.reversalSourceId!==e.originalId||
   e.reversalReversesId!==e.originalId||
   e.reversalSourceDigest!==e.originalReceiptDigest||
   !hash.test(e.reversalReceiptDigest??'')||
   e.reversalDebitMinor!==e.originalCostMinor||
   e.reversalCreditMinor!==e.originalCostMinor||
   e.reversalAuditCount!=='1'||
   e.reversalLineReplayed!==true||
   e.reversalReceiptReplayed!==true||
   e.refundMoneyJournalCount!=='1'||
   !e.reversalEffectiveDay||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(e.reversalEffectiveDay))
  return 'SOURCE_CONFLICT';
 return 'POSTED_JOURNAL_RECEIPT_MATCHED';
}
