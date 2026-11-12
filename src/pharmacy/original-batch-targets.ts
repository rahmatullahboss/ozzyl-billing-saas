/**
 * G09 source-only original-lot attribution for pharmacy returns.
 *
 * CRITICAL: invoice-line quantity is insufficient when several medicine batches
 * were dispensed for one line. A physical return MUST identify exact original
 * pharmacy SALE movement(s), or be held for reconciliation. Do not choose
 * arbitrary FEFO/oldest batches on the way back.
 *
 * Inputs represent authoritative, row-locked PostgreSQL evidence, NOT an HTTP
 * request. The owning writer must validate the return event, shop member,
 * item quantities, current lot state, and source-to-ledger provenance, then
 * post stock/credit/refund/audit atomically. This helper NEVER posts anything.
 */
import type {
  TrustedReturnInspection,
  OriginalBatchReturnAllocation,
} from './fefo-allocation.js';

export const MAX_TARGETED_RETURN_PIECES=1_000_000_000;

export type BatchReturnScope=Readonly<{
  shopId:string;
  invoiceId:string;
  invoiceLineId:string;
  productId:string;
}>;
export type TrustedBatchSale=BatchReturnScope&Readonly<{
  saleMovementId:string;
  batchId:string;
  soldPieces:number;
  expiresOn:string;
  recalled:boolean;
  quarantined:boolean;
}>;
export type TrustedBatchPriorReturn=Readonly<{
  saleMovementId:string;
  returnedPieces:number;
}>;
/** Exact original physical batch SALE movements chosen from inspected evidence. */
export type VerifiedPhysicalReturnTarget=Readonly<{
  saleMovementId:string;
  receivedPieces:number;
}>;

export class PharmacyBatchAttributionError extends Error{
  readonly code:string;
  constructor(code:string){super(code);this.name='PharmacyBatchAttributionError';this.code=code;}
}
const fail=(code:string):never=>{throw new PharmacyBatchAttributionError(code);};
const pieces=(n:number,allowZero=false):boolean=>
  Number.isSafeInteger(n)&&n>=(allowZero?0:1)&&n<=MAX_TARGETED_RETURN_PIECES;
const date=(s:string):boolean=>{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00.000Z');
  return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===s;
};
const id=(s:string):boolean=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(s);

/**
 * Calculate attribution by exact recorded original SALE movement, not by
 * invoice-line round-robin allocation. Even if the returned amount matches,
 * ambiguous or absent movement IDs must be rejected for manual inspection.
 */
export function planTargetedOriginalBatchReturn(
  scope:BatchReturnScope,
  originalSales:ReadonlyArray<TrustedBatchSale>,
  priorReturns:ReadonlyArray<TrustedBatchPriorReturn>,
  targets:ReadonlyArray<VerifiedPhysicalReturnTarget>,
  inspections:ReadonlyMap<string,TrustedReturnInspection>,
  today:string
):ReadonlyArray<OriginalBatchReturnAllocation>{
  if(!scope||!id(scope.shopId)||!id(scope.invoiceId)||
     !id(scope.invoiceLineId)||!id(scope.productId))fail('INVALID_BATCH_RETURN_SCOPE');
  if(!date(today))fail('INVALID_TODAY');
  if(!Array.isArray(originalSales)||!Array.isArray(priorReturns)||
     !Array.isArray(targets)||!(inspections instanceof Map))
    fail('INVALID_BATCH_RETURN_EVIDENCE');
  if(targets.length===0)fail('EXACT_BATCH_ATTRIBUTION_REQUIRED');

  const originals=new Map<string,TrustedBatchSale>();
  for(const sale of originalSales){
    if(!sale||!id(sale.saleMovementId)||!id(sale.batchId)||
       !pieces(sale.soldPieces)||!date(sale.expiresOn))
      fail('INVALID_ORIGINAL_BATCH_SALE');
    if(sale.shopId!==scope.shopId||sale.invoiceId!==scope.invoiceId||
       sale.invoiceLineId!==scope.invoiceLineId||sale.productId!==scope.productId)
      fail('CROSS_SCOPE_BATCH_SALE');
    if(originals.has(sale.saleMovementId))fail('DUPLICATE_ORIGINAL_BATCH_SALE');
    originals.set(sale.saleMovementId,sale);
  }

  const alreadyReturned=new Map<string,number>();
  for(const r of priorReturns){
    if(!r||!originals.has(r.saleMovementId)||!pieces(r.returnedPieces))
      fail('INVALID_PRIOR_BATCH_RETURN');
    const next=(alreadyReturned.get(r.saleMovementId)??0)+r.returnedPieces;
    if(!Number.isSafeInteger(next)||next>originals.get(r.saleMovementId)!.soldPieces)
      fail('RETURN_EXCEEDS_ORIGINAL_BATCH_SALE');
    alreadyReturned.set(r.saleMovementId,next);
  }

  const attributed=new Set<string>();
  let total=0;
  const allocations:OriginalBatchReturnAllocation[]=[];
  for(const target of targets){
    if(!target||!id(target.saleMovementId)||!pieces(target.receivedPieces))
      fail('INVALID_PHYSICAL_RETURN_TARGET');
    if(attributed.has(target.saleMovementId))
      fail('DUPLICATE_PHYSICAL_RETURN_TARGET');
    attributed.add(target.saleMovementId);
    const sale=originals.get(target.saleMovementId);
    if(!sale){
      return fail('EXACT_BATCH_ATTRIBUTION_REQUIRED');
    }
    if((alreadyReturned.get(sale.saleMovementId)??0)+target.receivedPieces>sale.soldPieces)
      fail('RETURN_EXCEEDS_ORIGINAL_BATCH_SALE');
    total+=target.receivedPieces;
    if(!pieces(total))fail('RETURN_QUANTITY_OVERFLOW');

    const inspection=inspections.get(sale.saleMovementId);
    const eligible=sale.expiresOn>today&&
      sale.recalled===false&&sale.quarantined===false&&
      inspection?.received===true&&inspection?.inspected===true&&
      inspection?.restockApproved===true&&inspection?.damaged===false;
    allocations.push({
      saleMovementId:sale.saleMovementId,
      batchId:sale.batchId,
      pieces:target.receivedPieces,
      disposition:eligible?'SALEABLE':'QUARANTINE'
    });
  }
  return allocations.sort((a,b)=>a.saleMovementId.localeCompare(b.saleMovementId,'en'));
}


