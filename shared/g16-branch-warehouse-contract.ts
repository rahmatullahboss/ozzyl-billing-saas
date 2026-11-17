/**
 * G16 B1/B2/B4 preflight contracts for the existing stock transaction writer.
 *
 * This module does NOT confer authority, persist inventory, or grant migration
 * approval. Financial/stock mutation needs an in-transaction recheck, A00's
 * schema/authority epoch and the existing canonical writer. All quantities
 * are exact integer base units of a SINGLE product.
 */
import {
  g16AssertProgress, g16LocationAvailable, type G16TransferProgress,
  G16_MAX_BASE_UNITS
} from './g16-location-transfer-guards.js';

export type G16Role='OWNER'|'CASHIER';
export type G16LocationKind='SALEABLE'|'WAREHOUSE'|'QUARANTINE';
export type G16BranchGrantSnapshot=Readonly<{
  shopId:string; branchId:string; branchShopId:string; userId:string;
  role:G16Role; membershipActive:boolean; subscriptionActive:boolean;
  branchActive:boolean; grantActive:boolean; grantShopId?:string;
  grantUserId?:string; grantBranchId?:string;
}>;
export type G16BranchAction='VIEW'|'SALE'|'TRANSFER_REQUEST'|'TRANSFER_APPROVE'|'TRANSFER_DISPATCH'|'TRANSFER_RECEIVE'|'ADMIN';
export type G16CutoverLocation=Readonly<{
  shopId:string; locationId:string; kind:G16LocationKind;
  countedPhysicalBase:number; verified:boolean;
}>;
export type G16CutoverReservation=Readonly<{
  invoiceLineId:string; locationId:string; reservedBase:number;
  originalSourceVerified:boolean;
}>;
export type G16CutoverSku=Readonly<{
  shopId:string; productId:string; tracked:boolean;
  legacyPhysicalBase:number; legacyReservedBase:number;
  locationCounts:readonly G16CutoverLocation[];
  openReservations:readonly G16CutoverReservation[];
}>;
export type G16CutoverEvidence=Readonly<{
  shopId:string; writerFenceConfirmed:boolean;
  authorityEpoch:number; sourceEventWatermark:string;
  physicalCountEvidenceDigest:string;
  products:readonly G16CutoverSku[];
}>;
export type G16TransferStatus='REQUESTED'|'APPROVED'|'DISPATCHED'|
  'PARTIALLY_RECEIVED'|'RECEIVED'|'CANCELLED'|'RECONCILIATION_REQUIRED';
export type G16TransferRoute=Readonly<{
  shopId:string; sourceShopId:string; destinationShopId:string;
  sourceLocationId:string; destinationLocationId:string;
  sourceKind:G16LocationKind; destinationKind:G16LocationKind;
  sourceActive:boolean; destinationActive:boolean;
}>;
export type G16EventKeyClaim=Readonly<{
  shopId:string; operation:string; key:string; payloadDigest:string;
}>;
export type G16ExistingEvent=Readonly<G16EventKeyClaim & {eventId:string}>;

function deny(code:string):never {throw new Error(code);}
function nonblank(v:string,code:string):void{
  if(typeof v!=='string'||v.trim().length===0)deny(code);
}
function exact(n:number,code:string):number{
  if(!Number.isSafeInteger(n)||n<0||n>G16_MAX_BASE_UNITS)deny(code);
  return n;
}
function sumExact(a:number,b:number,code:string):number{return exact(a+b,code);}

