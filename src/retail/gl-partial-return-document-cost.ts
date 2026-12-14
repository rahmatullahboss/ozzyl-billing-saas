/** GL05AF: document-scoped partial Return COGS ceiling; immutable source review.
 * This never writes a journal, reserves no GL cost, and does not certify cash,
 * account mapping, financial posting, or independent Inventory Asset parity.
 * A future locked SQL writer MUST recheck all source/receipt evidence itself.
 */
import type {ReturnSource,ReturnCostAllocation} from './gl-return-cogs-source.js';
import {isDeepStrictEqual} from 'node:util';
const MAX=9007199254740991n, LIMIT=500;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const natural=/^(0|[1-9][0-9]*)$/;
const micro=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/;
const n=(v:unknown):bigint|null=>{
 if(typeof v!=='string'||!natural.test(v))return null;
 const x=BigInt(v);return x<=MAX?x:null;
};
const time=(v:unknown):v is string=>typeof v==='string'&&micro.test(v)&&
 Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,19)===v.slice(0,19);
const rounded=(cost:bigint,qty:bigint,sold:bigint)=>(2n*cost*qty+sold)/(2n*sold);
export type PartialDocumentCostRow={
 documentId:string;restockedPieces:string;allocatedCostMinor:string;
 physicalMovementCount:string;firstRestockedAt:string;
};
export type PartialDocumentCostReview={
 mode:'GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY';
 status:'NOT_APPLICABLE'|'BLOCKED'|'PHYSICAL_COST_CANDIDATE_UNCERTIFIED';
 originalBookedCogsMinor:string|null;
 provisionalRestoredCostMinor:string|null;
 remainingOriginalCogsMinor:string|null;
 documents:readonly PartialDocumentCostRow[];
 blockers:readonly string[];
 requiresNewLockedPostingEvidence:true;
 independentSettlementVerified:false;inventoryAssetBalanceReconciled:false;
 canPostJournal:false;
};
export function assessPartialDocumentCostReview(
 source:ReturnSource,allocations:readonly ReturnCostAllocation[],
 partialPhysicalCoverageMatched:boolean
):PartialDocumentCostReview{
 const blockers=new Set<string>();
 const base={mode:'GL05AF_PARTIAL_DOCUMENT_COST_REVIEW_ONLY' as const,
  requiresNewLockedPostingEvidence:true as const,
  independentSettlementVerified:false as const,
  inventoryAssetBalanceReconciled:false as const,canPostJournal:false as const};
 const blocked=(status:'BLOCKED'|'NOT_APPLICABLE'='BLOCKED'):PartialDocumentCostReview=>({
  ...base,status,originalBookedCogsMinor:null,provisionalRestoredCostMinor:null,
  remainingOriginalCogsMinor:null,documents:[],blockers:[...blockers]
 });
 const coverage=source.coverage;
 const expected= n(coverage?.partialDocuments);
 if(expected===0n&&source.returns.every(r=>r.documentKind!=='PARTIAL'))return blocked('NOT_APPLICABLE');
 if(expected===null||expected<1n||expected>BigInt(LIMIT))blockers.add('PARTIAL_DOCUMENT_COUNT_UNVERIFIED');
 if(source.invoiceTrackedOrder!==true)blockers.add('TRACKED_ORDER_SOURCE_REQUIRED');
 if(source.salesOverflow||source.returnsOverflow||source.saleEvents.length>LIMIT||
  source.returns.length>LIMIT||allocations.length>LIMIT||
  source.returns.length===0)blockers.add('SOURCE_SCAN_BOUNDED_OR_EMPTY');
 if(!coverage||n(coverage.fullDocuments)!==0n||
  n(coverage.nonRestockReceivedLines)!==0n||
  n(coverage.undeliveredPartialLines)!==0n||
  n(coverage.fullWithoutRestockLines)!==0n)
  blockers.add('MIXED_OR_UNRESTOCKED_DOCUMENT_SCOPE');
 if(coverage&&n(source.documentCount)!==null&&
  n(coverage.refundRecords)!==null&&expected!==null&&
  n(source.documentCount)!==expected+n(coverage.refundRecords)!)
  blockers.add('RETURN_DOCUMENT_RECORD_COUNT_MISMATCH');
 if(source.returns.some(r=>r.kind!=='RETURN'||r.documentKind!=='PARTIAL'))
  blockers.add('MIXED_RETURN_MOVEMENTS_NOT_SUPPORTED');
 const phys=source.partialPhysicalCoverage;
 const physicalPieces=source.returns.reduce<bigint|null>((sum,r)=>{
  const qty=n(r.deltaPieces);return sum!==null&&qty!==null&&sum+qty<=MAX?sum+qty:null;
 },0n);
 if(!partialPhysicalCoverageMatched||!phys||
  n(phys.lineCount)===null||n(phys.lineCount)!<BigInt(source.returns.length)||
  n(phys.expectedRestockPieces)===null||physicalPieces===null||
  n(phys.expectedRestockPieces)!==physicalPieces||
  n(phys.physicalLineCount)!==BigInt(source.returns.length)||
  n(phys.verifiedPhysicalLineCount)!==BigInt(source.returns.length)||
  n(phys.expectedRestockPieces)!==n(phys.observedRestockPieces)||
  n(phys.missingOrMismatchedLines)!==0n||
  n(phys.orphanReturnMovements)!==0n||
  n(phys.documentsWithoutPhysicalRestock)!==0n||
  n(phys.ambiguousOriginalSaleLines)!==0n)
  blockers.add('PARTIAL_PHYSICAL_DOCUMENT_SCOPE_UNVERIFIED');
 const saleById=new Map<string,{line:string;product:string;sold:bigint;cost:bigint;at:string;evidence:unknown}>();
 let originalCost=0n;
 const saleEvidenceIds=new Set<string>();
 for(const s of source.saleEvents){
  const sold=n(s.deltaPieces?.startsWith('-')?s.deltaPieces.slice(1):null),
   before=n(s.beforePieces),after=n(s.afterPieces),cost=n(s.costMinor),
   a0=n(s.assetBefore),a1=n(s.assetAfter);
  if(!uuid.test(s.id)||!uuid.test(s.invoiceLineId)||!uuid.test(s.productId)||
   saleById.has(s.id)||!s.evidenceId||saleEvidenceIds.has(s.evidenceId)||
   !s.sourceProven||!time(s.saleAt)||sold===null||sold===0n||
   before===null||after===null||before-sold!==after||
   cost===null||cost===0n||a0===null||a1===null||a0-a1!==cost||
   n(s.unknownBefore)!==0n||n(s.unknownAfter)!==0n||
   !Array.isArray(s.sourceEvidence)||s.sourceEvidence.length===0){
   blockers.add('ORIGINAL_SALE_COST_SOURCE_UNVERIFIED');continue;
  }
  saleEvidenceIds.add(s.evidenceId);
  saleById.set(s.id,{line:s.invoiceLineId,product:s.productId,sold,cost,at:s.saleAt,evidence:s.sourceEvidence});
  originalCost+=cost;
  if(originalCost>MAX)blockers.add('ORIGINAL_COST_OVERFLOW');
 }
 if(saleById.size!==source.saleEvents.length||saleById.size===0)
  blockers.add('ORIGINAL_SALE_COVERAGE_MISMATCH');
 const tracked=source.trackedJournal;
 const booked=n(tracked?.postedOriginalCogsMinor);
 if(tracked?.status!=='PAIRED_POSTED_RECEIPTS_MATCHED'||tracked.blockers.length!==0||
   !/^[0-9a-f]{64}$/.test(tracked.invoiceReceiptDigest??'')||
   !/^[0-9a-f]{64}$/.test(tracked.cogsReceiptDigest??'')||
   booked===null||booked===0n||booked!==originalCost)
  blockers.add('TRACKED_BOOKED_ORIGINAL_JOURNAL_UNVERIFIED');
 // Never mix old immediate source kinds with tracked COGS booking.
 if(source.original?.cogsJournalId)blockers.add('LEGACY_BOOKING_COLLISION');
 const allocatedByMovement=new Map(allocations.map(a=>[a.returnMovementId,a]));
 if(allocatedByMovement.size!==allocations.length||
  allocations.length!==source.returns.length)
  blockers.add('ALLOCATION_MOVEMENT_CARDINALITY_MISMATCH');
 const sorted=[...source.returns].sort((a,b)=>
  String(a.returnAt??'').localeCompare(String(b.returnAt??''))||
  String(a.id??'').localeCompare(String(b.id??'')));
 const bySale=new Map<string,{returned:bigint;cost:bigint}>();
 const byDocument=new Map<string,{pieces:bigint;cost:bigint;count:bigint;first:string}>();
 const usedMovement=new Set<string>(),usedEvidence=new Set<string>();
 let totalCost=0n;
 for(const r of sorted){
  const sale=r.originSaleId?saleById.get(r.originSaleId):null;
  const a=allocatedByMovement.get(r.id);
  const qty=n(r.deltaPieces),cost=n(r.costMinor),
   b0=n(r.beforePieces),b1=n(r.afterPieces),
   asset0=n(r.assetBefore),asset1=n(r.assetAfter);
  const custody=r.custodyEvidence;
  if(!uuid.test(r.id)||usedMovement.has(r.id)||!r.evidenceId||
   usedEvidence.has(r.evidenceId)||!uuid.test(r.documentId??'')||
   !r.documentProven||r.kind!=='RETURN'||r.documentKind!=='PARTIAL'||
   !sale||sale.line!==r.invoiceLineId||sale.product!==r.productId||
   !time(r.returnAt)||r.returnAt<sale.at||!r.sourceProven||
   !Array.isArray(r.sourceEvidence)||r.sourceEvidence.length===0||
   !isDeepStrictEqual(r.sourceEvidence,sale.evidence)||
   !custody||!['location','batch','serial'].every(k=>
    typeof custody[(k+'Required') as keyof typeof custody]==='boolean'&&
    typeof custody[(k+'Proven') as keyof typeof custody]==='boolean'&&
    (!custody[(k+'Required') as keyof typeof custody]||
      custody[(k+'Proven') as keyof typeof custody]))||
   qty===null||qty===0n||cost===null||b0===null||b1===null||
   b0+qty!==b1||asset0===null||asset1===null||asset0+cost!==asset1||
   n(r.unknownBefore)!==0n||n(r.unknownAfter)!==0n){
    blockers.add('PARTIAL_RETURN_MOVEMENT_EVIDENCE_INVALID');continue;
  }
  usedMovement.add(r.id);usedEvidence.add(r.evidenceId);
  const prev=bySale.get(r.originSaleId!)??{returned:0n,cost:0n};
  const next=prev.returned+qty;
  if(next>sale.sold){blockers.add('PARTIAL_RETURN_OVER_ORIGINAL_QUANTITY');continue;}
  const expectedCumulative=rounded(sale.cost,next,sale.sold);
  const increment=expectedCumulative-prev.cost;
  if(cost!==increment||!a||a.originalSaleMovementId!==r.originSaleId||
   a.invoiceLineId!==r.invoiceLineId||a.documentKind!=='PARTIAL'||
   a.returnedPieces!==qty.toString()||a.costMinor!==cost.toString()||
   a.cumulativeReturnedPieces!==next.toString()||
   a.cumulativeRestoredCostMinor!==expectedCumulative.toString()||
   a.remainingPieces!==(sale.sold-next).toString()||
   a.remainingUnrestoredCostMinor!==(sale.cost-expectedCumulative).toString()){
    blockers.add('PARTIAL_RETURN_CUMULATIVE_ROUNDING_MISMATCH');continue;
  }
  bySale.set(r.originSaleId!,{returned:next,cost:expectedCumulative});
  const d=byDocument.get(r.documentId!)??{pieces:0n,cost:0n,count:0n,first:r.returnAt};
  d.pieces+=qty;d.cost+=cost;d.count++;if(r.returnAt<d.first)d.first=r.returnAt;
  byDocument.set(r.documentId!,d);totalCost+=cost;
  if(totalCost>MAX)blockers.add('PARTIAL_DOCUMENT_COST_OVERFLOW');
 }
 if(usedMovement.size!==source.returns.length||
  byDocument.size!==Number(expected)||
  totalCost>originalCost||totalCost>booked!)
  blockers.add('PARTIAL_DOCUMENT_CEILING_OR_COVERAGE_MISMATCH');
 if(blockers.size>0)return blocked();
 const documents=[...byDocument.entries()].map(([documentId,v])=>({
  documentId,restockedPieces:v.pieces.toString(),
  allocatedCostMinor:v.cost.toString(),physicalMovementCount:v.count.toString(),
  firstRestockedAt:v.first
 })).sort((a,b)=>a.firstRestockedAt.localeCompare(b.firstRestockedAt)||
  a.documentId.localeCompare(b.documentId));
 return {...base,status:'PHYSICAL_COST_CANDIDATE_UNCERTIFIED',
  originalBookedCogsMinor:booked!.toString(),
  provisionalRestoredCostMinor:totalCost.toString(),
  remainingOriginalCogsMinor:(booked!-totalCost).toString(),
  documents,blockers:[]};
}
