/** Product selling UOM: independent price, one immutable canonical base-stock factor. */
export type SellingUnit={
  id:string;productId:string;label:string;baseUnitsPerUnit:number;
  unitPriceMinor:number;wholesalePriceMinor?:number|null;barcodeCode:string;active:boolean;
};
const MAX_BASE=1_000_000_000n;
export function packedSaleBaseQuantity(quantity:string,factor:number):number{
  if(!/^[1-9][0-9]{0,6}$/.test(quantity))throw Error('SALE_UNIT_WHOLE_QUANTITY_REQUIRED');
  if(!Number.isSafeInteger(factor)||factor<1||factor>1_000_000_000)
    throw Error('SALE_UNIT_FACTOR_INVALID');
  const base=BigInt(quantity)*BigInt(factor);
  if(base<1n||base>MAX_BASE)throw Error('SALE_UNIT_BASE_QUANTITY_LIMIT');
  return Number(base);
}
export function addSellingUnitToCart<T extends {
  id:string;description:string;quantity:string;price:string;
  productId?:string;saleUnitId?:string
}>(
  current:readonly T[],product:{id:string;name:string;trackStock:boolean;availablePieces?:number},
  unit:SellingUnit,step:number,nextId:()=>string
):T[]{
  if(unit.productId!==product.id||!unit.active||!Number.isSafeInteger(step)||step<1||step>1000)
    throw Error('SALE_UNIT_INVALID');
  const prior=current.find(r=>r.productId===product.id&&r.saleUnitId===unit.id);
  if(prior&&prior.price!==(unit.unitPriceMinor/100).toFixed(2))
    throw Error('SALE_UNIT_PRICE_REVIEW_REQUIRED');
  const quantity=(prior?Number(prior.quantity):0)+step;
  const base=packedSaleBaseQuantity(String(quantity),unit.baseUnitsPerUnit);
  // This is only a single-line visual guard. The canonical PostgreSQL
  // transaction checks aggregate stock across ALL basic and packaged lines.
  if(product.trackStock&&base>(product.availablePieces??0))
    throw Error('SALE_UNIT_STOCK_SHORTAGE');
  if(prior)return current.map(row=>row.id===prior.id?{...row,quantity:String(quantity)}:row);
  const next={id:nextId(),description:product.name,productId:product.id,saleUnitId:unit.id,
    quantity:String(step),price:(unit.unitPriceMinor/100).toFixed(2)} as T;
  const empty=current.find(row=>!row.description.trim()&&!row.productId);
  if(empty)return current.map(row=>row.id===empty.id?{...row,...next,id:row.id}:row);
  return [...current,next];
}
