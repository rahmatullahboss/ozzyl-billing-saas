import {baseUnitsToQuantity,isUnitCode,type UnitCode} from '../../shared/quantity-units.js';
import {manufacturerBarcode,normalizeRetailScan,SMART_GROUP_BARCODE} from '../../shared/barcode-standards.js';
import type {SellingUnitView} from '../../src/retail/selling-unit-schema.js';

export type PurchaseScanProduct={id:string;name:string;sku:string;active:boolean;trackStock:boolean;unitCode?:UnitCode};
export type PurchaseScanReply={product?:PurchaseScanProduct;sellingUnit?:{sellingUnitCode:string;sellingFactor:string};scanGroup?:unknown};
export type PurchaseScanLine={productId:string;packageLabel:string;packQuantity:string;contentQuantity:string;unitCostText:string};

export function purchaseScanLine(reply:PurchaseScanReply):PurchaseScanLine {
  const p=reply.product;
  if(reply.scanGroup||!p?.id||!p.active||!p.trackStock||!p.unitCode||!isUnitCode(p.unitCode))
    throw Error('PURCHASE_SCAN_PRODUCT_UNAVAILABLE');
  // A product-level barcode does not prove the number of pieces in a buying pack.
  let contentQuantity='',packageLabel='';
  if(reply.sellingUnit){
    const factor=reply.sellingUnit.sellingFactor;
    if(!/^[1-9][0-9]{0,9}$/.test(factor)||Number(factor)>1_000_000_000||
       !reply.sellingUnit.sellingUnitCode)throw Error('PURCHASE_SCAN_UNIT_INVALID');
    contentQuantity=baseUnitsToQuantity(Number(factor),p.unitCode);
    packageLabel=reply.sellingUnit.sellingUnitCode;
  }
  return {productId:p.id,packageLabel,packQuantity:'1',contentQuantity,unitCostText:''};
}

export function appendPurchaseScanLine(lines:PurchaseScanLine[],line:PurchaseScanLine):PurchaseScanLine[]{
  // Do not merge lines automatically: the same medicine may have different batch/cost.
  const empty=lines.findIndex(x=>!x.productId&&!x.unitCostText);
  if(empty>=0)return lines.map((x,i)=>i===empty?line:x);
  if(lines.length>=50)throw Error('PURCHASE_SCAN_LINE_LIMIT');
  return [...lines,line];
}

// Reuse the existing optimistic-version selling-unit writer without changing its
// price, conversion, parent, or activation. Existing codes cannot be replaced here.
export function purchaseUnitBarcodeUpdate(unit:SellingUnitView,raw:string){
  const barcode=manufacturerBarcode(raw);
  if(!barcode||!unit.active||unit.isDefault||unit.barcode)throw Error('PURCHASE_UNIT_LINK_UNAVAILABLE');
  return {code:unit.code,label:unit.label,baseUnitsPerUnit:unit.baseUnitsPerUnit,
    retailPriceMinor:unit.retailPriceMinor,wholesalePriceMinor:unit.wholesalePriceMinor,
    wholesaleMinQuantity:unit.wholesaleMinQuantity,parentCode:unit.parentCode,
    barcode:barcode.code,active:unit.active,expectedVersion:unit.version,reason:'PURCHASE_BARCODE_LINK'};
}

export function purchaseScanCodes(raw:string){
  const code=raw.trim();
  if(!code||code.length>128||/[\x00-\x1f\x7f]/.test(code))throw Error('INVALID_BARCODE');
  const normal=normalizeRetailScan(code);
  if(normal&&SMART_GROUP_BARCODE.test(normal))throw Error('PURCHASE_SCAN_GROUP_UNSUPPORTED');
  return {unitCode:manufacturerBarcode(code)?.code??code,productCode:normal};
}
