import {quantityToBaseUnits,baseUnitsToQuantity,type UnitCode} from './quantity-units.js';

/** Pure future Goods Receiving contract. No database writes, supplier payment or PO activation.
 * `contentQuantity` is the number of selling units inside ONE buying pack;
 * `packQuantity` is how many packs were received.
 *
 * Example: 10 cartons x 12 pieces -> 120 base PCS.
 * A 25 kg sack of rice uses contentQuantity='25', unitCode='KG' -> 25,000 grams.
 */
export type PurchasePackConversion={
  unitCode:UnitCode;
  contentQuantity:string;
  packQuantity:string;
};
export type PurchasePackResult={
  baseUnitsPerPack:number;
  receivedBaseUnits:number;
  receivedSaleUnitQuantity:string;
};
const maximumBaseUnits=1_000_000_000n;
function parseThousandths(value:string):bigint{
  if(!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(value))
    throw Error('INVALID_PURCHASE_PACK_COUNT');
  const [whole,decimal='']=value.split('.');
  const quantity=BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0'));
  if(quantity<=0n)throw Error('PURCHASE_PACK_QUANTITY_MUST_BE_POSITIVE');
  return quantity;
}
export function convertPurchasePack(input:PurchasePackConversion):PurchasePackResult{
  const baseUnitsPerPack=quantityToBaseUnits(input.contentQuantity,input.unitCode);
  if(baseUnitsPerPack<=0)throw Error('PACKAGE_CONTENT_MUST_BE_POSITIVE');
  const packs=parseThousandths(input.packQuantity);
  const total=BigInt(baseUnitsPerPack)*packs;
  if(total%1000n!==0n)throw Error('FRACTIONAL_BASE_UNIT_NOT_SUPPORTED');
  const received=total/1000n;
  if(received<=0n||received>maximumBaseUnits)throw Error('PURCHASE_STOCK_LIMIT');
  return {
    baseUnitsPerPack,
    receivedBaseUnits:Number(received),
    receivedSaleUnitQuantity:baseUnitsToQuantity(Number(received),input.unitCode)
  };
}
