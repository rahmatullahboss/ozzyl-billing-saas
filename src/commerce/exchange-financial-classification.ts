/**
 * G10 read-only classifier for existing canonical financial event sources.
 * SQL finance reports MUST classify EXCHANGE_CREDIT as internal transfer:
 * - it changes a tracked invoice's effective paid/refunded balance;
 * - it is NOT cash/mobile/bank money received or refunded;
 * - it must never be counted again as ordinary return-credit evidence.
 * A00 owns wiring these projections into shared dashboards/CSV/analytics.
 */
export const EXCHANGE_INTERNAL_METHOD='EXCHANGE_CREDIT' as const;
type MoneyRow={method:string;amountMinor:string};
const max=BigInt(Number.MAX_SAFE_INTEGER);
const checked=(amount:string):bigint=>{
  if(typeof amount!=='string'||!/^(0|[1-9][0-9]*)$/.test(amount))
    throw new Error('G10_CLASSIFIER_INVALID_AMOUNT');
  const n=BigInt(amount);
  if(n>max)throw new Error('G10_CLASSIFIER_OVERFLOW');
  return n;
};
const safe=(n:bigint):string=>{
  if(n<0n||n>max)throw new Error('G10_CLASSIFIER_OVERFLOW');
  return n.toString();
};
const add=(sum:bigint,amount:string)=>sum+checked(amount);
export function classifyG10FinancialEvents(
  payments:ReadonlyArray<MoneyRow>,refunds:ReadonlyArray<MoneyRow>
){
  let cashCollected=0n,cashRefundRecorded=0n;
  let internalApplied=0n,internalReleased=0n;
  const paymentMethods=new Map<string,bigint>(),refundMethods=new Map<string,bigint>();
  for(const item of payments){
    if(item.method===EXCHANGE_INTERNAL_METHOD)internalApplied=add(internalApplied,item.amountMinor);
    else if(['CASH','MANUAL_MOBILE','MANUAL_BANK'].includes(item.method)){
      cashCollected=add(cashCollected,item.amountMinor);
      paymentMethods.set(item.method,(paymentMethods.get(item.method)??0n)+checked(item.amountMinor));
    }else throw new Error('G10_CLASSIFIER_UNKNOWN_PAYMENT_METHOD');
  }
  for(const item of refunds){
    if(item.method===EXCHANGE_INTERNAL_METHOD)internalReleased=add(internalReleased,item.amountMinor);
    else if(['CASH','MANUAL_MOBILE','MANUAL_BANK'].includes(item.method)){
      cashRefundRecorded=add(cashRefundRecorded,item.amountMinor);
      refundMethods.set(item.method,(refundMethods.get(item.method)??0n)+checked(item.amountMinor));
    }else throw new Error('G10_CLASSIFIER_UNKNOWN_REFUND_METHOD');
  }
  if(internalApplied!==internalReleased)
    throw new Error('G10_INTERNAL_CREDIT_RECONCILIATION_MISMATCH');
  const mapped=(m:Map<string,bigint>)=>[...m.entries()].sort(([a],[b])=>a.localeCompare(b))
    .map(([method,total])=>({method,totalMinor:safe(total)}));
  return {
    actualCollectedMinor:safe(cashCollected),
    actualRefundRecordedMinor:safe(cashRefundRecorded),
    actualRecordedNetMinor:safe(cashCollected-cashRefundRecorded<0n?
      cashRefundRecorded-cashCollected:cashCollected-cashRefundRecorded),
    actualRecordedNetSign:cashCollected>cashRefundRecorded?1:cashCollected<cashRefundRecorded?-1:0,
    internalCreditAppliedMinor:safe(internalApplied),
    internalCreditReleasedMinor:safe(internalReleased),
    collectionsByMethod:mapped(paymentMethods),
    refundsByMethod:mapped(refundMethods),
    recordedOnly:true as const,
    includesProviderSettlementProof:false as const
  };
}
