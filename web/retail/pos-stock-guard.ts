/**
 * Client-side cart feedback only. Server-side transactional stock checks remain authoritative.
 * Aggregate ALL matching product rows rather than trusting only the first matching line.
 */
export type CartProductLine = {productId?:string;quantity:string};
export type CartProductStock = {id:string;name:string;trackStock:boolean;stockOnHand:number;availablePieces?:number;reservedPieces?:number};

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
  if(available<1)return false;
  let selected=0;
  for(const row of rows){
    if(row.productId!==product.id)continue;
    const n=Number(row.quantity);
    if(!Number.isFinite(n)||n<0)return false;
    selected+=n;
    if(!Number.isFinite(selected)||selected+1>available)return false;
  }
  return selected+1<=available;
}

export const stockLimitError=(product:CartProductStock)=>
  'পর্যাপ্ত স্টক নেই: '+product.name+' — বিক্রির জন্য আছে '+availableStock(product)+' পিস। বিলে যোগ করা পরিমাণ কমান।';
