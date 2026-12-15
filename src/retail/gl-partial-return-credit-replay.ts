/** GL05AT: replay canonical G16 partial-return line credits, without a GL writer.
 * Source must be a bounded, same-snapshot private Owner readback. A positive
 * check NEVER authorizes journal, tax allocation or cash/provider settlement.
 */
import type {GL05ASProofResult} from './gl-partial-original-tax-proof.js';
import type {PartialTaxReceivableReview} from './gl-partial-tax-receivable-review.js';
import type {PartialDocumentMoneyReview} from './gl-partial-return-document-money.js';

export type OriginalLineWitness={
 shopId:string;invoiceId:string;invoiceLineId:string;lineNo:string;
 quantity:string;grossMinor:string;
};
export type PartialDocumentWitness={
 shopId:string;invoiceId:string;documentId:string;recordedAt:string;
 creditMinor:string;refundMinor:string;recordedOnly:boolean;
};
export type PartialLineWitness={
 shopId:string;invoiceId:string;documentId:string;
 invoiceLineId:string;quantity:string;creditMinor:string;
};
export type ReturnCreditReplayInput={
 shopId:string;invoiceId:string;originalTax:GL05ASProofResult;
 due:PartialTaxReceivableReview;money:PartialDocumentMoneyReview;
 invoiceLines:readonly OriginalLineWitness[];
 documents:readonly PartialDocumentWitness[];
 partialLines:readonly PartialLineWitness[];
};
export type ReturnCreditReplayResult={
 mode:'GL05AT_RECORDED_RETURN_CREDIT_REPLAY_READONLY';
 status:'BLOCKED'|'ZERO_TAX_CREDIT_MATCHED_UNPOSTED'|'TAXED_RETURN_SPLIT_NOT_SUPPORTED';
 originalTaxMinor:string|null;documentedCreditMinor:string|null;
 provisionalRevenueReductionMinor:string|null;taxAllocationMinor:null;
 remainingRecordedDueMinor:string|null;
 independentRefundSettlementVerified:false;receivableJournalVerified:false;
 glPostingVerified:false;canPostJournal:false;
 blockers:readonly string[];
};
const MAX=9007199254740991n;
const BOUND_LINES=100,BOUND_DOCS=50,BOUND_RETURN_LINES=500,MAX_QTY=1000000000n;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const micro=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const money=(s:unknown):bigint|null=>typeof s==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(s)&&BigInt(s)<=MAX?BigInt(s):null;
const validTime=(t:unknown):t is string=>typeof t==='string'&&micro.test(t)&&
 Number.isFinite(Date.parse(t))&&new Date(t).toISOString().slice(0,19)===t.slice(0,19);
const base={mode:'GL05AT_RECORDED_RETURN_CREDIT_REPLAY_READONLY' as const,
 taxAllocationMinor:null,independentRefundSettlementVerified:false as const,
 receivableJournalVerified:false as const,glPostingVerified:false as const,
 canPostJournal:false as const};
