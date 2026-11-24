/**
 * Client-side cart feedback only. Server-side transactional stock checks remain authoritative.
 * Aggregate ALL matching product rows rather than trusting only the first matching line.
 */
import {quantityToBaseUnits,defaultCartQuantity,formatStockQuantity,type UnitCode} from '../../shared/quantity-units.js';
export type CartProductLine = {productId?:string;quantity:string};
export type CartProductStock = {id:string;name:string;trackStock:boolean;stockOnHand:number;availablePieces?:number;reservedPieces?:number;unitCode?:UnitCode};

/** Stock reserved for tracked orders must not be presented as available for immediate sale. */
export function availableStock(product:CartProductStock):number {
  if(!product.trackStock)return Number.POSITIVE_INFINITY;
  const available=product.availablePieces??(product.stockOnHand-(product.reservedPieces??0));
  if(!Number.isSafeInteger(available)||available<0)return 0;
  return available;
}

export function hasRoomForOne(rows:readonly CartProductLine[],product:CartProductStock):boolean {
  if(!product.trackStock)return true;
  const available=availableStock(product);
  const unit=product.unitCode??'PCS';
  const next=quantityToBaseUnits(defaultCartQuantity(unit),unit);
  if(available<next)return false;
  let selected=0;
  for(const row of rows){
    if(row.productId!==product.id)continue;
    let qty:number;
    try{qty=quantityToBaseUnits(row.quantity,unit);}catch{return false;}
    if(qty<=0)return false;
    selected+=qty;
    if(!Number.isSafeInteger(selected)||selected+next>available)return false;
  }
  return selected+next<=available;
}

/** An unfilled draft row is reusable by a barcode scan; extra rows must respect
 * the same fifty-line invoice bound as the server. Existing unit scans may
 * increment an already-present line without consuming a slot. */
export function scannedLinesFitCart(
  rows:readonly {productId?:string;description:string}[],newLines:number,maxLines=50
):boolean {
  if(!Number.isSafeInteger(newLines)||newLines<1||
     !Number.isSafeInteger(maxLines)||maxLines<1)return false;
  const reusable=rows.some(row=>!row.productId&&!row.description.trim())?1:0;
  return rows.length+newLines-reusable<=maxLines;
}

export const stockLimitError=(product:CartProductStock)=>
  'পর্যাপ্ত স্টক নেই: '+product.name+' — বিক্রির জন্য আছে '+formatStockQuantity(availableStock(product),product.unitCode??'PCS')+'। বিলে যোগ করা পরিমাণ কমান।';
