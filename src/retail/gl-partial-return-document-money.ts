/** GL05AI — cross-check physical Partial Return COGS with its immutable
 * document credit and recorded refund. Read-only, never a payment, due offset,
 * journal, external settlement, Inventory Asset or posting authorization.
 *
 * Source snapshots must be read in the Owner's same repeatable-read transaction.
 * A future journal writer MUST independently replay source and RLS under locks.
 */
import type {ReturnSource} from './gl-return-cogs-source.js';
import type {PartialDocumentCostReview} from './gl-partial-return-document-cost.js';

export type PartialDocumentMoneySourceRow={
 documentId:string;creditMinor:string;refundMinor:string;
 documentRecordedAt:string;documentRecordedOnly:boolean;
 lineCreditMinor:string;lineCount:string;restockedLineCount:string;
 restockedPieces:string;
 refundRecordId:string|null;refundRecordInvoiceId:string|null;
 recordedRefundMinor:string|null;refundRecordedAt:string|null;
 refundMethod:string|null;refundRecordedOnly:boolean|null;
};
export type PartialDocumentMoneyItem={
 documentId:string;physicalCostMinor:string;restockedPieces:string;
 recordedCreditMinor:string;recordedRefundMinor:string;
 creditLessRecordedRefundMinor:string;refundRecordId:string|null;
 refundMethod:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'|null;
};
export type PartialDocumentMoneyReview={
 mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY';
 status:'NOT_APPLICABLE'|'BLOCKED'|'DOCUMENT_SOURCE_MATCHED_UNSETTLED';
 originalTrackedPairMatched:boolean;
 independentRefundSettlementVerified:false;
 receivableOffsetVerified:false;
 inventoryAssetReconciled:false;
 sourceLockedJournalVerified:false;
 canPostJournal:false;
 documents:readonly PartialDocumentMoneyItem[];
 recordedCreditTotalMinor:string|null;
 recordedRefundTotalMinor:string|null;
 physicalCostTotalMinor:string|null;
 remainingCreditUnprovenMinor:string|null;
 blockers:readonly string[];
};
const MAX=9007199254740991n,BOUND=500;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const minor=/^(0|[1-9][0-9]*)$/;
const stamp=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/;
const n=(v:unknown):bigint|null=>{
 if(typeof v!=='string'||!minor.test(v))return null;
 const a=BigInt(v);return a<=MAX?a:null;
};
const validTime=(x:unknown):x is string=>
 typeof x==='string'&&stamp.test(x)&&Number.isFinite(Date.parse(x))&&
 new Date(x).toISOString().slice(0,19)===x.slice(0,19);
