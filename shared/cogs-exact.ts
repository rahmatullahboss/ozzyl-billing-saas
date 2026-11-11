import {isUnitCode,quantityToBaseUnits, type UnitCode} from './quantity-units.js';

/** Monetary values are canonical decimal strings in integer BDT poisha. */
export const COGS_MAX_MONEY=BigInt(Number.MAX_SAFE_INTEGER);
export const COGS_MAX_BASE_UNITS=1_000_000_000n;
export function cogsUnsigned(value:string,name:string,max:bigint=COGS_MAX_MONEY):bigint{
  if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))throw new RangeError(name+' must be canonical unsigned integer');
  const n=BigInt(value);
  if(n>max)throw new RangeError(name+' exceeds exact bound');
  return n;
}
export function cogsPositive(value:string,name:string,max:bigint=COGS_MAX_BASE_UNITS):bigint{
  const n=cogsUnsigned(value,name,max);
  if(n===0n)throw new RangeError(name+' must be positive');
  return n;
}
export function cogsSafeMoney(value:bigint,name:string):string{
  if(value<0n||value>COGS_MAX_MONEY)throw new RangeError(name+' exceeds exact money bound');
  return value.toString();
}
export function cogsHalfUp(numerator:bigint,denominator:bigint):bigint{
  if(numerator<0n||denominator<=0n)throw new RangeError('invalid half-up operands');
  return (2n*numerator+denominator)/(2n*denominator);
}
const families:Record<UnitCode,string>={PCS:'piece',KG:'mass',G:'mass',L:'volume',ML:'volume',M:'length',CM:'length'};
export function cogsQuantityBase(quantity:string,unit:UnitCode):bigint{
  if(!isUnitCode(unit))throw new RangeError('unknown unit code');
  return BigInt(quantityToBaseUnits(quantity,unit));
}
export function cogsVerifiedLineBase(quantity:string,saleUnit:UnitCode,productUnit:UnitCode,expectedBase:string):bigint{
  if(!isUnitCode(saleUnit)||!isUnitCode(productUnit)||families[saleUnit]!==families[productUnit])
    throw new RangeError('unit dimension mismatch');
  const actual=cogsQuantityBase(quantity,saleUnit);
  if(actual===0n||actual!==cogsPositive(expectedBase,'expectedBase'))
    throw new RangeError('immutable sale quantity/base units mismatch');
  return actual;
}
/** Stable cumulative half-up, caller supplies canonical line-id order. The final remainder reconciles. */
export function cogsDistributeMinor(totalMinor:string,weights:readonly string[]):string[]{
  const total=cogsUnsigned(totalMinor,'totalMinor');
  const values=weights.map((w,i)=>cogsPositive(w,'weight['+i+']'));
  if(values.length===0)throw new RangeError('empty distribution');
  const sum=values.reduce((a,b)=>a+b,0n);
  let cumulative=0n,allocated=0n;
  return values.map(w=>{
    cumulative+=w;
    const next=cogsHalfUp(total*cumulative,sum);
    const part=next-allocated;
    allocated=next;
    return part.toString();
  });
}
