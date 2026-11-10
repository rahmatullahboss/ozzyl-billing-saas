/** Exact (BigInt) RI-03 primitives, deliberately independent of Fastify/pg. */
export type IntelligenceInvoice={
  status:string;totalMinor:string;creditMinor:string;createdAt:string;
  /** Recorded cash refund is NOT another billed-credit deduction. */
  refundedCashMinor?:string;
};
export function nonnegativeMinor(value:string):bigint{
  if(!/^(0|[1-9][0-9]*)$/.test(value))throw new Error('CUSTOMER_INTELLIGENCE_INTEGRITY');
  return BigInt(value);
}
export function adjustedPostedInvoice(invoice:IntelligenceInvoice):bigint|null{
  if(invoice.status!=='POSTED')return null; // REFUNDED / VOIDED not a qualified sale
  const total=nonnegativeMinor(invoice.totalMinor);
  const credit=nonnegativeMinor(invoice.creditMinor);
  if(credit>total)throw new Error('CUSTOMER_INTELLIGENCE_INTEGRITY');
  return total-credit; // refund_records is cash outflow; credit is the billed adjustment
}
export function dhakaWindowStart(asOf:Date,days:30|60|90):Date{
  if(!Number.isFinite(asOf.getTime()))throw new Error('INVALID_REPORT_CLOCK');
  const dhakaDay=new Date(asOf.getTime()+6*60*60*1000).toISOString().slice(0,10);
  return new Date(new Date(dhakaDay+'T00:00:00+06:00').getTime()-(days-1)*86_400_000);
}
export function summarizeCustomerInvoices(
  invoices:readonly IntelligenceInvoice[],days:30|60|90|null=null,asOf=new Date()
){
  const start=days===null?null:dhakaWindowStart(asOf,days);
  let first:number|null=null,last:number|null=null,total=0n,windowTotal=0n,count=0,windowCount=0;
  for(const invoice of invoices){
    const billed=adjustedPostedInvoice(invoice);
    if(billed===null)continue;
    const at=new Date(invoice.createdAt).getTime();
    if(!Number.isFinite(at))throw new Error('INVALID_PURCHASE_DATE');
    count++;total+=billed;
    first=first===null?at:Math.min(first,at);
    last=last===null?at:Math.max(last,at);
    if((start===null||at>=start.getTime())&&at<=asOf.getTime()){
      windowCount++;windowTotal+=billed;
    }
  }
  return {
    segment:(count===0?'zeroPurchase':count===1?'oneTime':'repeat') as
      'zeroPurchase'|'oneTime'|'repeat',
    qualifiedInvoiceCount:String(count),adjustedBilledMinor:total.toString(),
    averageBilledMinor:(count?total/BigInt(count):0n).toString(),
    windowInvoiceCount:String(windowCount),windowAdjustedBilledMinor:windowTotal.toString(),
    firstPurchaseAt:first===null?null:new Date(first).toISOString(),
    lastPurchaseAt:last===null?null:new Date(last).toISOString()
  };
}
/** Rank stable on all-time adjusted billed spend, never collected cash. */
export function compareCustomerRanks(
  a:{id:string;adjustedBilledMinor:string},b:{id:string;adjustedBilledMinor:string}
):number{
  const av=nonnegativeMinor(a.adjustedBilledMinor),bv=nonnegativeMinor(b.adjustedBilledMinor);
  return av>bv?-1:av<bv?1:a.id.localeCompare(b.id,'en');
}