const base={
 mode:'PARTIAL_DOCUMENT_MONEY_SOURCE_PARITY_READONLY' as const,
 independentRefundSettlementVerified:false as const,
 receivableOffsetVerified:false as const,
 inventoryAssetReconciled:false as const,
 sourceLockedJournalVerified:false as const,canPostJournal:false as const
};
const blocked=(status:'NOT_APPLICABLE'|'BLOCKED',errors:Iterable<string>):PartialDocumentMoneyReview=>({
 ...base,status,originalTrackedPairMatched:false,
 documents:[],recordedCreditTotalMinor:null,recordedRefundTotalMinor:null,
 physicalCostTotalMinor:null,remainingCreditUnprovenMinor:null,blockers:[...errors]
});
export function assessPartialDocumentMoneyReview(
 source:ReturnSource,
 physical:PartialDocumentCostReview,
 rows:readonly PartialDocumentMoneySourceRow[]|null,
 overflow:boolean
):PartialDocumentMoneyReview{
 const issues=new Set<string>();
 const count=n(source.coverage?.partialDocuments);
 if(count===0n&&physical.status==='NOT_APPLICABLE'&&rows?.length===0&&!overflow)
  return blocked('NOT_APPLICABLE',[]);
 if(source.invoiceTrackedOrder!==true||!source.invoiceFound)
  issues.add('TRACKED_INVOICE_SOURCE_REQUIRED');
 if(physical.status!=='PHYSICAL_COST_CANDIDATE_UNCERTIFIED'||
    physical.blockers.length||physical.canPostJournal!==false)
  issues.add('PHYSICAL_DOCUMENT_COST_NOT_PROVEN');
 if(source.trackedJournal?.status!=='PAIRED_POSTED_RECEIPTS_MATCHED'||
    source.trackedJournal.blockers.length!==0||
    source.trackedJournal.postedOriginalCogsMinor!==physical.originalBookedCogsMinor)
  issues.add('ORIGINAL_TRACKED_INVOICE_COGS_PAIR_REQUIRED');
 if(count===null||count<1n||count>BigInt(BOUND)||!rows||
    rows.length!==Number(count)||overflow||rows.length>BOUND)
  issues.add('PARTIAL_MONEY_DOCUMENT_SCAN_INCOMPLETE');
 if(n(source.coverage?.fullDocuments)!==0n||
    n(source.coverage?.legacyPhysicalRefundDocuments)!==0n||
    n(source.coverage?.nonRestockReceivedLines)!==0n||
    n(source.coverage?.undeliveredPartialLines)!==0n||
    n(source.coverage?.fullWithoutRestockLines)!==0n)
  issues.add('MIXED_OR_UNRESTOCKED_RETURN_SOURCE');
 const header=source.recordedRefundSource;
 const channels=source.recordedRefundChannels;
 if(!header||!channels||n(header.standaloneLegacyRefundMinor)!==0n||
    n(header.partialRefundMismatchDocuments)!==0n||
    n(header.fullRefundMismatchDocuments)!==0n)
  issues.add('MONEY_SOURCE_GLOBAL_PARITY_MISSING');
 const costById=new Map(physical.documents.map(d=>[d.documentId,d]));
 if(costById.size!==physical.documents.length||
  BigInt(costById.size)!==count)issues.add('PHYSICAL_DOCUMENT_IDS_INCOMPLETE');
 const seen=new Set<string>(),refundIds=new Set<string>();
 let cost=0n,credit=0n,refunded=0n,refunds=0n,lines=0n;
 const methodCount={CASH:0n,MANUAL_BANK:0n,MANUAL_MOBILE:0n};
 const methodMinor={CASH:0n,MANUAL_BANK:0n,MANUAL_MOBILE:0n};
 const items:PartialDocumentMoneyItem[]=[];
 for(const r of rows??[]){
  const ref=costById.get(r.documentId);
  if(!uuid.test(r.documentId)||seen.has(r.documentId)||!ref){
   issues.add('RETURN_DOCUMENT_ID_DUPLICATE_OR_UNMATCHED');continue;
  }
  seen.add(r.documentId);
  const c=n(r.creditMinor),f=n(r.refundMinor),lineCredit=n(r.lineCreditMinor),
   lineCount=n(r.lineCount),verifiedLines=n(r.restockedLineCount),
   pieces=n(r.restockedPieces),physicalCost=n(ref.allocatedCostMinor),
   physicalPieces=n(ref.restockedPieces),physicalLines=n(ref.physicalMovementCount);
  if(!validTime(r.documentRecordedAt)||r.documentRecordedOnly!==true||
   c===null||c===0n||f===null||f>c||lineCredit!==c||
   lineCount===null||lineCount<1n||lineCount!==verifiedLines||
   lineCount!==physicalLines||pieces===null||pieces<1n||
   pieces!==physicalPieces||physicalCost===null||physicalCost<1n){
   issues.add('RETURN_DOCUMENT_CREDIT_OR_PHYSICAL_LINE_MISMATCH');continue;
  }
  let method:PartialDocumentMoneyItem['refundMethod']=null,recorded=0n;
  if(f===0n){
   if(r.refundRecordId!==null||r.refundRecordInvoiceId!==null||
      r.recordedRefundMinor!==null||r.refundRecordedAt!==null||
      r.refundMethod!==null||r.refundRecordedOnly!==null)
    issues.add('ZERO_REFUND_HAS_UNEXPECTED_RECORD');
  }else{
   const value=n(r.recordedRefundMinor);
   if(!r.refundRecordId||!uuid.test(r.refundRecordId)||
      refundIds.has(r.refundRecordId)||r.refundRecordInvoiceId!==source.invoiceId||
      value!==f||r.refundRecordedOnly!==true||
      !validTime(r.refundRecordedAt)||r.refundRecordedAt<r.documentRecordedAt||
      !['CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(r.refundMethod??'')){
    issues.add('RECORDED_REFUND_ID_AMOUNT_OR_METHOD_MISMATCH');continue;
   }
   refundIds.add(r.refundRecordId);
   method=r.refundMethod as 'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE';
   recorded=value!;
   methodCount[method]++;methodMinor[method]+=recorded;refunds++;
  }
  cost+=physicalCost;credit+=c;refunded+=recorded;lines+=lineCount;
  if([cost,credit,refunded,lines].some(v=>v>MAX))
   issues.add('PARTIAL_DOCUMENT_TOTAL_OVERFLOW');
  items.push({documentId:r.documentId,physicalCostMinor:physicalCost.toString(),
   restockedPieces:pieces.toString(),recordedCreditMinor:c.toString(),
   recordedRefundMinor:recorded.toString(),
   creditLessRecordedRefundMinor:(c-recorded).toString(),
   refundRecordId:r.refundRecordId,refundMethod:method});
 }
 if(items.length!==(rows?.length??0)||seen.size!==costById.size)
  issues.add('DOCUMENT_MONEY_SOURCE_COVERAGE_UNVERIFIED');
 if(cost!==n(physical.provisionalRestoredCostMinor))
  issues.add('RETURN_COST_DOCUMENT_SUM_MISMATCH');
 if(credit!==n(header?.documentCreditMinor)||
    refunded!==n(header?.recordedRefundMinor)||
    refunded!==n(header?.documentRefundMinor)||
    refunds!==n(header?.recordedRefundCount)||
    refunds!==n(source.coverage?.refundRecords))
  issues.add('DOCUMENT_MONEY_INVOICE_TOTAL_MISMATCH');
 if(methodCount.CASH!==n(channels?.cashCount)||
    methodCount.MANUAL_BANK!==n(channels?.manualBankCount)||
    methodCount.MANUAL_MOBILE!==n(channels?.manualMobileCount)||
    n(channels?.exchangeCreditCount)!==0n||
    methodMinor.CASH!==n(channels?.cashMinor)||
    methodMinor.MANUAL_BANK!==n(channels?.manualBankMinor)||
    methodMinor.MANUAL_MOBILE!==n(channels?.manualMobileMinor)||
    n(channels?.exchangeCreditMinor)!==0n)
  issues.add('REFUND_CHANNELS_DOCUMENT_SUM_MISMATCH');
 if(issues.size)return blocked('BLOCKED',issues);
 return {...base,status:'DOCUMENT_SOURCE_MATCHED_UNSETTLED',
  originalTrackedPairMatched:true,
  documents:items.sort((a,b)=>a.documentId.localeCompare(b.documentId)),
  recordedCreditTotalMinor:credit.toString(),
  recordedRefundTotalMinor:refunded.toString(),
  physicalCostTotalMinor:cost.toString(),
  remainingCreditUnprovenMinor:(credit-refunded).toString(),blockers:[]};
}
