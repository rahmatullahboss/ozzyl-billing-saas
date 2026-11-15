/**
 * Pure P1 priced mixed-bundle planning for EXISTING catalog products.
 * A bundle is a recipe, not a second physical stock balance.
 * This module does not perform payment, stock reservation or an invoice write.
 * The server must authorize and snapshot each component/profile, then lock all
 * distinct product rows in sorted order in the canonical order transaction.
 */
export type BundleComponentInput={
  productId:string;
  sellingUnitCode:string;
  quantityPerBundle:string;
  baseUnitsPerSellingUnit:string;
};
export type BundlePlan={
  bundleQuantity:string;
  unitPriceMinor:string;
  lineTotalMinor:string;
  components:readonly {
    productId:string;
    sellingUnitCode:string;
    quantityPerBundle:string;
    baseUnitsPerSellingUnit:string;
    totalBaseUnits:string;
  }[];
  stockTotals:readonly {productId:string;totalBaseUnits:string}[];
};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BASE=1_000_000_000n;
const MAX_PRICE=10_000_000_000n;
function positiveNat(raw:string,field:string,limit:bigint):bigint{
  if(typeof raw!=='string'||!/^[1-9][0-9]*$/.test(raw))
    throw new RangeError(field+'_INVALID');
  const n=BigInt(raw);
  if(n>limit)throw new RangeError(field+'_LIMIT');
  return n;
}
function positiveDecimalMilli(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(raw))
    throw new RangeError(field+'_INVALID');
  const [whole,fraction='']=raw.split('.');
  const n=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  if(n===0n)throw new RangeError(field+'_ZERO');
  return n;
}
function normalQty(milli:bigint):string{
  return milli%1000n===0n?(milli/1000n).toString():
    (milli/1000n)+'.'+(milli%1000n).toString().padStart(3,'0').replace(/0+$/,'');
}
export function planMixedBundle(input:{
  bundleQuantity:string;
  unitPriceMinor:string;
  components:readonly BundleComponentInput[];
}):BundlePlan{
  const count=positiveNat(input.bundleQuantity,'BUNDLE_QUANTITY',1_000_000n);
  if(typeof input.unitPriceMinor!=='string'||!/^(0|[1-9][0-9]*)$/.test(input.unitPriceMinor))
    throw new RangeError('BUNDLE_PRICE_INVALID');
  const price=BigInt(input.unitPriceMinor);
  if(price>MAX_PRICE||price*count>MAX_PRICE)
    throw new RangeError('BUNDLE_PRICE_LIMIT');
  if(!Array.isArray(input.components)||input.components.length===0||input.components.length>50)
    throw new RangeError('BUNDLE_COMPONENT_COUNT_INVALID');

  const byProduct=new Map<string,bigint>();
  const ids=new Set<string>();
  const details=input.components.map(row=>{
    if(typeof row.productId!=='string'||!UUID.test(row.productId))
      throw new RangeError('BUNDLE_PRODUCT_INVALID');
    if(typeof row.sellingUnitCode!=='string'||!(/^[A-Z][A-Z0-9_-]{0,19}$/).test(row.sellingUnitCode))
      throw new RangeError('BUNDLE_UNIT_INVALID');
    const itemKey=row.productId.toLowerCase()+':'+row.sellingUnitCode;
    if(ids.has(itemKey))throw new RangeError('BUNDLE_COMPONENT_DUPLICATE');
    ids.add(itemKey);
    const unitQty=positiveDecimalMilli(row.quantityPerBundle,'BUNDLE_COMPONENT_QUANTITY');
    const factor=positiveNat(row.baseUnitsPerSellingUnit,'BUNDLE_COMPONENT_FACTOR',MAX_BASE);
    const numerator=count*unitQty*factor;
    if(numerator%1000n!==0n)
      throw new RangeError('BUNDLE_COMPONENT_FRACTIONAL_BASE');
    const base=numerator/1000n;
    if(base>MAX_BASE)throw new RangeError('BUNDLE_COMPONENT_BASE_LIMIT');
    const id=row.productId.toLowerCase();
    const total=(byProduct.get(id)??0n)+base;
    if(total>MAX_BASE)throw new RangeError('BUNDLE_PRODUCT_STOCK_LIMIT');
    byProduct.set(id,total);
    return Object.freeze({
      productId:id,sellingUnitCode:row.sellingUnitCode,
      quantityPerBundle:normalQty(unitQty),
      baseUnitsPerSellingUnit:factor.toString(),
      totalBaseUnits:base.toString()
    });
  });
  return Object.freeze({
    bundleQuantity:count.toString(),
    unitPriceMinor:price.toString(),
    lineTotalMinor:(count*price).toString(),
    components:Object.freeze(details),
    // All PostgreSQL product row locks MUST follow this total ordering.
    stockTotals:Object.freeze([...byProduct.entries()].sort(([a],[b])=>a.localeCompare(b))
      .map(([productId,total])=>Object.freeze({productId,totalBaseUnits:total.toString()})))
  });
}