const block=(issues:Iterable<string>):ReturnCreditReplayResult=>({
 ...base,status:'BLOCKED',originalTaxMinor:null,documentedCreditMinor:null,
 provisionalRevenueReductionMinor:null,remainingRecordedDueMinor:null,
 blockers:[...issues]
});
export function replayPartialReturnCredit(input:ReturnCreditReplayInput):ReturnCreditReplayResult{
 const issues=new Set<string>();
 if(!input||!uuid.test(input.shopId)||!uuid.test(input.invoiceId))
  return block(['INVALID_SHOP_OR_INVOICE_ID']);
 const {shopId,invoiceId,originalTax,due,money:documentMoney}=input;
 const p=originalTax?.financialSource;
 if(!p||originalTax.mode!=='GL05AS_PRIVATE_ORIGINAL_TAX_SOURCE_ONLY'||
  originalTax.status!=='MATCHED_NOT_ALLOCATED'||
  originalTax.shopId!==shopId||originalTax.invoiceId!==invoiceId||
  originalTax.blockers.length!==0||originalTax.canPostJournal!==false||
  originalTax.taxAllocationMinor!==null||originalTax.taxAdjustmentPosted!==false||
  originalTax.refundSettlementVerified!==false)
  return block(['PRIVATE_ORIGINAL_PROOF_REQUIRED']);
 const total=money(p.invoiceTotalMinor),paid=money(p.invoicePaidMinor);
 const gross=money(p.lineGrossMinor),discount=money(p.invoiceDiscountMinor);
 const originalTaxMinor=money(originalTax.originalTaxMinor);
 if(total===null||total<1n||paid===null||paid>total||gross===null||
  discount===null||discount>gross||originalTaxMinor===null||
  gross-discount+originalTaxMinor!==total||
  (p.taxSnapshotCount!=='0'&&p.taxSnapshotCount!=='1'))
  return block(['ORIGINAL_FINANCIAL_PROOF_MISMATCH']);
 if(p.taxSnapshotCount==='0'&&originalTaxMinor!==0n||
  p.taxSnapshotCount==='1'&&p.taxMinor!==originalTax.originalTaxMinor)
  return block(['ORIGINAL_TAX_PROOF_MISMATCH']);
 const docs=input.documents,lines=input.invoiceLines,returns=input.partialLines;
 if(!Array.isArray(docs)||docs.length<1||docs.length>BOUND_DOCS||
  !Array.isArray(lines)||lines.length<1||lines.length>BOUND_LINES||
  !Array.isArray(returns)||returns.length<1||returns.length>BOUND_RETURN_LINES||
  p.lineCount!==String(lines.length))
  return block(['BOUNDED_SOURCE_COVERAGE_REQUIRED']);
 const lineMap=new Map<string,{qty:bigint,net:bigint,returned:bigint}>();
 const ordered=[...lines].sort((a,b)=>{
  const n=money(a?.lineNo)??0n,m=money(b?.lineNo)??0n;
  return n<m?-1:n>m?1:String(a?.invoiceLineId).localeCompare(String(b?.invoiceLineId));
 });
 let totalGross=0n,allocated=0n;
 for(const l of ordered){
  const qty=money(l?.quantity),value=money(l?.grossMinor),seq=money(l?.lineNo);
  if(!l||l.shopId!==shopId||l.invoiceId!==invoiceId||!uuid.test(l.invoiceLineId)||
   lineMap.has(l.invoiceLineId)||qty===null||qty<1n||qty>MAX_QTY||
   value===null||value<1n||seq===null||seq>1000000n){
   issues.add('ORIGINAL_LINE_ID_QUANTITY_OR_ORDER_INVALID');continue;
  }
  totalGross+=value;
  if(totalGross>MAX)issues.add('ORIGINAL_GROSS_OVERFLOW');
  lineMap.set(l.invoiceLineId,{qty,net:0n,returned:0n});
 }
 if(lineMap.size!==lines.length||totalGross!==gross)
  issues.add('ORIGINAL_LINE_GROSS_PARITY_REQUIRED');
 if(issues.size)return block(issues);
 for(let i=0;i<ordered.length;i++){
  const l=ordered[i],slot=lineMap.get(l.invoiceLineId)!;
  const value=money(l.grossMinor)!;
  const net=i===ordered.length-1?total-allocated:(value*total)/gross;
  if(net<0n||allocated+net>total){
   issues.add('LINE_NET_ALLOCATION_INVALID');break;
  }
  slot.net=net;allocated+=net;
 }
 if(allocated!==total)issues.add('ORIGINAL_LINE_NET_TOTAL_MISMATCH');
 if(issues.size)return block(issues);
 if(!documentMoney||!Array.isArray(documentMoney.documents))
  return block(['DOCUMENT_MONEY_WITNESS_REQUIRED']);
 const orderedDocs=[...docs].sort((a,b)=>
  String(a?.recordedAt).localeCompare(String(b?.recordedAt))||
  String(a?.documentId).localeCompare(String(b?.documentId)));
 const validMoneyDocs=Array.isArray(documentMoney?.documents)&&
  documentMoney.documents.every(d=>!!d&&typeof d==='object'&&uuid.test(d.documentId));
 const docIds=new Set<string>(),moneyDocs=new Map(
  validMoneyDocs?documentMoney.documents.map(d=>[d.documentId,d] as const):[]);
 if(documentMoney?.mode!=='PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY'||
  documentMoney?.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||
  documentMoney.blockers.length!==0||documentMoney.canPostJournal!==false||
  documentMoney.originalTrackedPairMatched!==true||
  documentMoney.independentRefundSettlementVerified!==false||
  documentMoney.receivableOffsetVerified!==false||
  documentMoney.inventoryAssetReconciled!==false||
  documentMoney.sourceLockedJournalVerified!==false||
  !validMoneyDocs||moneyDocs.size!==docs.length||
  documentMoney.documents.length!==docs.length)
  issues.add('DOCUMENT_MONEY_WITNESS_REQUIRED');
 const returnMap=new Map<string,PartialLineWitness[]>();
 for(const row of returns){
  if(!row||row.shopId!==shopId||row.invoiceId!==invoiceId||
   !uuid.test(row.documentId)||!uuid.test(row.invoiceLineId)||
   !lineMap.has(row.invoiceLineId)||money(row.quantity)===null||
   money(row.quantity)!<=0n||money(row.creditMinor)===null){
   issues.add('PARTIAL_LINE_SOURCE_INVALID');continue;
  }
  const rows=returnMap.get(row.documentId)??[];
  rows.push(row);returnMap.set(row.documentId,rows);
 }
 let cumulativeCredit=0n,cumulativeRefund=0n;
 for(const d of orderedDocs){
  const header=d?moneyDocs.get(d.documentId):undefined,c=money(d?.creditMinor),r=money(d?.refundMinor);
  if(!d||d.shopId!==shopId||d.invoiceId!==invoiceId||!uuid.test(d.documentId)||
   docIds.has(d.documentId)||!validTime(d.recordedAt)||d.recordedOnly!==true||
   c===null||c<=0n||r===null||r>c||!header||
   header.recordedCreditMinor!==d.creditMinor||
   header.recordedRefundMinor!==d.refundMinor||
   header.creditLessRecordedRefundMinor!==(c-r).toString()){
   issues.add('PARTIAL_HEADER_OR_MONEY_MISMATCH');continue;
  }
  docIds.add(d.documentId);
  const documentLines=returnMap.get(d.documentId)??[];
  if(documentLines.length<1||documentLines.length>50){
   issues.add('DOCUMENT_LINE_COUNT_INVALID');continue;
  }
  const usedLineIds=new Set<string>();let documentCredit=0n;
  for(const row of documentLines){
   const source=row?lineMap.get(row.invoiceLineId):undefined,
    qty=money(row?.quantity),credit=money(row?.creditMinor);
   if(!row||!source||qty===null||credit===null||usedLineIds.has(row.invoiceLineId)||
     source.returned+qty>source.qty){
    issues.add('RETURN_QUANTITY_OR_DUPLICATE_LINE_INVALID');continue;
   }
   usedLineIds.add(row.invoiceLineId);
   const nextQty=source.returned+qty;
   const expected=(source.net*nextQty)/source.qty-(source.net*source.returned)/source.qty;
   if(credit!==expected){
    issues.add('CANONICAL_CUMULATIVE_LINE_CREDIT_MISMATCH');continue;
   }
   source.returned=nextQty;
   documentCredit+=credit;
  }
  if(documentCredit!==c)issues.add('DOCUMENT_CREDIT_SUM_MISMATCH');
  cumulativeCredit+=c;cumulativeRefund+=r;
  if(cumulativeCredit>MAX||cumulativeRefund>MAX)issues.add('CUMULATIVE_MONEY_OVERFLOW');
 }
 if(returnMap.size!==docIds.size||[...returnMap.keys()].some(id=>!docIds.has(id))||
    docIds.size!==docs.length||cumulativeCredit>total||
    cumulativeRefund>paid||
    cumulativeCredit!==money(documentMoney.recordedCreditTotalMinor)||
    cumulativeRefund!==money(documentMoney.recordedRefundTotalMinor))
  issues.add('ALL_DOCUMENTS_OR_TOTALS_UNRECONCILED');
 const remainingInvoice=total-cumulativeCredit,remainingPayment=paid-cumulativeRefund;
 const remainingDue=remainingInvoice-remainingPayment;
 if(remainingDue<0n||
  !due||due.status!=='RECORDED_DUE_CANDIDATE_UNPOSTED'||
  due.mode!=='GL05AN_RECORDED_TAX_AR_CANDIDATE_NOT_POSTED'||
  due.blockers.length!==0||due.canPostJournal!==false||
  due.taxAllocationMinor!==null||
  due.independentRefundSettlementVerified!==false||
  due.receivableJournalVerified!==false||due.taxAdjustmentPosted!==false||
  due.invoiceTotalMinor!==total.toString()||due.invoicePaidMinor!==paid.toString()||
  due.documentCreditMinor!==cumulativeCredit.toString()||
  due.recordedRefundMinor!==cumulativeRefund.toString()||
  due.remainingRecordedInvoiceMinor!==remainingInvoice.toString()||
  due.remainingRecordedPaymentMinor!==remainingPayment.toString()||
  due.remainingRecordedDueMinor!==remainingDue.toString())
  issues.add('GL05AN_RECORDED_DUE_PARITY_REQUIRED');
 if(issues.size)return block(issues);
 if(originalTaxMinor!==0n)return {
  ...base,status:'TAXED_RETURN_SPLIT_NOT_SUPPORTED',
  originalTaxMinor:originalTaxMinor.toString(),documentedCreditMinor:cumulativeCredit.toString(),
  provisionalRevenueReductionMinor:null,remainingRecordedDueMinor:remainingDue.toString(),
  blockers:['G16_TAXED_RETURN_LINE_SPLIT_UNSUPPORTED']
 };
 return {
  ...base,status:'ZERO_TAX_CREDIT_MATCHED_UNPOSTED',
  originalTaxMinor:'0',documentedCreditMinor:cumulativeCredit.toString(),
  provisionalRevenueReductionMinor:cumulativeCredit.toString(),
  remainingRecordedDueMinor:remainingDue.toString(),blockers:[]
 };
}