/** A cached grant is NEVER sufficient: fetch and lock the current rows in the same posting tx. */
export function g16AssertBranchGrant(
  input:G16BranchGrantSnapshot,action:G16BranchAction
):void{
  for(const id of [input.shopId,input.branchId,input.branchShopId,input.userId])
    nonblank(id,'G16_INVALID_IDENTITY');
  if(input.shopId!==input.branchShopId)deny('G16_CROSS_SHOP_BRANCH');
  if(!input.membershipActive||!input.subscriptionActive||!input.branchActive)
    deny('G16_BRANCH_OR_MEMBERSHIP_INACTIVE');
  if(input.role==='OWNER')return;
  if(input.role!=='CASHIER')deny('G16_UNKNOWN_ROLE');
  if(action==='ADMIN'||action==='TRANSFER_APPROVE')deny('G16_OWNER_ONLY');
  if(!input.grantActive||input.grantShopId!==input.shopId||
      input.grantBranchId!==input.branchId||input.grantUserId!==input.userId)
    deny('G16_BRANCH_GRANT_REQUIRED');
  // This is only the *branch* check. Existing cashier role permissions still apply.
}

/** Rejects guesses/phantom stock before A00 cuts over the existing shop writer. */
export function g16AssertCutoverEvidence(evidence:G16CutoverEvidence):Readonly<{
  productCount:number; physicalBaseByProduct:readonly Readonly<{productId:string;physicalBase:number;reservedBase:number}>[];
}>{
  nonblank(evidence.shopId,'G16_INVALID_SHOP');
  if(!evidence.writerFenceConfirmed||!Number.isSafeInteger(evidence.authorityEpoch)||
    evidence.authorityEpoch<1)deny('G16_WRITER_FENCE_REQUIRED');
  nonblank(evidence.sourceEventWatermark,'G16_SOURCE_WATERMARK_REQUIRED');
  nonblank(evidence.physicalCountEvidenceDigest,'G16_COUNT_EVIDENCE_REQUIRED');
  const seenProducts=new Set<string>();
  const reconciled:{productId:string;physicalBase:number;reservedBase:number}[]=[];
  for(const sku of evidence.products){
    if(sku.shopId!==evidence.shopId)deny('G16_CROSS_SHOP_PRODUCT');
    nonblank(sku.productId,'G16_INVALID_PRODUCT');
    if(seenProducts.has(sku.productId))deny('G16_DUPLICATE_PRODUCT');
    seenProducts.add(sku.productId);
    const physical=exact(sku.legacyPhysicalBase,'G16_INVALID_LEGACY_PHYSICAL');
    const reserved=exact(sku.legacyReservedBase,'G16_INVALID_LEGACY_RESERVED');
    if(reserved>physical)deny('G16_INVALID_LEGACY_BALANCE');
    if(!sku.tracked){
      if(sku.locationCounts.length||sku.openReservations.length)
        deny('G16_UNTRACKED_ALLOCATION');
      reconciled.push({productId:sku.productId,physicalBase:physical,reservedBase:reserved});
      continue;
    }
    if(!sku.locationCounts.length)deny('G16_UNKNOWN_PHYSICAL_ORIGIN');
    const locations=new Map<string,{physical:number;reserved:number;kind:G16LocationKind}>();
    let locationTotal=0;
    for(const location of sku.locationCounts){
      if(location.shopId!==evidence.shopId)deny('G16_CROSS_SHOP_LOCATION');
      nonblank(location.locationId,'G16_INVALID_LOCATION');
      if(locations.has(location.locationId))deny('G16_DUPLICATE_LOCATION');
      if(!location.verified)deny('G16_UNVERIFIED_LOCATION_COUNT');
      const count=exact(location.countedPhysicalBase,'G16_INVALID_LOCATION_COUNT');
      locations.set(location.locationId,{physical:count,reserved:0,kind:location.kind});
      locationTotal=sumExact(locationTotal,count,'G16_COUNT_OVERFLOW');
    }
    if(locationTotal!==physical)deny('G16_OPENING_PHYSICAL_MISMATCH');
    let reservationTotal=0;
    const seenLines=new Set<string>();
    for(const reservation of sku.openReservations){
      nonblank(reservation.invoiceLineId,'G16_INVALID_INVOICE_LINE');
      if(seenLines.has(reservation.invoiceLineId))deny('G16_DUPLICATE_RESERVATION_LINE');
      seenLines.add(reservation.invoiceLineId);
      if(!reservation.originalSourceVerified)deny('G16_RESERVATION_ORIGIN_UNKNOWN');
      const location=locations.get(reservation.locationId);
      if(!location)deny('G16_RESERVATION_LOCATION_UNKNOWN');
      if(location.kind==='QUARANTINE')deny('G16_QUARANTINE_RESERVATION');
      const qty=exact(reservation.reservedBase,'G16_INVALID_RESERVATION');
      if(qty===0)deny('G16_EMPTY_RESERVATION');
      location.reserved=sumExact(location.reserved,qty,'G16_RESERVATION_OVERFLOW');
      g16LocationAvailable({physicalBase:location.physical,reservedBase:location.reserved});
      reservationTotal=sumExact(reservationTotal,qty,'G16_RESERVATION_OVERFLOW');
    }
    if(reservationTotal!==reserved)deny('G16_OPENING_RESERVED_MISMATCH');
    reconciled.push({productId:sku.productId,physicalBase:physical,reservedBase:reserved});
  }
  return {productCount:reconciled.length,physicalBaseByProduct:reconciled};
}

