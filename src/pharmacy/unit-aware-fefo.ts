import {
  planMultiProductPharmacyFefo, type LockedPharmacyProduct,
  type PlannedPharmacyLine
} from './batch-safety.js';
import {
  planOriginalBatchReturn, type OriginalBatchSale, type AppliedReturn,
  type TrustedReturnInspection, type OriginalBatchReturnAllocation,
  type FefoAllocation, PharmacyAllocationError
} from './fefo-allocation.js';
import {
  assertPharmacyDispensable, type TrustedDispensingEvidence
} from './dispensing-policy.js';

/**
 * MUS-04: accepts only a locked, server-derived unit snapshot and trusted
 * pharmacy evidence. No invoice, money or stock writer is duplicated.
 * Invoice and batch movements MUST persist these snapshots in the same
 * canonical checkout transaction under fixed-order product/batch locks.
 */
export type LockedPharmacySellingUnit=Readonly<{
  productId:string;unitId:string;unitCode:string;
  baseUnitsPerUnit:string;active:boolean;
}>;
export type PharmacyUnitRequest=Readonly<{
  productId:string;sellingUnitId:string;quantity:string;
}>;
export type PharmacyUnitLinePlan=Readonly<{
  productId:string;sellingUnitId:string;sellingUnitCode:string;
  quantity:string;originalFactor:string;pieces:number;
  allocations:ReadonlyArray<FefoAllocation>;
}>;
const MAX=1_000_000_000n;
const DECIMAL=/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/;
function fail(code:string):never{throw new PharmacyAllocationError(code);}
function positiveBigInt(text:string,label:string):bigint{
  if(typeof text!=='string'||!/^[1-9][0-9]*$/.test(text))fail(label+'_INVALID');
  const n=BigInt(text);
  if(n>MAX)fail(label+'_OVERFLOW');
  return n;
}
function asPieces(quantity:string,factor:string):number{
  if(typeof quantity!=='string'||!DECIMAL.test(quantity))fail('PHARMACY_UNIT_QUANTITY_INVALID');
  const [whole,frac='']=quantity.split('.');
  const milli=BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0'));
  if(milli<=0n)fail('PHARMACY_UNIT_QUANTITY_INVALID');
  const raw=milli*positiveBigInt(factor,'PHARMACY_UNIT_FACTOR');
  if(raw%1000n!==0n)fail('PHARMACY_FRACTIONAL_TABLET');
  const pieces=raw/1000n;
  if(pieces<=0n||pieces>MAX)fail('PHARMACY_UNIT_PIECES_OVERFLOW');
  return Number(pieces);
}
function splitBatchAllocations(
  aggregated:ReadonlyArray<FefoAllocation>,quantity:number,position:{index:number;offset:number}
):FefoAllocation[]{
  const output:FefoAllocation[]=[];
  let remaining=quantity;
  while(remaining>0){
    const source=aggregated[position.index];
    if(!source)fail('PHARMACY_BATCH_PLAN_MISMATCH');
    const allowed=source.pieces-position.offset;
    if(allowed<=0){position.index++;position.offset=0;continue;}
    const taken=Math.min(remaining,allowed);
    output.push({batchId:source.batchId,expiresOn:source.expiresOn,pieces:taken});
    remaining-=taken;
    position.offset+=taken;
    if(position.offset===source.pieces){position.index++;position.offset=0;}
  }
  return output;
}
/**
 * Calculate all requested tablet/strip/box/carton lines, then plan FEFO once
 * per product; split the batch allocations back into original sale lines
 * without blending expiry or batch identity.
 *
 * Caller must independently validate role, tenant, locked unit ownership,
 * reservation and regulated dispensing at commit time.
 */
