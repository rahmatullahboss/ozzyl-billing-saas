/** GL05AK — read-only, NON-EXECUTABLE Partial Return GL direction.
 * This is not source locking, account mapping, tax allocation, independent
 * settlement, open-period approval or a posting grant.
 * The future writer MUST replay original/return evidence inside one locked DB tx.
 */
import type {ReturnSource} from './gl-return-cogs-source.js';
import type {PartialDocumentCostReview} from './gl-partial-return-document-cost.js';
import type {PartialDocumentMoneyReview} from './gl-partial-return-document-money.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH=/^[a-f0-9]{64}$/;
const MINOR=/^(0|[1-9][0-9]{0,15})$/;
const MAX=9007199254740991n,BOUND=500;
const minor=(value:unknown):bigint|null=>{
 if(typeof value!=='string'||!MINOR.test(value))return null;
 const n=BigInt(value);return n<=MAX?n:null;
};
export type PartialAdjustmentLine={
 documentId:string;restockedPieces:string;
 inventoryAssetDebitMinor:string;cogsExpenseCreditMinor:string;
 documentedCreditMinor:string;recordedRefundMinor:string;
 creditLessRecordedRefundMinor:string;
};
export type PartialAdjustmentReview={
 mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED';
 status:'NOT_APPLICABLE'|'BLOCKED'|'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED';
 invoiceId:string;originalBookedCogsMinor:string|null;
 physicalAssetDebitMinor:string|null;cogsExpenseCreditMinor:string|null;
 documentedCreditMinor:string|null;recordedRefundMinor:string|null;
 unprovenCreditRemainderMinor:string|null;
 lines:readonly PartialAdjustmentLine[];blockers:readonly string[];
 independentSettlementVerified:false;receivableAndTaxSplitVerified:false;
 chartAccountMappingVerified:false;accountingPeriodOpenVerified:false;
 inventoryAssetReconciled:false;originalAndReturnSourceLocked:false;
 canPostJournal:false;
};
const safe={
 mode:'GL05AK_PARTIAL_RETURN_JOURNAL_DIRECTION_UNPOSTED' as const,
 independentSettlementVerified:false as const,receivableAndTaxSplitVerified:false as const,
 chartAccountMappingVerified:false as const,accountingPeriodOpenVerified:false as const,
 inventoryAssetReconciled:false as const,originalAndReturnSourceLocked:false as const,
 canPostJournal:false as const
};
const blocked=(invoiceId:string,status:'BLOCKED'|'NOT_APPLICABLE',reasons:Iterable<string>):PartialAdjustmentReview=>({
 ...safe,status,invoiceId,originalBookedCogsMinor:null,
 physicalAssetDebitMinor:null,cogsExpenseCreditMinor:null,
 documentedCreditMinor:null,recordedRefundMinor:null,
 unprovenCreditRemainderMinor:null,lines:[],blockers:[...reasons]
});
export function assessPartialAdjustmentReview(
 source:ReturnSource,physical:PartialDocumentCostReview,money:PartialDocumentMoneyReview
):PartialAdjustmentReview{
 const problems=new Set<string>();
 const count=minor(source.coverage?.partialDocuments);
 if(count===0n&&physical.status==='NOT_APPLICABLE'&&money.status==='NOT_APPLICABLE')
  return blocked(source.invoiceId,'NOT_APPLICABLE',[]);
 if(!UUID.test(source.invoiceId)||!source.invoiceFound||source.invoiceTrackedOrder!==true)
  problems.add('TRACKED_INVOICE_UNVERIFIED');
 const pair=source.trackedJournal;
 if(!pair||pair.invoiceId!==source.invoiceId||
  pair.status!=='PAIRED_POSTED_RECEIPTS_MATCHED'||pair.blockers.length!==0||
  !HASH.test(pair.invoiceReceiptDigest??'')||!HASH.test(pair.cogsReceiptDigest??'')||
  pair.canPostJournal!==false)problems.add('PAIRED_ORIGINAL_RECEIPT_REQUIRED');
 if(physical.status!=='PHYSICAL_COST_CANDIDATE_UNCERTIFIED'||
  physical.blockers.length!==0||physical.canPostJournal!==false||
  physical.requiresNewLockedPostingEvidence!==true)
  problems.add('PHYSICAL_RETURN_COST_UNVERIFIED');
 if(money.status!=='DOCUMENT_SOURCE_MATCHED_UNSETTLED'||
  money.blockers.length!==0||money.canPostJournal!==false||
  money.originalTrackedPairMatched!==true||
  money.independentRefundSettlementVerified!==false||
  money.receivableOffsetVerified!==false||money.sourceLockedJournalVerified!==false)
  problems.add('DOCUMENT_MONEY_UNVERIFIED');
 if(count===null||count<1n||count>BigInt(BOUND)||
  physical.documents.length!==Number(count)||money.documents.length!==Number(count))
  problems.add('DOCUMENT_COUNT_OR_SCAN_UNVERIFIED');
 if(minor(source.coverage?.fullDocuments)!==0n||
  minor(source.coverage?.legacyPhysicalRefundDocuments)!==0n||
  minor(source.coverage?.nonRestockReceivedLines)!==0n||
  minor(source.coverage?.undeliveredPartialLines)!==0n||
  minor(source.coverage?.fullWithoutRestockLines)!==0n||
  source.salesOverflow||source.returnsOverflow)
  problems.add('MIXED_OR_OVERFLOWED_RETURN_SCOPE');
 const original=minor(pair?.postedOriginalCogsMinor);
 if(original===null||original<1n||original!==minor(physical.originalBookedCogsMinor))
  problems.add('BOOKED_ORIGINAL_COST_CEILING_UNVERIFIED');
 const byDocument=new Map(physical.documents.map(x=>[x.documentId,x]));
 if(byDocument.size!==physical.documents.length)problems.add('DUPLICATE_PHYSICAL_DOCUMENT');
 const used=new Set<string>(),lines:PartialAdjustmentLine[]=[];
 let restored=0n,credit=0n,refunded=0n,remainder=0n;
 for(const doc of money.documents){
  const cost=byDocument.get(doc.documentId);
  const c=minor(doc.physicalCostMinor),p=minor(doc.restockedPieces),
   x=minor(doc.recordedCreditMinor),f=minor(doc.recordedRefundMinor),
   r=minor(doc.creditLessRecordedRefundMinor);
  if(!UUID.test(doc.documentId)||used.has(doc.documentId)||!cost||
   c===null||c<1n||p===null||p<1n||x===null||x<1n||
   f===null||r===null||f>x||r!==x-f||
   c!==minor(cost.allocatedCostMinor)||p!==minor(cost.restockedPieces)||
   minor(cost.physicalMovementCount)===null||
   minor(cost.physicalMovementCount)!<1n){
   problems.add('PER_DOCUMENT_COST_CREDIT_MISMATCH');continue;
  }
  used.add(doc.documentId);
  restored+=c;credit+=x;refunded+=f;remainder+=r;
  if([restored,credit,refunded,remainder].some(v=>v>MAX))
   problems.add('AGGREGATE_AMOUNT_OVERFLOW');
  lines.push({documentId:doc.documentId,restockedPieces:p.toString(),
   inventoryAssetDebitMinor:c.toString(),cogsExpenseCreditMinor:c.toString(),
   documentedCreditMinor:x.toString(),recordedRefundMinor:f.toString(),
   creditLessRecordedRefundMinor:r.toString()});
 }
 if(lines.length!==money.documents.length||used.size!==byDocument.size||
  restored!==minor(physical.provisionalRestoredCostMinor)||
  restored!==minor(money.physicalCostTotalMinor)||
  credit!==minor(money.recordedCreditTotalMinor)||
  refunded!==minor(money.recordedRefundTotalMinor)||
  remainder!==minor(money.remainingCreditUnprovenMinor)||
  original===null||restored>original||
  minor(physical.remainingOriginalCogsMinor)!==original-restored)
  problems.add('CUMULATIVE_AMOUNT_OR_ORIGINAL_CEILING_MISMATCH');
 if(problems.size>0)return blocked(source.invoiceId,'BLOCKED',problems);
 lines.sort((a,b)=>a.documentId.localeCompare(b.documentId));
 return {...safe,status:'DOCUMENT_WITNESS_MATCHED_NOT_AUTHORIZED',
  invoiceId:source.invoiceId,originalBookedCogsMinor:original!.toString(),
  physicalAssetDebitMinor:restored.toString(),cogsExpenseCreditMinor:restored.toString(),
  documentedCreditMinor:credit.toString(),recordedRefundMinor:refunded.toString(),
  unprovenCreditRemainderMinor:remainder.toString(),lines,blockers:[]};
}
