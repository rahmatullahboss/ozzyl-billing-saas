/** Pure policy reused by public buyer requests and owner acceptance.
 * Orders remain requests until existing tracked-order creates its canonical invoice.
 */
export type ShopSellableProduct={
  active:boolean;published:boolean;unitCode:string;trackStock:boolean;
  stockOnHand:number;reservedPieces:number;
};
/** Admin presentation distinguishes a saved publish flag from public visibility.
 * A sold-out product may still appear in the public catalog. */
export function storefrontPublicationState(product:Pick<ShopSellableProduct,'active'|'published'|'unitCode'>,storeEnabled:boolean){
  const reason=!product.active?'INACTIVE':product.unitCode!=='PCS'?'UNSUPPORTED_UNIT':!product.published?'UNPUBLISHED':!storeEnabled?'STORE_DISABLED':'VISIBLE';
  return {reason,canToggle:product.published||(product.active&&product.unitCode==='PCS')} as const;
}
export type StorefrontAvailability='PRODUCT_UNAVAILABLE'|'INSUFFICIENT_STOCK'|'INVALID_QUANTITY'|null;
export function storefrontAvailability(product:ShopSellableProduct,quantity:number):StorefrontAvailability{
  if(!product.active||!product.published||product.unitCode!=='PCS')
    return 'PRODUCT_UNAVAILABLE';
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>25)
    return 'INVALID_QUANTITY';
  if(product.trackStock){
    if(!Number.isSafeInteger(product.stockOnHand)||
       !Number.isSafeInteger(product.reservedPieces)||
       product.stockOnHand<0||product.reservedPieces<0||
       product.reservedPieces>product.stockOnHand||
       product.stockOnHand-product.reservedPieces<quantity)
      return 'INSUFFICIENT_STOCK';
  }
  return null;
}
export function storefrontQuoteMinor(lines:readonly {unitPriceMinor:number;quantity:number}[]):number{
  if(lines.length===0||lines.length>20)throw Error('INVALID_CART');
  let sum=0n;
  let count=0;
  for(const line of lines){
    if(!Number.isSafeInteger(line.unitPriceMinor)||line.unitPriceMinor<0||
      line.unitPriceMinor>10_000_000_000||
      !Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>25)
      throw Error('INVALID_LINE');
    count+=line.quantity;
    sum+=BigInt(line.unitPriceMinor)*BigInt(line.quantity);
  }
  if(count>50||sum<=0n||sum>1000000000000n)
    throw Error('INVALID_TOTAL');
  return Number(sum);
}
