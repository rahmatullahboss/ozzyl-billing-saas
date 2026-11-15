import {formatSaleQuantity,UNIT_LABEL,type UnitCode} from '../shared/quantity-units.js';

/** Presentation only: immutable sale unit label, never recalculates invoice money. */
export type SellingDisplayLine={
  quantity:string;unitCode?:UnitCode;sellingUnitCode?:string|null
};
export function sellingQuantityLabel(line:SellingDisplayLine):string{
  if(line.sellingUnitCode)return line.quantity+' '+line.sellingUnitCode;
  return formatSaleQuantity(line.quantity,line.unitCode??'PCS');
}
export function sellingPriceSuffix(line:Pick<SellingDisplayLine,'unitCode'|'sellingUnitCode'>):string{
  if(line.sellingUnitCode)return ' / '+line.sellingUnitCode;
  return line.unitCode&&line.unitCode!=='PCS'?' / '+UNIT_LABEL[line.unitCode]:'';
}
function thousandths(text:string):bigint{
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(text))throw Error('INVALID_DISPLAY_QUANTITY');
  const [whole,fraction='']=text.split('.');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
export function remainingSellingQuantity(original:string,delivered:string):string{
  const difference=thousandths(original)-thousandths(delivered);
  if(difference<0n)throw Error('OVER_DELIVERY');
  return String(difference/1000n)+(difference%1000n===0n?'':'.'+String(difference%1000n).padStart(3,'0').replace(/0+$/,''));
}
