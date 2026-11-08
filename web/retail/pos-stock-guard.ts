/**
 * Client-side cart feedback only. Server-side transactional stock checks remain authoritative.
 * Aggregate ALL matching product rows rather than trusting only the first matching line.
 */
export type CartProductLine = {productId?:string;quantity:string};
export type CartProductStock = {id:string;name:string;trackStock:boolean;stockOnHand:number};

export function hasRoomForOne(rows:readonly CartProductLine[],product:CartProductStock):boolean {
  if(!product.trackStock)return true;
  if(!Number.isSafeInteger(product.stockOnHand)||product.stockOnHand<1)return false;
  let selected=0;
  for(const row of rows){
    if(row.productId!==product.id)continue;
    const n=Number(row.quantity);
    if(!Number.isFinite(n)||n<0)return false;
    selected+=n;
    if(!Number.isFinite(selected)||selected+1>product.stockOnHand)return false;
  }
  return selected+1<=product.stockOnHand;
}

export const stockLimitError=(product:CartProductStock)=>
  'পর্যাপ্ত স্টক নেই: '+product.name+' — আছে '+product.stockOnHand+' পিস। বিলে যোগ করা পরিমাণ কমান।';
