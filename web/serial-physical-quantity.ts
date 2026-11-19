/**
 * Display-only, fail-closed preview of the ORIGINAL canonical PCS conversion.
 * No stock or invoice authority lives in the browser; all posting remains
 * server-validated against the frozen selling-unit snapshot.
 */
const QUANTITY=/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/;
const FACTOR=/^[1-9][0-9]*$/;
export function serialPieceCountForUi(quantity:string,sellingFactor:string='1'):number|null{
  if(!QUANTITY.test(quantity)||!FACTOR.test(sellingFactor)||sellingFactor.length>15)
    return null;
  const [whole,fraction='']=quantity.split('.');
  const milli=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  const physicalMilli=milli*BigInt(sellingFactor);
  if(physicalMilli%1000n!==0n)return null;
  const physical=physicalMilli/1000n;
  // Matches the checkout/handover/refund route's 50-serial request limit.
  if(physical<1n||physical>50n)return null;
  return Number(physical);
}
