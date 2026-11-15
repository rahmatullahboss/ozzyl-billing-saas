import {UNIT_SCALE, isUnitCode, type UnitCode} from './quantity-units.js';

/**
 * P0 multi-unit arithmetic foundation. This module is intentionally pure:
 * no authorization, invoice posting, stock mutation or feature activation.
 *
 * catalog_products.stock_on_hand remains the only fungible physical stock balance.
 * Factors are exact integer canonical units (piece, gram, ml, millimetre).
 * A product's existing unit_code is its default selling unit, NOT necessarily
 * the smallest possible base unit (e.g. KG is 1,000 grams).
 */
export type SellingPriceMode='RETAIL'|'WHOLESALE';
export type SellingUnitDefinition={
  code:string;
  label:string;
  baseUnitsPerUnit:string;
  retailPriceMinor:string;
  wholesalePriceMinor?:string|null;
  wholesaleMinQuantity?:string|null;
  parentCode?:string|null;
  barcode?:string|null;
  active?:boolean;
};
export type NormalizedSellingUnit={
  code:string;
  label:string;
  baseUnitsPerUnit:string;
  retailPriceMinor:string;
  wholesalePriceMinor:string|null;
  wholesaleMinQuantity:string|null;
  parentCode:string|null;
  barcode:string|null;
  active:boolean;
};
export type SellingUnitQuote={
  code:string;
  quantity:string;
  baseStockUnits:string;
  unitPriceMinor:string;
  lineTotalMinor:string;
  priceMode:SellingPriceMode;
};

const MAX_BASE=1_000_000_000n;
const MAX_UNIT_PRICE=10_000_000_000n;
const MAX_LINE_TOTAL=10_000_000_000n;
const CODE=/^[A-Z][A-Z0-9_-]{0,19}$/;
const DECIMAL=/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/;

function positiveInteger(raw:string,field:string,limit:bigint):bigint{
  if(typeof raw!=='string'||!/^[1-9][0-9]*$/.test(raw))
    throw new RangeError(field+'_INVALID');
  const value=BigInt(raw);
  if(value>limit)throw new RangeError(field+'_LIMIT');
  return value;
}
function minorMoney(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]*)$/.test(raw))
    throw new RangeError(field+'_INVALID');
  const value=BigInt(raw);
  if(value>MAX_UNIT_PRICE)throw new RangeError(field+'_LIMIT');
  return value;
}
function milliQuantity(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!DECIMAL.test(raw))
    throw new RangeError(field+'_INVALID');
  const [whole,decimal='']=raw.split('.');
  const value=BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0'));
  if(value===0n)throw new RangeError(field+'_ZERO');
  return value;
}
function unitCode(raw:string):string{
  if(typeof raw!=='string')throw new RangeError('SELLING_UNIT_CODE_INVALID');
  const code=raw.trim().toUpperCase();
  if(!CODE.test(code))throw new RangeError('SELLING_UNIT_CODE_INVALID');
  return code;
}
function canonicalQty(milli:bigint):string{
  const whole=milli/1000n, fractional=milli%1000n;
  return fractional===0n?whole.toString():whole+'.'+fractional.toString().padStart(3,'0').replace(/0+$/,'');
}
function normalizedBarcode(raw:string|null|undefined):string|null{
  if(raw==null)return null;
  if(typeof raw!=='string')throw new RangeError('SELLING_UNIT_BARCODE_INVALID');
  const value=raw.trim();
  if(value.length>128||/[\x00-\x1f\x7f]/.test(value))
    throw new RangeError('SELLING_UNIT_BARCODE_INVALID');
  return value||null;
}

/**
 * Validates a per-product unit group before any SQL is executed. The mandatory
 * default profile retains the legacy product sale price, and uses UNIT_SCALE
 * to map its sale unit to canonical stock. Returns the complete profiles.
 *
 * This DOES NOT establish shop-wide barcode uniqueness, locking, RLS, or
 * historical price immutability; those are mandatory server/DB responsibilities.
 */
