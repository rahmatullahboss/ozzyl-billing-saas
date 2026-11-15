import {formatBDT} from '../../src/money.js';
import {formatSaleQuantity,UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';

/** Read-only UI projection. The backend must validate unit ID, price, tier and factor again. */
export type SellingUnitView={
  id:string;
  code:string;
  label:string;
  baseUnitsPerSellingUnit:string;
  retailPriceMinor:number;
  wholesalePriceMinor?:number|null;
  wholesaleMinQuantity?:string|null;
  /** Display only with explicit server entitlement, never inferred from role. */
  wholesaleAuthorized?:boolean;
  barcodeCode?:string|null;
  isDefault?:boolean;
  active?:boolean;
};
export type SellingUnitProduct={
  id:string;
  unitCode?:UnitCode;
  sellingUnits?:SellingUnitView[];
  trackStock:boolean;
  availablePieces?:number;
  stockOnHand:number;
};

export type SellingUnitInvoiceSnapshot={
  quantity:string;
  unitCode?:UnitCode;
  unitPriceMinor:number;
  /** The following fields must come from the posted invoice API, never the cart. */
  sellingUnitId?:string|null;
  sellingUnitCode?:string|null;
  sellingUnitLabel?:string|null;
  sellingQuantity?:string|null;
  sellingFactor?:string|null;
  sellingUnitPriceMinor?:number|null;
};
const VALID_FACTOR=/^[1-9][0-9]{0,17}$/;
const VALID_QUANTITY=/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,3})?$/;

export function activeSellingUnits(product:SellingUnitProduct):SellingUnitView[]{
  return (product.sellingUnits??[]).filter(unit=>
    unit.active!==false && typeof unit.id==='string' && unit.id.length>0 &&
    typeof unit.label==='string' && unit.label.trim().length>0 &&
    VALID_FACTOR.test(unit.baseUnitsPerSellingUnit) &&
    Number.isSafeInteger(unit.retailPriceMinor) && unit.retailPriceMinor>=0);
}

export function selectedSellingUnit(product:SellingUnitProduct,unitId?:string|null):SellingUnitView|undefined{
  const list=activeSellingUnits(product);
  return list.find(u=>u.id===unitId)??(!unitId?list.find(u=>u.isDefault):undefined);
}

/** Display an available-pack hint without rounding up or creating pack stock. */
export function availableInSellingUnit(baseUnits:number,unit:SellingUnitView):string|null{
  if(!Number.isSafeInteger(baseUnits)||baseUnits<0||!VALID_FACTOR.test(unit.baseUnitsPerSellingUnit))return null;
  const factor=BigInt(unit.baseUnitsPerSellingUnit),base=BigInt(baseUnits);
  const whole=base/factor,remainder=base%factor;
  return whole.toString()+(remainder?' + '+remainder.toString()+' base':'');
}

export function sellingUnitPriceHint(unit:SellingUnitView):string{
  return formatBDT(unit.retailPriceMinor)+' / '+unit.label;
}

/** An incomplete new immutable snapshot must never masquerade as an old piece invoice. */
export function receiptUnitDisplay(line:SellingUnitInvoiceSnapshot):{
  quantity:string;price:string;conversion:string;newSnapshot:boolean;valid:boolean
}{
  const newSnapshot=Boolean(line.sellingUnitId||line.sellingUnitCode||line.sellingUnitLabel||
    line.sellingQuantity||line.sellingFactor||line.sellingUnitPriceMinor!==undefined&&line.sellingUnitPriceMinor!==null);
  if(!newSnapshot){
    const unit=line.unitCode??'PCS';
    return {
      quantity:formatSaleQuantity(line.quantity,unit),
      price:formatBDT(line.unitPriceMinor)+(line.unitCode&&line.unitCode!=='PCS'?' / '+UNIT_LABEL[line.unitCode]:''),
      conversion:'',newSnapshot:false,valid:true
    };
  }
  const label=line.sellingUnitLabel?.trim()||line.sellingUnitCode?.trim();
  if(!line.sellingUnitId||!label||!line.sellingQuantity||!VALID_QUANTITY.test(line.sellingQuantity)||
     !Number.isSafeInteger(line.sellingUnitPriceMinor)||Number(line.sellingUnitPriceMinor)<0||
     !line.sellingFactor||!VALID_FACTOR.test(line.sellingFactor)){
    return {quantity:'Unit snapshot unavailable',price:'—',conversion:'',newSnapshot:true,valid:false};
  }
  return {
    quantity:line.sellingQuantity+' '+label,
    price:formatBDT(line.sellingUnitPriceMinor!)+' / '+label,
    conversion:line.sellingFactor==='1'?'':'1 '+label+' = '+line.sellingFactor+' base',
    newSnapshot:true,valid:true
  };
}

/** A selected pack is a distinct cart line, not another scan of the default unit. */
export function sellingCartKey(productId:string,unitId?:string|null,tier:'RETAIL'|'WHOLESALE'='RETAIL'){
  return productId+'\u0000'+(unitId??'legacy')+'\u0000'+tier;
}

/** Materialize an explicitly selected unit into the EXISTING label renderer. */
export function labelProductForSellingUnit<T extends {
  id:string;name:string;barcodeCode:string;unitPriceMinor:number;
  manufacturerBarcodes?:string[];unitCode?:UnitCode
}>(product:T,unit:SellingUnitView):T{
  if(!unit.barcodeCode||!unit.barcodeCode.trim())throw Error('A selling-unit barcode must be configured before printing its label');
  if(unit.active===false||!VALID_FACTOR.test(unit.baseUnitsPerSellingUnit)||
     !Number.isSafeInteger(unit.retailPriceMinor)||unit.retailPriceMinor<0)
    throw Error('Invalid selling-unit label profile');
  return {
    ...product,
    name:product.name+' ('+unit.label+')',
    barcodeCode:unit.barcodeCode,
    manufacturerBarcodes:[unit.barcodeCode],
    unitPriceMinor:unit.retailPriceMinor,
    unitCode:undefined
  };
}