export function g16AssertTransferRoute(route:G16TransferRoute):void{
  for(const v of [route.shopId,route.sourceShopId,route.destinationShopId,
    route.sourceLocationId,route.destinationLocationId])nonblank(v,'G16_INVALID_LOCATION');
  if(route.shopId!==route.sourceShopId||route.shopId!==route.destinationShopId)
    deny('G16_CROSS_SHOP_TRANSFER');
  if(route.sourceLocationId===route.destinationLocationId)deny('G16_SAME_LOCATION_TRANSFER');
  if(!route.sourceActive||!route.destinationActive)deny('G16_INACTIVE_LOCATION');
  if(route.sourceKind==='QUARANTINE')deny('G16_QUARANTINE_DISPATCH_REQUIRES_RELEASE');
  if(route.destinationKind==='QUARANTINE')deny('G16_QUARANTINE_DESTINATION_REQUIRES_DISPOSITION');
}

/** Do not mark a transfer complete until ALL approved stock was dispatched and accounted for. */
export function g16NextTransferStatus(
  current:G16TransferStatus,progress:G16TransferProgress
):G16TransferStatus{
  if(current==='CANCELLED'||current==='RECEIVED'||current==='RECONCILIATION_REQUIRED')
    deny('G16_TERMINAL_TRANSFER');
  const pending=g16AssertProgress(progress);
  if(current==='REQUESTED'){
    if(progress.dispatchedBase!==0||progress.approvedBase!==0)
      deny('G16_REQUEST_NOT_APPROVED');
    return 'REQUESTED';
  }
  if(progress.approvedBase===0)deny('G16_APPROVAL_REQUIRED');
  if(progress.dispatchedBase===0)return 'APPROVED';
  const accounted=progress.dispatchedBase-pending;
  if(progress.dispatchedBase===progress.approvedBase&&pending===0)return 'RECEIVED';
  return accounted>0?'PARTIALLY_RECEIVED':'DISPATCHED';
}

/** Database must enforce UNIQUE(shop,operation,key) and compare digest on replay. */
export function g16CheckEventReplay(
  claim:G16EventKeyClaim,existing:G16ExistingEvent|null
):Readonly<{replay:boolean;eventId?:string}>{
  for(const v of [claim.shopId,claim.operation,claim.key,claim.payloadDigest])
    nonblank(v,'G16_INVALID_EVENT_KEY');
  if(claim.key.length>160||claim.payloadDigest.length>128)
    deny('G16_INVALID_EVENT_KEY');
  if(!existing)return {replay:false};
  if(existing.shopId!==claim.shopId||existing.operation!==claim.operation||
    existing.key!==claim.key||existing.payloadDigest!==claim.payloadDigest)
    deny('G16_IDEMPOTENCY_CONFLICT');
  nonblank(existing.eventId,'G16_INVALID_EVENT_ID');
  return {replay:true,eventId:existing.eventId};
}