export function defineSellingUnits(input:{
  defaultUnitCode:UnitCode;
  defaultRetailPriceMinor:string;
  extraUnits:readonly SellingUnitDefinition[];
}):readonly NormalizedSellingUnit[]{
  if(!isUnitCode(input.defaultUnitCode))throw new RangeError('DEFAULT_UNIT_INVALID');
  if(!Array.isArray(input.extraUnits)||input.extraUnits.length>24)
    throw new RangeError('SELLING_UNIT_COUNT_INVALID');

  const baseCode=input.defaultUnitCode;
  const baseline:NormalizedSellingUnit={
    code:baseCode,label:baseCode,
    baseUnitsPerUnit:String(UNIT_SCALE[baseCode]),
    retailPriceMinor:minorMoney(input.defaultRetailPriceMinor,'DEFAULT_PRICE').toString(),
    wholesalePriceMinor:null,wholesaleMinQuantity:null,
    parentCode:null,barcode:null,active:true
  };
  const all:NormalizedSellingUnit[]=[baseline];
  const keys=new Set<string>([baseCode]);

  for(const row of input.extraUnits){
    const code=unitCode(row.code);
    if(keys.has(code))throw new RangeError('SELLING_UNIT_DUPLICATE');
    keys.add(code);
    const label=row.label?.trim();
    if(typeof label!=='string'||label.length===0||label.length>60)
      throw new RangeError('SELLING_UNIT_LABEL_INVALID');
    const factor=positiveInteger(row.baseUnitsPerUnit,'SELLING_UNIT_FACTOR',MAX_BASE);
    const retail=minorMoney(row.retailPriceMinor,'SELLING_UNIT_PRICE');
    const hasWholesale=row.wholesalePriceMinor!=null;
    const wholesale=hasWholesale?minorMoney(row.wholesalePriceMinor!,'WHOLESALE_PRICE'):null;
    const threshold=row.wholesaleMinQuantity==null?null:milliQuantity(row.wholesaleMinQuantity,'WHOLESALE_THRESHOLD');
    if((wholesale===null)!==(threshold===null))
      throw new RangeError('WHOLESALE_PRICE_THRESHOLD_PAIR_REQUIRED');
    const parent=row.parentCode==null?null:unitCode(row.parentCode);
    if(parent===code)throw new RangeError('SELLING_UNIT_PARENT_CYCLE');
    all.push({
      code,label,baseUnitsPerUnit:factor.toString(),
      retailPriceMinor:retail.toString(),
      wholesalePriceMinor:wholesale?.toString()??null,
      wholesaleMinQuantity:threshold===null?null:canonicalQty(threshold),
      parentCode:parent,barcode:normalizedBarcode(row.barcode),
      active:row.active!==false
    });
  }

  const byCode=new Map(all.map(x=>[x.code,x]));
  const barcodes=new Set<string>();
  for(const row of all){
    if(row.barcode){
      if(barcodes.has(row.barcode))throw new RangeError('SELLING_UNIT_BARCODE_DUPLICATE');
      barcodes.add(row.barcode);
    }
    if(row.parentCode){
      const parent=byCode.get(row.parentCode);
      if(!parent)throw new RangeError('SELLING_UNIT_PARENT_MISSING');
      const parentFactor=BigInt(parent.baseUnitsPerUnit);
      const ownFactor=BigInt(row.baseUnitsPerUnit);
      if(ownFactor<=parentFactor||ownFactor%parentFactor!==0n)
        throw new RangeError('SELLING_UNIT_PARENT_RATIO_INVALID');
    }
  }
  return Object.freeze(all.map(row=>Object.freeze(row)));
}

/**
 * Price is quoted per SELECTED selling unit, but stock is always calculated
 * in canonical base units. Wholesale eligibility is a server-trusted decision;
 * callers MUST NOT pass a browser-supplied flag without role checks.
 */
export function quoteSellingUnit(input:{
  unit:NormalizedSellingUnit;
  quantity:string;
  mode?:SellingPriceMode;
  wholesaleAuthorized?:boolean;
}):SellingUnitQuote{
  const {unit}=input;
  if(unit.active!==true)throw new RangeError('SELLING_UNIT_INACTIVE');
  const factor=positiveInteger(unit.baseUnitsPerUnit,'SELLING_UNIT_FACTOR',MAX_BASE);
  const milli=milliQuantity(input.quantity,'SELLING_QUANTITY');
  const totalBase=factor*milli;
  if(totalBase%1000n!==0n)
    throw new RangeError('FRACTIONAL_BASE_UNIT_NOT_SUPPORTED');
  const stockUnits=totalBase/1000n;
  if(stockUnits<1n||stockUnits>MAX_BASE)throw new RangeError('SELLING_STOCK_LIMIT');

  const mode=input.mode??'RETAIL';
  if(mode!=='RETAIL'&&mode!=='WHOLESALE')throw new RangeError('SELLING_PRICE_MODE_INVALID');
  let unitPrice=minorMoney(unit.retailPriceMinor,'SELLING_UNIT_PRICE');
  if(mode==='WHOLESALE'){
    if(input.wholesaleAuthorized!==true)throw new RangeError('WHOLESALE_UNAUTHORIZED');
    if(unit.wholesalePriceMinor===null||unit.wholesaleMinQuantity===null)
      throw new RangeError('WHOLESALE_NOT_CONFIGURED');
    if(milli<milliQuantity(unit.wholesaleMinQuantity,'WHOLESALE_THRESHOLD'))
      throw new RangeError('WHOLESALE_MIN_QUANTITY');
    unitPrice=minorMoney(unit.wholesalePriceMinor,'WHOLESALE_PRICE');
  }
  // Existing billing's line-level positive-value half-up poisha rounding.
  // Discounts, tax, commissions and payment totals MUST remain on canonical
  // server posting, not be independently recalculated by the client.
  const totalMinor=(unitPrice*milli+500n)/1000n;
  if(totalMinor>MAX_LINE_TOTAL)throw new RangeError('SELLING_TOTAL_LIMIT');
  return Object.freeze({
    code:unit.code,quantity:canonicalQty(milli),
    baseStockUnits:stockUnits.toString(),
    unitPriceMinor:unitPrice.toString(),
    lineTotalMinor:totalMinor.toString(),
    priceMode:mode
  });
}