/** Per-return-event and per-original-SALE inspection evidence.
 * Trusted by transaction writer only AFTER server-side shop, operator,
 * inspection signature and physical quantities have been verified.
 */
export type VerifiedBatchReturnInspection=Readonly<{
  returnEventKey:string;
  saleMovementId:string;
  receivedPieces:number;
  inspectedPieces:number;
  restockApprovedPieces:number;
  damagedPieces:number;
  inspectionApproved:boolean;
}>;

/**
 * Explicitly split physically received medicine into SALEABLE and QUARANTINE.
 * A batch-level inspection flag without the current event and exact quantities
 * is insufficient. An uninspected return is entirely quarantined; expiry,
 * recall or an unverified current batch status can never be restocked.
 */
export function planInspectedTargetedOriginalBatchReturn(
  scope:BatchReturnScope,
  originalSales:ReadonlyArray<TrustedBatchSale>,
  priorReturns:ReadonlyArray<TrustedBatchPriorReturn>,
  targets:ReadonlyArray<VerifiedPhysicalReturnTarget>,
  inspections:ReadonlyMap<string,VerifiedBatchReturnInspection>,
  returnEventKey:string,
  today:string
):ReadonlyArray<OriginalBatchReturnAllocation>{
  if(!id(returnEventKey)||returnEventKey.length<16||returnEventKey.length>100)
    fail('INVALID_RETURN_EVENT_KEY');
  if(!(inspections instanceof Map))fail('INVALID_BATCH_RETURN_EVIDENCE');

  // All source movement IDs, quantities, histories and invoice/shop scope
  // are checked before any inspection can affect saleable disposition.
  const quarantined=planTargetedOriginalBatchReturn(
    scope,originalSales,priorReturns,targets,new Map(),today
  );
  const sales=new Map(originalSales.map(s=>[s.saleMovementId,s]));
  const split:OriginalBatchReturnAllocation[]=[];
  for(const allocation of quarantined){
    const evidence=inspections.get(allocation.saleMovementId);
    if(!evidence){
      split.push(allocation);
      continue;
    }
    if(evidence.returnEventKey!==returnEventKey||
       evidence.saleMovementId!==allocation.saleMovementId)
      fail('PHYSICAL_INSPECTION_EVENT_MISMATCH');
    const q=allocation.pieces;
    if(!pieces(evidence.receivedPieces)||
       evidence.receivedPieces!==q)
      fail('PHYSICAL_INSPECTION_QUANTITY_MISMATCH');
    if(!pieces(evidence.inspectedPieces,true)||
       !pieces(evidence.restockApprovedPieces,true)||
       !pieces(evidence.damagedPieces,true)||
       evidence.inspectedPieces>q||
       evidence.restockApprovedPieces>evidence.inspectedPieces||
       evidence.restockApprovedPieces+evidence.damagedPieces>q)
      fail('INVALID_INSPECTION_PIECES');

    const sale=sales.get(allocation.saleMovementId)!;
    const eligible=evidence.inspectionApproved===true&&
      evidence.inspectedPieces===q&&sale.expiresOn>today&&
      sale.recalled===false&&sale.quarantined===false;
    const saleable=eligible?evidence.restockApprovedPieces:0;
    if(saleable>0)split.push({...allocation,pieces:saleable,disposition:'SALEABLE'});
    if(saleable<q)split.push({...allocation,pieces:q-saleable,disposition:'QUARANTINE'});
  }
  return split;
}
