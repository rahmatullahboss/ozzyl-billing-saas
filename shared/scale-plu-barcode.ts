import {UNIT_SCALE, type UnitCode} from './quantity-units.js';

/**
 * Retailer-specific EAN-13 scale label. Configurations MUST come from the
 * authenticated shop, not from the scanned code or a client request.
 * This parser does not select a product, price a sale, or mutate inventory.
 */
export type ScaleBarcodeFormat=Readonly<{
  prefix:string;
  pluDigits:number;
  valueDigits:number;
  valueKind:'WEIGHT'|'PRICE';
  valueDecimals:number;
  unitCode?:Exclude<UnitCode,'PCS'>;
  maxBaseUnits?:string;
}>;
export type ScaleBarcodeResult=Readonly<{
  formatPrefix:string;
  plu:string;
  valueKind:'WEIGHT'|'PRICE';
  quantity:string|null;
  unitCode:Exclude<UnitCode,'PCS'>|null;
  baseUnits:string|null;
  embeddedPriceMinor:string|null; // ADVISORY ONLY: never an authorized sale price
}>;
export class ScaleBarcodeError extends RangeError {
  readonly code:string;
  constructor(code:string){super(code);this.name='ScaleBarcodeError';this.code=code;}
}
function fail(code:string):never{throw new ScaleBarcodeError(code);}
const MAX_BASE=1_000_000_000n;
const MAX_MONEY=10_000_000_000n;
const UNIT_CODES=new Set<string>(['KG','G','L','ML','M','CM']);
function validateFormat(format:ScaleBarcodeFormat):void{
  if(!format||typeof format.prefix!=='string'||!/^[0-9]{2,4}$/.test(format.prefix)||
    !Number.isSafeInteger(format.pluDigits)||format.pluDigits<3||format.pluDigits>7||
    !Number.isSafeInteger(format.valueDigits)||format.valueDigits<3||format.valueDigits>7||
    format.prefix.length+format.pluDigits+format.valueDigits!==12)
    fail('SCALE_FORMAT_INVALID');
  if(format.valueKind!=='WEIGHT'&&format.valueKind!=='PRICE')fail('SCALE_VALUE_KIND_INVALID');
  if(!Number.isSafeInteger(format.valueDecimals)||format.valueDecimals<0||format.valueDecimals>3)
    fail('SCALE_DECIMALS_INVALID');
  if(format.valueKind==='WEIGHT'&&!UNIT_CODES.has(format.unitCode??''))
    fail('SCALE_WEIGHT_UNIT_INVALID');
  if(format.valueKind==='PRICE'&&format.unitCode!==undefined)
    fail('SCALE_PRICE_UNIT_FORBIDDEN');
  if(format.maxBaseUnits!==undefined&&
    (!/^[1-9][0-9]*$/.test(format.maxBaseUnits)||BigInt(format.maxBaseUnits)>MAX_BASE))
    fail('SCALE_BASE_LIMIT_INVALID');
}
/** EAN-13 check digit computed from 12 data digits. */
export function scaleEan13CheckDigit(data12:string):string{
  if(typeof data12!=='string'||!/^[0-9]{12}$/.test(data12))fail('SCALE_CODE_INVALID');
  let sum=0;
  for(let i=0;i<12;i++)sum+=Number(data12[i])*(i%2===0?1:3);
  return String((10-sum%10)%10);
}
function canonicalDecimal(n:bigint,decimals:number):string{
  const denominator=10n**BigInt(decimals);
  const whole=n/denominator;
  if(decimals===0)return whole.toString();
  const fractional=(n%denominator).toString().padStart(decimals,'0').replace(/0+$/,'');
  return fractional?whole+'.'+fractional:whole.toString();
}
export function parseScaleBarcode(
 barcode:string,formats:readonly ScaleBarcodeFormat[]
):ScaleBarcodeResult{
  if(typeof barcode!=='string'||!/^[0-9]{13}$/.test(barcode))fail('SCALE_CODE_INVALID');
  if(scaleEan13CheckDigit(barcode.slice(0,12))!==barcode.slice(12))
    fail('SCALE_CHECKSUM_INVALID');
  if(!Array.isArray(formats)||formats.length===0||formats.length>32)
    fail('SCALE_FORMATS_INVALID');
  for(const f of formats)validateFormat(f);
  const matched=formats.filter(f=>barcode.startsWith(f.prefix));
  if(matched.length===0)fail('SCALE_PREFIX_NOT_CONFIGURED');
  if(matched.length!==1)fail('SCALE_AMBIGUOUS_PREFIX');
  const f=matched[0];
  const plu=barcode.slice(f.prefix.length,f.prefix.length+f.pluDigits);
  const value=BigInt(barcode.slice(f.prefix.length+f.pluDigits,12));
  if(value===0n)fail('SCALE_ZERO_VALUE');
  const divider=10n**BigInt(f.valueDecimals);
  if(f.valueKind==='PRICE'){
    // EAN price is informational. Checkout MUST reprice the resolved unit on
    // the server; a price-only code is never proof of weighed quantity.
    const numerator=value*100n;
    if(numerator%divider!==0n)fail('SCALE_PRICE_PRECISION_INVALID');
    const minor=numerator/divider;
    if(minor>MAX_MONEY)fail('SCALE_PRICE_OVERFLOW');
    return Object.freeze({
      formatPrefix:f.prefix,plu,valueKind:'PRICE',
      quantity:null,unitCode:null,baseUnits:null,
      embeddedPriceMinor:minor.toString()
    });
  }
  const unit=f.unitCode as Exclude<UnitCode,'PCS'>;
  const scale=BigInt(UNIT_SCALE[unit]);
  const numerator=value*scale;
  if(numerator%divider!==0n)fail('SCALE_BASE_PRECISION_INVALID');
  const base=numerator/divider;
  if(base>MAX_BASE||base>BigInt(f.maxBaseUnits??MAX_BASE.toString()))
    fail('SCALE_BASE_OVERFLOW');
  return Object.freeze({
    formatPrefix:f.prefix,plu,valueKind:'WEIGHT',
    quantity:canonicalDecimal(value,f.valueDecimals),
    unitCode:unit,baseUnits:base.toString(),embeddedPriceMinor:null
  });
}
/**
 * Match PLU to a server-resolved, tenant-locked catalog binding. A scanned PLU
 * alone is not an authenticated product identifier.
 */
export function assertScaleProductBinding(
 result:ScaleBarcodeResult,lockedPlu:string,stockUnitCode:UnitCode
):void{
  if(!lockedPlu||result.plu!==lockedPlu)fail('SCALE_PRODUCT_MISMATCH');
  if(result.valueKind==='WEIGHT'&&result.unitCode!==stockUnitCode)
    fail('SCALE_UNIT_MISMATCH');
}
/** Price-only codes need an independent trusted quantity; embedded price is
 * checked against server money but is never used to override it.
 */
export function assertEmbeddedPriceMatchesServer(
 result:ScaleBarcodeResult,authorizedLineTotalMinor:string
):void{
  if(!/^(0|[1-9][0-9]*)$/.test(authorizedLineTotalMinor)||
    BigInt(authorizedLineTotalMinor)>MAX_MONEY)
    fail('SCALE_AUTHORIZED_PRICE_INVALID');
  if(result.valueKind!=='PRICE')fail('SCALE_PRICE_CODE_REQUIRED');
  if(result.embeddedPriceMinor!==authorizedLineTotalMinor)
    fail('SCALE_PRICE_MISMATCH');
}
