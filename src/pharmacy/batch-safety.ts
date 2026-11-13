/**
 * G09/G18 Pharmacy batch safety contracts for the existing Fastify/PostgreSQL
 * transaction. These are pure planners, NOT another stock or financial writer.
 *
 * Caller must obtain trusted, current, shop-scoped rows in one transaction, lock
 * catalog_products in product-id order and pharmacy_batches in product/expiry/id
 * order, assert dispensing-policy.ts, then commit canonical + batch movements
 * with invoice/refund evidence atomically. This module NEVER enables dispensing.
 */
import {MAX_PHARMACY_PIECES,planFefoSale,PharmacyAllocationError,type FefoBatch,type FefoAllocation} from './fefo-allocation.js';

export type PharmacyBatchForProduct=FefoBatch & Readonly<{productId:string}>;
export type LockedPharmacyProduct=Readonly<{
 productId:string;
 active:boolean;
 trackStock:boolean;
 unitCode:string;
 onHandPieces:number;
 reservedPieces:number;
 batches:ReadonlyArray<PharmacyBatchForProduct>;
}>;
export type PharmacyRequestedLine=Readonly<{productId:string;pieces:number}>;
export type PlannedPharmacyLine=Readonly<{
 productId:string;pieces:number;allocations:ReadonlyArray<FefoAllocation>;
}>;
export type PharmacyBatchState=Readonly<{
 batchId:string;
 saleablePieces:number;
 quarantinedPieces:number;
}>;
export type BatchBalancePlan=Readonly<{
 batchId:string;
 saleableBefore:number;quarantinedBefore:number;
 saleableAfter:number;quarantinedAfter:number;
 deltaPhysical:number;deltaSaleable:number;deltaQuarantined:number;
}>;
export type PharmacyBatchAlert=Readonly<{
 batchId:string;expiresOn:string;
 status:'RECALLED'|'QUARANTINED'|'UNVERIFIED_HOLD'|'EXPIRED'|'EXPIRING_SOON'|'OK';
 daysLeft:number;
}>;
export type ReceivingEvidence=Readonly<{
 batchNumber:string;expiresOn:string;quantityPieces:number;
 costMinor:number|null;sourceReceiptId:string;
}>;
export type ApprovedReceivingPlan=ReceivingEvidence & Readonly<{stockIncreasePieces:number}>;
const bad=(code:string):never=>{throw new PharmacyAllocationError(code)};
function whole(n:number,zero=true):boolean{
 return Number.isSafeInteger(n)&&n>=(zero?0:1)&&n<=MAX_PHARMACY_PIECES;
}
function dayNumber(day:string):number{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))bad('INVALID_CALENDAR_DAY');
 const stamp=Date.parse(day+'T00:00:00.000Z');
 if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day)
  bad('INVALID_CALENDAR_DAY');
 return Math.floor(stamp/86400000);
}
/** Caller-supplied calendar day must be derived on server in shop timezone. */
export function batchExpiryAlerts(
 batches:ReadonlyArray<Pick<PharmacyBatchForProduct,'batchId'|'expiresOn'|'quarantined'|'recalled'>>,
 today:string,warningDays=30
):ReadonlyArray<PharmacyBatchAlert>{
 const day=dayNumber(today);
 if(!Number.isSafeInteger(warningDays)||warningDays<0||warningDays>365)
  bad('INVALID_EXPIRY_WARNING_DAYS');
 const seen=new Set<string>();
 return batches.map(b=>{
  if(!b.batchId||seen.has(b.batchId))bad('DUPLICATE_BATCH_ID');
  seen.add(b.batchId);
  const daysLeft=dayNumber(b.expiresOn)-day;
  const status:PharmacyBatchAlert['status']=b.recalled===true?'RECALLED':
   b.quarantined===true?'QUARANTINED':
   b.recalled!==false||b.quarantined!==false?'UNVERIFIED_HOLD':
   daysLeft<=0?'EXPIRED':daysLeft<=warningDays?'EXPIRING_SOON':'OK';
  return {batchId:b.batchId,expiresOn:b.expiresOn,status,daysLeft};
 }).sort((a,b)=>a.daysLeft-b.daysLeft||(a.batchId<b.batchId?-1:a.batchId>b.batchId?1:0));
}
/**
 * Inspect all products before debiting any. This is only a plan over already
 * locked rows and does not certify legal class or prescription evidence.
 */
