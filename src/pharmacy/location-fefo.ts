import {MAX_PHARMACY_PIECES,PharmacyAllocationError,planFefoSale} from './fefo-allocation.js';

// Pure allocation against the original G16 location balance. No stock writer.
// Input must be obtained under the canonical transaction/row locks.
export type LocationBatch = Readonly<{
  shopId:string; locationId:string; productId:string; batchId:string;
  manufacturerId:string; batchNumber:string; purchaseReceiptLineId:string;
  expiresOn:string; saleablePieces:number; reservedPieces:number;
  quarantinedPieces:number; recalled:boolean;
}>;
export type LocationBalance = Readonly<{
  shopId:string; locationId:string; productId:string;
  physicalPieces:number; reservedPieces:number;
}>;
export type LocationAllocation = Readonly<{
  batchId:string; locationId:string; purchaseReceiptLineId:string;
  manufacturerId:string; batchNumber:string; expiresOn:string; pieces:number;
}>;
const fail=(code:string):never=>{throw new PharmacyAllocationError(code)};
const whole=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_PHARMACY_PIECES;

export function planLocationFefo(balance:LocationBalance,batches:ReadonlyArray<LocationBatch>,
  requestedPieces:number,today:string):ReadonlyArray<LocationAllocation>{
  if(!balance.shopId||!balance.locationId||!balance.productId||
     !whole(balance.physicalPieces)||!whole(balance.reservedPieces)||
     balance.reservedPieces>balance.physicalPieces)fail('INVALID_LOCATION_BALANCE');
  let physical=0,reserved=0;
  const seen=new Map<string,LocationBatch>();
  for(const b of batches){
    if(b.shopId!==balance.shopId||b.locationId!==balance.locationId||b.productId!==balance.productId)
      fail('BATCH_LOCATION_SCOPE_MISMATCH');
    if(!b.batchId||!b.manufacturerId||!b.batchNumber||!b.purchaseReceiptLineId||
       !whole(b.saleablePieces)||!whole(b.reservedPieces)||!whole(b.quarantinedPieces)||
       b.reservedPieces>b.saleablePieces||typeof b.recalled!=='boolean')fail('INVALID_LOCATION_BATCH');
    if(seen.has(b.batchId))fail('DUPLICATE_BATCH_ID');
    seen.set(b.batchId,b);
    physical+=b.saleablePieces+b.quarantinedPieces;
    reserved+=b.reservedPieces;
    if(!whole(physical)||!whole(reserved))fail('LOCATION_BATCH_OVERFLOW');
  }
  if(physical!==balance.physicalPieces||reserved!==balance.reservedPieces)
    fail('LOCATION_BATCH_BALANCE_DRIFT');
  const plan=planFefoSale(batches.map(b=>({batchId:b.batchId,expiresOn:b.expiresOn,
    saleablePieces:b.saleablePieces-b.reservedPieces,quarantined:false,recalled:b.recalled})),requestedPieces,today);
  return plan.map(a=>{
    const b=seen.get(a.batchId)!;
    return {...a,locationId:b.locationId,purchaseReceiptLineId:b.purchaseReceiptLineId,
      manufacturerId:b.manufacturerId,batchNumber:b.batchNumber};
  });
}
