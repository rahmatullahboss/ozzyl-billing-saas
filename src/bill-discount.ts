/** Exact, optional invoice-level discount. Amounts are integer poisha only. */
export type BillDiscount={mode:'FIXED';amountMinor:number}|{mode:'PERCENT';rateBps:number};
export type DiscountSummary={subtotalMinor:number;discountMinor:number;netSubtotalMinor:number;discountMode:'NONE'|'FIXED'|'PERCENT';discountRateBps:number};
export class DiscountError extends Error{
  statusCode=422;
  code='INVALID_DISCOUNT';
}
/** Parse a human percentage like '12.5' as 1250 integer basis points. */
export function parseDiscountPercent(value:string):number{
  const trimmed=value.trim();
  if(!/^(?:\d{1,3})(?:\.\d{1,2})?$/.test(trimmed))
    throw new DiscountError('শতাংশ সর্বোচ্চ দুই ঘর দশমিক হতে পারবে');
  const [whole,fraction='']=trimmed.split('.');
  const bps=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(bps>10000)throw new DiscountError('ডিসকাউন্ট ১০০% এর বেশি নয়');
  return bps;
}
export function calculateBillDiscount(subtotalMinor:number,discount?:BillDiscount):DiscountSummary{
  if(!Number.isSafeInteger(subtotalMinor)||subtotalMinor<0)throw new DiscountError('বিলের মূল্য সঠিক নয়');
  if(!discount)return {subtotalMinor,discountMinor:0,netSubtotalMinor:subtotalMinor,discountMode:'NONE',discountRateBps:0};
  let amount:bigint, rate=0;
  if(discount.mode==='FIXED'){
    if(!Number.isSafeInteger(discount.amountMinor)||discount.amountMinor<0)throw new DiscountError('ডিসকাউন্টের টাকা সঠিক নয়');
    amount=BigInt(discount.amountMinor);
  }else if(discount.mode==='PERCENT'){
    if(!Number.isSafeInteger(discount.rateBps)||discount.rateBps<0||discount.rateBps>10000)throw new DiscountError('ডিসকাউন্ট ০–১০০% এর মধ্যে হতে হবে');
    rate=discount.rateBps;
    amount=(BigInt(subtotalMinor)*BigInt(rate)+5000n)/10000n;
  }else throw new DiscountError('ডিসকাউন্টের ধরন সঠিক নয়');
  if(amount>BigInt(subtotalMinor))throw new DiscountError('ডিসকাউন্ট বিলের মূল্যের বেশি হতে পারবে না');
  const discountMinor=Number(amount);
  return {subtotalMinor,discountMinor,netSubtotalMinor:subtotalMinor-discountMinor,discountMode:discount.mode,discountRateBps:rate};
}
