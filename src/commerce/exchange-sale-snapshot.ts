/**
 * G10/MUS bridge: exact quote from immutable posted-sale snapshots and a
 * server-locked replacement selling-unit profile. Does not write money/stock.
 *
 * Callers MUST obtain both inputs inside the same authenticated PG transaction.
 * In particular, never substitute mutable catalog cost, tax, unit or price for
 * an original invoice-line snapshot; never accept these structures from HTTP.
 * A00 owns the future MUS invoice snapshot migrations and route integration.
 */
import {quoteExchangeDifference} from './agent06-preflight.js';

const MAX=BigInt(Number.MAX_SAFE_INTEGER);
const qty=(raw:string):bigint=>{
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(raw))
    throw new G10SnapshotError('G10_SNAPSHOT_QUANTITY_INVALID');
  const [whole,part='']=raw.split('.');
  return BigInt(whole)*1000n+BigInt(part.padEnd(3,'0'));
};
const whole=(raw:string,positive=false):bigint=>{
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]*)$/.test(raw))
    throw new G10SnapshotError('G10_SNAPSHOT_INTEGER_INVALID');
  const amount=BigInt(raw);
  if(amount>MAX||(positive&&amount===0n))
    throw new G10SnapshotError('G10_SNAPSHOT_INTEGER_OUT_OF_RANGE');
  return amount;
};
const base=(fractionalMills:bigint,factor:bigint):bigint=>{
  const amount=fractionalMills*factor;
  if(amount%1000n!==0n)
    throw new G10SnapshotError('G10_FRACTIONAL_BASE_UNITS');
  const result=amount/1000n;
  if(result===0n||result>1_000_000_000n)
    throw new G10SnapshotError('G10_BASE_QUANTITY_OUT_OF_RANGE');
  return result;
};
export class G10SnapshotError extends Error{
  constructor(readonly code:string){super(code);this.name='G10SnapshotError';}
}
/** Trusted read of the original POSTED invoice's immutable unit/price/cost snapshot. */
export type G10PostedLineSnapshot={
  soldQuantity:string;
  sellingUnitCode:string;
  baseUnitsPerSellingUnit:string;
  discountedLineTotalMinor:string;
  soldUnitPriceMinor:string;
  originalTaxMinor:string;
  originalCOGSMinor:string|null;
  deliveredBaseUnits:string;
  previouslyReturnedBaseUnits:string;
};
/** Trusted locked active replacement unit, including current availability. */
export type G10ReplacementUnitSnapshot={
  sellingUnitCode:string;
  baseUnitsPerSellingUnit:string;
  unitPriceMinor:string;
  availableBaseUnits:string;
  stockTracked:boolean;
  active:boolean;
};
export function quoteG10SnapshotExchange(input:{
  original:G10PostedLineSnapshot;
  replacement:G10ReplacementUnitSnapshot;
  returnedQuantity:string;
  replacementQuantity:string;
}){
  const {original,replacement}=input;
  if(!original.sellingUnitCode||!replacement.sellingUnitCode||
    replacement.active!==true)
    throw new G10SnapshotError('G10_UNIT_SNAPSHOT_UNAVAILABLE');
  const soldMills=qty(original.soldQuantity);
  const returnedMills=qty(input.returnedQuantity);
  const replacementMills=qty(input.replacementQuantity);
  if(!soldMills||!returnedMills||!replacementMills)
    throw new G10SnapshotError('G10_ZERO_QUANTITY');
  const soldBase=base(soldMills,whole(original.baseUnitsPerSellingUnit,true));
  const returnedBase=base(returnedMills,whole(original.baseUnitsPerSellingUnit,true));
  const replacementBase=base(replacementMills,whole(replacement.baseUnitsPerSellingUnit,true));
  const delivered=whole(original.deliveredBaseUnits);
  const previouslyReturned=whole(original.previouslyReturnedBaseUnits);
  if(delivered>soldBase||previouslyReturned>delivered||
    returnedBase>delivered-previouslyReturned)
    throw new G10SnapshotError('G10_OVER_RETURN');
  if(replacement.stockTracked&&
    replacementBase>whole(replacement.availableBaseUnits))
    throw new G10SnapshotError('G10_STOCK_SHORTAGE');
  const originalPrice=whole(original.soldUnitPriceMinor);
  const net=whole(original.discountedLineTotalMinor,true);
  const tax=whole(original.originalTaxMinor);
  const cogs=original.originalCOGSMinor===null?null:whole(original.originalCOGSMinor);
  if(tax!==0n)
    throw new G10SnapshotError('G10_TAX_REVERSAL_NOT_CERTIFIED');
  // Monotonic discounted share: cumulative floor avoids lost single-poisha
  // remainders across partial returns, exactly as the canonical return writer.
  const returnedCredit=net*(previouslyReturned+returnedBase)/soldBase-
    net*previouslyReturned/soldBase;
  if(returnedCredit===0n)
    throw new G10SnapshotError('G10_ZERO_RETURN_CREDIT');
  const replacementUnitPrice=whole(replacement.unitPriceMinor);
  const replacementTotal=(replacementUnitPrice*replacementMills+500n)/1000n;
  if(replacementTotal===0n||replacementTotal>MAX)
    throw new G10SnapshotError('G10_REPLACEMENT_TOTAL_INVALID');
  const difference=quoteExchangeDifference({
    returnedCreditMinor:String(returnedCredit),
    replacementTotalMinor:String(replacementTotal)
  });
  return Object.freeze({
    returnedBaseUnits:String(returnedBase),
    replacementBaseUnits:String(replacementBase),
    returnedCreditMinor:String(returnedCredit),
    replacementTotalMinor:String(replacementTotal),
    originalUnitCode:original.sellingUnitCode,
    originalUnitPriceMinor:String(originalPrice),
    originalTaxMinor:String(tax),
    originalCOGSMinor:cogs===null?null:String(cogs),
    replacementUnitCode:replacement.sellingUnitCode,
    replacementUnitPriceMinor:String(replacementUnitPrice),
    difference,
    atomicPostingRequired:true as const,
    postingAllowed:false as const
  });
}
