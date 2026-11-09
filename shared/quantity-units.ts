/** Exact inventory units: piece, gram, millilitre or millimetre. No floating point in mutations. */
export const UNIT_SCALE={PCS:1,KG:1000,G:1,L:1000,ML:1,M:1000,CM:10} as const;
export type UnitCode=keyof typeof UNIT_SCALE;
export const UNIT_LABEL:Record<UnitCode,string>={PCS:'পিস',KG:'কেজি',G:'গ্রাম',L:'লিটার',ML:'মিলিলিটার',M:'মিটার',CM:'সেন্টিমিটার'};
export function isUnitCode(value:string):value is UnitCode{return Object.prototype.hasOwnProperty.call(UNIT_SCALE,value);}
export function quantityToBaseUnits(quantity:string,unit:UnitCode):number{
  if(!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(quantity))
    throw new Error('INVALID_STOCK_QUANTITY');
  const [whole,fraction='']=quantity.split('.');
  const mills=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  const scaled=mills*BigInt(UNIT_SCALE[unit]);
  if(scaled%1000n!==0n)throw new Error('STOCK_BASE_PRECISION');
  const n=scaled/1000n;
  if(n<0n||n>1000000000n)throw new Error('STOCK_QUANTITY_LIMIT');
  return Number(n);
}
export function baseUnitsToQuantity(units:number,unit:UnitCode):string{
  if(!Number.isSafeInteger(units)||units<0)throw new Error('INVALID_STOCK_UNITS');
  const scale=UNIT_SCALE[unit];
  const whole=Math.floor(units/scale);
  const rest=units%scale;
  if(rest===0)return String(whole);
  const decimals=String(rest).padStart(String(scale).length-1,'0').replace(/0+$/,'');
  return String(whole)+'.'+decimals;
}
export function formatStockQuantity(units:number,unit:UnitCode):string{
  return baseUnitsToQuantity(units,unit)+' '+UNIT_LABEL[unit];
}
export function formatSaleQuantity(quantity:string,unit:UnitCode):string{
  if(unit==='PCS')return quantity;
  const base=quantityToBaseUnits(quantity,unit);
  if(unit==='KG'&&base<1000)return base+' গ্রাম';
  if(unit==='L'&&base<1000)return base+' মিলিলিটার';
  if(unit==='M'&&base<1000)return base%10===0?base/10+' সেন্টিমিটার':base+' মিলিমিটার';
  return baseUnitsToQuantity(base,unit)+' '+UNIT_LABEL[unit];
}
export function defaultCartQuantity(unit:UnitCode):string{
  return unit==='KG'||unit==='L'||unit==='M'?'0.1':'1';
}
