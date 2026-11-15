import {quantityMills} from './money.js';
import {piecesFromQuantity,StockError,MAX_PIECES} from './stock.js';
import type {UnitCode} from '../shared/quantity-units.js';

/**
 * Only invoice snapshots (or a same-transaction server-quoted sale) may
 * override the product's legacy measured factor. Never resolve historical
 * stock against the product's mutable current unit/price definition.
 */
export function canonicalSellingBaseUnits(
  quantity:string,legacyUnit:UnitCode,
  sellingFactor?:string|null,sellingUnitId?:string|null
):number{
  if(sellingFactor==null){
    if(sellingUnitId)throw new StockError('SELLING_SNAPSHOT_MISSING','বিক্রয় ইউনিটের মূল স্টক স্ন্যাপশট নেই');
    return piecesFromQuantity(quantity,legacyUnit);
  }
  if(!/^[1-9][0-9]*$/.test(sellingFactor)||
     BigInt(sellingFactor)>BigInt(MAX_PIECES))
    throw new StockError('SELLING_FACTOR_INVALID','মূল বিক্রয় ইউনিটের ফ্যাক্টর সঠিক নয়');
  let mills:bigint;
  try{mills=quantityMills(quantity);}
  catch{throw new StockError('INVALID_SELLING_QUANTITY','পরিমাণ সঠিক নয়',422);}
  const total=mills*BigInt(sellingFactor);
  if(total%1000n!==0n)
    throw new StockError('FRACTIONAL_BASE_UNIT_NOT_SUPPORTED','পূর্ণ বেস স্টক ছাড়া বিক্রয় সম্ভব নয়',422);
  const result=total/1000n;
  if(result<1n||result>BigInt(MAX_PIECES))
    throw new StockError('SELLING_STOCK_LIMIT','স্টকের সংখ্যা সীমার বাইরে',422);
  return Number(result);
}
