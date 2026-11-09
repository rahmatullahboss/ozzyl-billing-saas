import {formatStockQuantity,type UnitCode} from '../../shared/quantity-units.js';

/** A cross-product amount must never sum grams, millilitres and pieces as "pieces".
 * Counts here are already exact nonnegative smallest-base-unit integers from the server.
 */
export function formatReturnStockCounts(rows:ReadonlyArray<{baseUnits:number;unitCode?:UnitCode}>):string{
  const totals=new Map<UnitCode,bigint>();
  for(const row of rows){
    if(!Number.isSafeInteger(row.baseUnits)||row.baseUnits<0)return 'পরিমাণ যাচাই করুন';
    const unit=row.unitCode??'PCS';
    totals.set(unit,(totals.get(unit)??0n)+BigInt(row.baseUnits));
  }
  if(totals.size===0)return '0 পিস';
  return [...totals].map(([unit,units])=>{
    if(units>BigInt(Number.MAX_SAFE_INTEGER))return 'পরিমাণ যাচাই করুন';
    return formatStockQuantity(Number(units),unit);
  }).join(' · ');
}