export function planMultiProductPharmacyFefo(
 request:ReadonlyArray<PharmacyRequestedLine>,
 locked:ReadonlyArray<LockedPharmacyProduct>,today:string
):ReadonlyArray<PlannedPharmacyLine>{
 dayNumber(today);
 if(!request.length)bad('EMPTY_PHARMACY_CART');
 const requests=new Map<string,number>();
 for(const line of request){
  if(!line.productId||!whole(line.pieces,false))bad('INVALID_PHARMACY_LINE');
  const total=(requests.get(line.productId)??0)+line.pieces;
  if(!whole(total,false))bad('PHARMACY_CART_OVERFLOW');
  requests.set(line.productId,total);
 }
 const products=new Map<string,LockedPharmacyProduct>();
 const usedBatches=new Set<string>();
 for(const product of locked){
  if(!product.productId||products.has(product.productId))bad('DUPLICATE_LOCKED_PRODUCT');
  products.set(product.productId,product);
  for(const b of product.batches){
   if(b.productId!==product.productId)bad('BATCH_PRODUCT_MISMATCH');
   if(!b.batchId||usedBatches.has(b.batchId))bad('DUPLICATE_BATCH_ID');
   usedBatches.add(b.batchId);
  }
 }
 const result:PlannedPharmacyLine[]=[];
 for(const productId of [...requests.keys()].sort()){
  const p=products.get(productId);
  if(p===undefined)throw new PharmacyAllocationError('INVALID_PHARMACY_PRODUCT');
  if(!p.active||!p.trackStock||p.unitCode!=='PCS')
   bad('INVALID_PHARMACY_PRODUCT');
  if(!whole(p.onHandPieces)||!whole(p.reservedPieces)||
     p.reservedPieces>p.onHandPieces)bad('INVALID_CANONICAL_STOCK');
  const pieces=requests.get(productId)!;
  if(p.onHandPieces-p.reservedPieces<pieces)
   bad('CANONICAL_AVAILABLE_STOCK_SHORTFALL');
  const allocations=planFefoSale(p.batches,pieces,today);
  result.push({productId,pieces,allocations});
 }
 return result;
}
/** Quarantine is an internal transfer: physical stock remains unchanged. */
export function planBatchQuarantine(state:PharmacyBatchState,pieces:number):BatchBalancePlan{
 assertBalance(state);
 if(!whole(pieces,false)||pieces>state.saleablePieces)
  bad('BATCH_QUARANTINE_SHORTFALL');
 return {
  batchId:state.batchId,saleableBefore:state.saleablePieces,
  quarantinedBefore:state.quarantinedPieces,
  saleableAfter:state.saleablePieces-pieces,
  quarantinedAfter:state.quarantinedPieces+pieces,
  deltaPhysical:0,deltaSaleable:-pieces,deltaQuarantined:pieces
 };
}
/** Physical damage/write-off removes exactly the inspected source quantity. */
export function planBatchDamage(
 state:PharmacyBatchState,pieces:number,
 source:'SALEABLE'|'QUARANTINED'
):BatchBalancePlan{
 assertBalance(state);
 if(source!=='SALEABLE'&&source!=='QUARANTINED')bad('INVALID_DAMAGE_SOURCE');
 if(!whole(pieces,false))bad('INVALID_DAMAGE_QUANTITY');
 if(pieces>(source==='SALEABLE'?state.saleablePieces:state.quarantinedPieces))
  bad('BATCH_DAMAGE_SHORTFALL');
 const saleableAfter=state.saleablePieces-(source==='SALEABLE'?pieces:0);
 const quarantinedAfter=state.quarantinedPieces-(source==='QUARANTINED'?pieces:0);
 return {
  batchId:state.batchId,saleableBefore:state.saleablePieces,
  quarantinedBefore:state.quarantinedPieces,
  saleableAfter,quarantinedAfter,deltaPhysical:-pieces,
  deltaSaleable:saleableAfter-state.saleablePieces,
  deltaQuarantined:quarantinedAfter-state.quarantinedPieces
 };
}
function assertBalance(state:PharmacyBatchState):void{
 if(!state.batchId||!whole(state.saleablePieces)||!whole(state.quarantinedPieces)||
    !whole(state.saleablePieces+state.quarantinedPieces))
  bad('INVALID_BATCH_BALANCE');
}
/**
 * Every receipt is distinct immutable evidence, even for a repeated lot
 * number/expiry. This returns validation only; it cannot create inventory.
 */
export function planBatchReceiving(input:ReceivingEvidence,today:string):ApprovedReceivingPlan{
 const day=dayNumber(today),expiry=dayNumber(input.expiresOn);
 if(expiry<=day)bad('EXPIRED_RECEIVING_NOT_SALEABLE');
 if(!input.batchNumber||input.batchNumber.trim()!==input.batchNumber||
    input.batchNumber.length>80)bad('INVALID_BATCH_NUMBER');
 if(!whole(input.quantityPieces,false))bad('INVALID_RECEIPT_QUANTITY');
 if(input.costMinor!==null&&(!Number.isSafeInteger(input.costMinor)||
    input.costMinor<0||input.costMinor>10_000_000_000))
  bad('INVALID_RECEIPT_COST');
 if(!/^[A-Za-z0-9_-]{16,100}$/.test(input.sourceReceiptId))
  bad('INVALID_RECEIPT_IDEMPOTENCY_KEY');
 return {...input,stockIncreasePieces:input.quantityPieces};
}
