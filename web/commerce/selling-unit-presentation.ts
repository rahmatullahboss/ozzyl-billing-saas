import {formatBDT} from '../../src/money.js';
import {formatSaleQuantity,UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';

/**
 * MUS-A00-API-OWNERSHIP-MIGRATION-FREEZE-20261115.md
 * Read-only projection of frozen SellingUnitV1; never creates new unit authority.
 * New wire prices and exact factors are canonical UNSIGNED decimal strings.
 */
export type SellingUnitView={
  id:string;
  productId:string;
  code:string;
  label:string;
  baseUnitsPerUnit:string;
  retailPriceMinor:string;
  wholesalePriceMinor:string|null;
  wholesaleMinQuantity:string|null;
  parentUnitId:string|null;
  barcode:string|null;
  isDefault:boolean;
  active:boolean;
  version:number;
};
export type SellingUnitProduct={
  id:string;
  unitCode?:UnitCode;
  sellingUnits?:SellingUnitView[];
  /** Separate authenticated permission-derived UI hint, NOT part of unit catalog v1. */
  wholesaleAuthorized?:boolean;
  trackStock:boolean;
  availablePieces?:number;
  stockOnHand:number;
};
export type SellingUnitInvoiceSnapshot={
  sealedPackGroups?:import('../../shared/order-delivery-contract.js').SealedPackInvoiceGroup[];
  originalSerials?:import('../../shared/serial-invoice-print.js').OriginalInvoiceSerial[];
  originalBatches?:import('../../shared/pharmacy-invoice-print.js').OriginalInvoiceBatch[];
  quantity:string;
  unitCode?:UnitCode;
  unitPriceMinor:number; // legacy field retained unchanged
  productId?:string|null;
  sellingUnitId?:string|null;
  sellingUnitVersion?:number|null;
  sellingUnitCode?:string|null;
  sellingUnitLabel?:string|null; // optional immutable presentation label, otherwise use code
  sellingQuantity?:string|null;
  sellingFactor?:string|null;
  sellingUnitPriceMinor?:string|null; // frozen v1 decimal string
  baseStockUnits?:string|null;
  priceMode?:'RETAIL'|'WHOLESALE'|null;
};
const INTEGER=/^[1-9][0-9]*$/;
const MONEY=/^(?:0|[1-9][0-9]*)$/;
const VALID_QUANTITY=/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/;
const MAX_BASE=1_000_000_000n;
const MAX_MONEY=10_000_000_000n;
function positiveFactor(raw:unknown):raw is string{
  if(typeof raw!=='string'||!INTEGER.test(raw)||raw.length>24)return false;
  return BigInt(raw)<=MAX_BASE;
}
function safeMinor(raw:unknown):raw is string{
  if(typeof raw!=='string'||!MONEY.test(raw)||raw.length>24)return false;
  return BigInt(raw)<=MAX_MONEY;
}
function canonicalQuantity(raw:unknown):raw is string{
  return typeof raw==='string'&&VALID_QUANTITY.test(raw)&&Number(raw)>0;
}

export function activeSellingUnits(product:SellingUnitProduct):SellingUnitView[]{
  return (product.sellingUnits??[]).filter(unit=>
    unit.active===true&&unit.productId===product.id&&
    typeof unit.id==='string'&&unit.id.length>0&&
    typeof unit.label==='string'&&unit.label.trim().length>0&&
    positiveFactor(unit.baseUnitsPerUnit)&&safeMinor(unit.retailPriceMinor)&&
    Number.isSafeInteger(unit.version)&&unit.version>0);
}
export function selectedSellingUnit(product:SellingUnitProduct,unitId?:string|null):SellingUnitView|undefined{
  const list=activeSellingUnits(product);
  return list.find(unit=>unit.id===unitId)??(!unitId?list.find(unit=>unit.isDefault):undefined);
}

/** Display only. Reserved/canonical stock is never recomputed or posted here. */
export function availableInSellingUnit(baseUnits:number,unit:SellingUnitView):string|null{
  if(!Number.isSafeInteger(baseUnits)||baseUnits<0||!positiveFactor(unit.baseUnitsPerUnit))return null;
  const factor=BigInt(unit.baseUnitsPerUnit),base=BigInt(baseUnits);
  const whole=base/factor,remainder=base%factor;
  return whole.toString()+(remainder?' + '+remainder.toString()+' base':'');
}
export function sellingUnitPriceHint(unit:SellingUnitView):string{
  if(!safeMinor(unit.retailPriceMinor))return 'Price unavailable';
  return formatBDT(Number(unit.retailPriceMinor))+' / '+unit.label;
}

/**
 * Read only the posted server invoice's frozen selling-unit snapshot.
 * Historic legacy lines use original formatting; never impute new pack prices.
 */
export function receiptUnitDisplay(line:SellingUnitInvoiceSnapshot):{
  quantity:string;price:string;conversion:string;newSnapshot:boolean;valid:boolean
}{
  const newSnapshot=Boolean(
    line.sellingUnitId||line.sellingUnitVersion!=null||line.sellingUnitCode||
    line.sellingUnitLabel||line.sellingQuantity||line.sellingFactor||
    line.sellingUnitPriceMinor!=null||line.baseStockUnits||line.priceMode);
  if(!newSnapshot){
    const unit=line.unitCode??'PCS';
    return {
      quantity:formatSaleQuantity(line.quantity,unit),
      price:formatBDT(line.unitPriceMinor)+(line.unitCode&&line.unitCode!=='PCS'?' / '+UNIT_LABEL[line.unitCode]:''),
      conversion:'',newSnapshot:false,valid:true
    };
  }
  const label=line.sellingUnitLabel?.trim()||line.sellingUnitCode?.trim();
  if(!line.sellingUnitId||!line.sellingUnitCode||!label||
     !canonicalQuantity(line.sellingQuantity)||!safeMinor(line.sellingUnitPriceMinor)||
     !positiveFactor(line.sellingFactor)||
     !Number.isSafeInteger(line.sellingUnitVersion)||Number(line.sellingUnitVersion)<=0||
     !positiveFactor(line.baseStockUnits)){
    return {quantity:'Unit snapshot unavailable',price:'—',conversion:'',newSnapshot:true,valid:false};
  }
  const [whole,fraction='']=line.sellingQuantity.split('.');
  const scaledQuantity=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  const resultingMilli=scaledQuantity*BigInt(line.sellingFactor);
  if(resultingMilli%1000n!==0n||
     resultingMilli/1000n!==BigInt(line.baseStockUnits)){
    return {quantity:'Unit snapshot unavailable',price:'—',conversion:'',newSnapshot:true,valid:false};
  }
  return {
    quantity:(line.sellingQuantity.includes('.')
      ?line.sellingQuantity.replace(/0+$/,'').replace(/\.$/,'')
      :line.sellingQuantity)+' '+label,
    price:formatBDT(Number(line.sellingUnitPriceMinor))+' / '+label,
    conversion:line.sellingFactor==='1'?'':'1 '+label+' = '+line.sellingFactor+' base',
    newSnapshot:true,valid:true
  };
}

/** Distinct unit/tier cart identities are non-financial frontend projection only. */
export function sellingCartKey(productId:string,unitId?:string|null,tier:'RETAIL'|'WHOLESALE'='RETAIL'){
  return productId+'\u0000'+(unitId??'legacy')+'\u0000'+tier;
}

/** Existing Code128/QR/receipt preference system handles final printing. */
export function labelProductForSellingUnit<T extends {
  id:string;name:string;barcodeCode:string;unitPriceMinor:number;
  manufacturerBarcodes?:string[];unitCode?:UnitCode
}>(product:T,unit:SellingUnitView):T{
  if(unit.productId!==product.id||!unit.barcode?.trim())
    throw Error('A selling-unit barcode must be configured for this product');
  if(!unit.active||!positiveFactor(unit.baseUnitsPerUnit)||!safeMinor(unit.retailPriceMinor))
    throw Error('Invalid selling-unit label profile');
  return {
    ...product,
    name:product.name+' ('+unit.label+')',
    barcodeCode:unit.barcode,
    manufacturerBarcodes:[unit.barcode],
    unitPriceMinor:Number(unit.retailPriceMinor),
    unitCode:undefined
  };
}

/** Exact one-unit +/- on 0–3 decimal-place selling quantity, display only. */
export function stepSellingQuantity(raw:string,delta:-1|1):string|null{
  if(!canonicalQuantity(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const milli=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  const next=milli+BigInt(delta)*1000n;
  if(next<=0n||next>1_000_000_000n)return null;
  const integer=next/1000n,rest=next%1000n;
  return rest===0n?integer.toString():
    integer.toString()+'.'+rest.toString().padStart(3,'0').replace(/0+$/,'');
}