export function planPharmacyUnitCheckout(input:Readonly<{
  lines:ReadonlyArray<PharmacyUnitRequest>;
  lockedUnits:ReadonlyArray<LockedPharmacySellingUnit>;
  lockedProducts:ReadonlyArray<LockedPharmacyProduct>;
  trustedPolicyByProduct:ReadonlyMap<string,TrustedDispensingEvidence>;
  today:string;
}>):ReadonlyArray<PharmacyUnitLinePlan>{
  if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>100)
    fail('PHARMACY_UNIT_LINES_INVALID');
  const byUnit=new Map<string,LockedPharmacySellingUnit>();
  for(const unit of input.lockedUnits){
    if(!unit.unitId||!unit.productId||!unit.unitCode||
      byUnit.has(unit.unitId))fail('PHARMACY_UNIT_SNAPSHOT_INVALID');
    positiveBigInt(unit.baseUnitsPerUnit,'PHARMACY_UNIT_FACTOR');
    byUnit.set(unit.unitId,unit);
  }
  const prepared=input.lines.map(line=>{
    const unit=byUnit.get(line.sellingUnitId);
    if(!unit||!unit.active||unit.productId!==line.productId)
      fail('PHARMACY_UNIT_NOT_AUTHORIZED');
    const policy=input.trustedPolicyByProduct.get(line.productId);
    if(!policy)fail('PHARMACY_POLICY_EVIDENCE_MISSING');
    assertPharmacyDispensable(policy);
    return {productId:line.productId,sellingUnitId:unit.unitId,
      sellingUnitCode:unit.unitCode,quantity:line.quantity,
      originalFactor:unit.baseUnitsPerUnit,
      pieces:asPieces(line.quantity,unit.baseUnitsPerUnit)};
  });
  const combined=new Map<string,number>();
  for(const line of prepared){
    const next=BigInt(combined.get(line.productId)??0)+BigInt(line.pieces);
    if(next>MAX)fail('PHARMACY_UNIT_PIECES_OVERFLOW');
    combined.set(line.productId,Number(next));
  }
  const plans=planMultiProductPharmacyFefo(
    [...combined].map(([productId,pieces])=>({productId,pieces})),
    input.lockedProducts,input.today
  );
  const byProduct=new Map<string,PlannedPharmacyLine>(
    plans.map(line=>[line.productId,line])
  );
  const cursors=new Map<string,{index:number;offset:number}>();
  return Object.freeze(prepared.map(line=>{
    const product=byProduct.get(line.productId);
    if(!product)fail('PHARMACY_BATCH_PLAN_MISMATCH');
    let cursor=cursors.get(line.productId);
    if(!cursor){cursor={index:0,offset:0};cursors.set(line.productId,cursor);}
    return Object.freeze({
      ...line,allocations:Object.freeze(splitBatchAllocations(product.allocations,line.pieces,cursor))
    });
  }));
}
export type HistoricalPharmacyUnitSale=Readonly<{
  productId:string;sellingUnitId:string;sellingUnitCode:string;
  sellingFactorAtSale:string;
  originalBatchSales:ReadonlyArray<OriginalBatchSale>;
}>;
/** Always use ORIGINAL invoice factor and original batch sale movements.
 * Inspected return stock is quarantined unless explicitly approved.
 */
export function planPharmacyUnitReturn(input:Readonly<{
  original:HistoricalPharmacyUnitSale;
  quantity:string;priorReturns:ReadonlyArray<AppliedReturn>;
  inspections:ReadonlyMap<string,TrustedReturnInspection>;
  today:string;
}>):Readonly<{returnedPieces:number;originalFactor:string;allocations:ReadonlyArray<OriginalBatchReturnAllocation>}>{
  if(!input.original.productId||!input.original.sellingUnitId)
    fail('PHARMACY_ORIGINAL_SALE_REQUIRED');
  const pieces=asPieces(input.quantity,input.original.sellingFactorAtSale);
  const allocations=planOriginalBatchReturn(
    input.original.originalBatchSales,input.priorReturns,pieces,input.today,input.inspections
  );
  return Object.freeze({
    returnedPieces:pieces,originalFactor:input.original.sellingFactorAtSale,
    allocations:Object.freeze(allocations)
  });
}
