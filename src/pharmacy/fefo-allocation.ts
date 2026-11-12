/**
 * Agent 11 / G09: pure allocation domain for the existing PostgreSQL checkout.
 *
 * This module performs NO posting or SQL. The caller MUST take stable product
 * and batch locks, validate current stock/reservation and operator authority,
 * then apply plan + canonical stock + movements in one transaction. No
 * Pharmacy Mode should be activated until A00 migration/compliance approval.
 */
export const MAX_PHARMACY_PIECES = 1_000_000_000;
export class PharmacyAllocationError extends Error {
 readonly code:string;
 constructor(code:string) { super(code); this.code=code; this.name='PharmacyAllocationError'; }
}
const fail=(code:string):never=>{throw new PharmacyAllocationError(code);};
function whole(n:number,zero=false):boolean{
 return Number.isSafeInteger(n)&&n>=(zero?0:1)&&n<=MAX_PHARMACY_PIECES;
}
function calendarDay(day:string):boolean{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const date=new Date(day+'T00:00:00.000Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
export type FefoBatch=Readonly<{
 batchId:string;
 expiresOn:string;
 saleablePieces:number; // from a locked row, excluding reservations/quarantine
 quarantined?:boolean;
 recalled?:boolean;
}>;
export type FefoAllocation=Readonly<{
 batchId:string;
 expiresOn:string;
 pieces:number;
}>;
export function planFefoSale(
 lockedBatches:ReadonlyArray<FefoBatch>,requestedPieces:number,today:string
):ReadonlyArray<FefoAllocation>{
 if(!calendarDay(today))fail('INVALID_TODAY');
 if(!whole(requestedPieces))fail('INVALID_SALE_QUANTITY');
 const seen=new Set<string>();
 const batches=lockedBatches.map(b=>{
  if(!b.batchId||seen.has(b.batchId))fail('DUPLICATE_BATCH_ID');
  seen.add(b.batchId);
  if(!calendarDay(b.expiresOn)||!whole(b.saleablePieces,true))fail('INVALID_BATCH_EVIDENCE');
  return b;
 }).filter(b=>b.expiresOn>today&&b.quarantined===false&&b.recalled===false&&b.saleablePieces>0)
  .sort((a,b)=>a.expiresOn<b.expiresOn?-1:a.expiresOn>b.expiresOn?1:
   a.batchId<b.batchId?-1:a.batchId>b.batchId?1:0);
 let left=requestedPieces;
 const result:FefoAllocation[]=[];
 for(const b of batches){
  if(!left)break;
  const pieces=Math.min(left,b.saleablePieces);
  result.push({batchId:b.batchId,expiresOn:b.expiresOn,pieces});
  left-=pieces;
 }
 if(left)fail('ELIGIBLE_BATCH_STOCK_SHORTFALL');
 return result;
}
export type OriginalBatchSale=Readonly<{
 saleMovementId:string;
 batchId:string;
 soldPieces:number;
 expiresOn:string;
 recalled?:boolean;
 quarantined?:boolean;
}>;
export type AppliedReturn=Readonly<{saleMovementId:string;returnedPieces:number}>;
/** Trusted physical-return evidence from a server-owned inspection record.
 * Missing or unapproved evidence MUST quarantine returned goods.
 * Never accept this directly from a browser/client payload.
 */
export type TrustedReturnInspection=Readonly<{
 received:boolean;
 inspected:boolean;
 restockApproved:boolean;
 damaged:boolean;
}>;
export type OriginalBatchReturnAllocation=Readonly<{
 saleMovementId:string;
 batchId:string;
 pieces:number;
 disposition:'SALEABLE'|'QUARANTINE';
}>;
/**
 * Allocation is an independent pure calculation for an authorized return event.
 * Caller must lock the original sale and prior-return movements and atomically
 * record this event; it must never update original posted invoice or fabricate
 * alternate batch stock. Expired/recalled/damaged go to quarantine quantity.
 */
export function planOriginalBatchReturn(
 originalSales:ReadonlyArray<OriginalBatchSale>,
 priorReturns:ReadonlyArray<AppliedReturn>,
 requestedPieces:number,
 today:string,
 inspections:ReadonlyMap<string,TrustedReturnInspection>=new Map()
):ReadonlyArray<OriginalBatchReturnAllocation>{
 if(!calendarDay(today))fail('INVALID_TODAY');
 if(!whole(requestedPieces))fail('INVALID_RETURN_QUANTITY');
 const bySale=new Map<string,OriginalBatchSale>();
 for(const s of originalSales){
  if(!s.saleMovementId||!s.batchId||bySale.has(s.saleMovementId))
   fail('INVALID_ORIGINAL_SALE');
  if(!whole(s.soldPieces)||!calendarDay(s.expiresOn))fail('INVALID_ORIGINAL_SALE');
  bySale.set(s.saleMovementId,s);
 }
 const returned=new Map<string,number>();
 for(const r of priorReturns){
  if(!bySale.has(r.saleMovementId)||!whole(r.returnedPieces))
   fail('INVALID_PRIOR_RETURN');
  const total=(returned.get(r.saleMovementId)??0)+r.returnedPieces;
  if(total>bySale.get(r.saleMovementId)!.soldPieces)
   fail('RETURN_EXCEEDS_ORIGINAL_SALE');
  returned.set(r.saleMovementId,total);
 }
 let left=requestedPieces;
 const plan:OriginalBatchReturnAllocation[]=[];
 for(const sale of originalSales){
  if(!left)break;
  const capacity=sale.soldPieces-(returned.get(sale.saleMovementId)??0);
  if(!capacity)continue;
  const pieces=Math.min(left,capacity);
  const evidence=inspections.get(sale.saleMovementId);
  const eligible=sale.expiresOn>today&&sale.quarantined===false&&
   sale.recalled===false&&evidence?.received===true&&
   evidence?.inspected===true&&evidence?.restockApproved===true&&
   evidence?.damaged===false;
  const disposition=eligible?'SALEABLE':'QUARANTINE';
  plan.push({saleMovementId:sale.saleMovementId,batchId:sale.batchId,pieces,disposition});
  left-=pieces;
 }
 if(left)fail('RETURN_EXCEEDS_ORIGINAL_SALE');
 return plan;
}


/**
 * Idempotent return-event command planner.
 *
 * A return/replay is scoped by an authenticated shop + original invoice and
 * must be evaluated under the canonical invoice/return-event DB locks. Both
 * the command fingerprint and all previous return movements are loaded from
 * those trusted rows, never the request payload. The caller persists a new
 * event and its movements atomically with the financial reversal. This pure
 * planner does not post money or change stock.
 */
export type RecordedBatchReturnEvent=Readonly<{
  eventKey:string;
  fingerprint:string;
  requestedPieces:number;
  allocations:ReadonlyArray<OriginalBatchReturnAllocation>;
}>;
export type BatchReturnCommand=Readonly<{
  eventKey:string;
  fingerprint:string;
  pieces:number;
}>;
export type BatchReturnResolution=Readonly<{
  replayed:boolean;
  allocations:ReadonlyArray<OriginalBatchReturnAllocation>;
}>;
export function resolveOriginalBatchReturnEvent(
  originalSales:ReadonlyArray<OriginalBatchSale>,
  appliedReturns:ReadonlyArray<AppliedReturn>,
  priorEvent:RecordedBatchReturnEvent|null,
  command:BatchReturnCommand,
  today:string,
  inspections:ReadonlyMap<string,TrustedReturnInspection>=new Map()
):BatchReturnResolution{
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(command.eventKey))
    fail('INVALID_RETURN_EVENT_KEY');
  if(!/^[a-f0-9]{64}$/.test(command.fingerprint))
    fail('INVALID_RETURN_FINGERPRINT');
  if(!whole(command.pieces))
    fail('INVALID_RETURN_QUANTITY');

  // A committed event owns the idempotency slot; a retry must never re-apply.
  if(priorEvent){
    if(priorEvent.eventKey!==command.eventKey)
      fail('RETURN_EVENT_LOOKUP_MISMATCH');
    if(priorEvent.fingerprint!==command.fingerprint||
       priorEvent.requestedPieces!==command.pieces)
      fail('RETURN_EVENT_IDEMPOTENCY_CONFLICT');
    // Replay from immutable server snapshot. Do NOT re-plan from mutated stock.
    return {replayed:true,allocations:priorEvent.allocations};
  }
  return {
    replayed:false,
    allocations:planOriginalBatchReturn(
      originalSales,appliedReturns,command.pieces,today,inspections
    )
  };
}
