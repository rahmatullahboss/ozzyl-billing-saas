import {reportMinor} from './report-money.js';

/** Existing recorded invoice payment/refund read model; no extra DB queries or ledger.
 * Manual bank/mobile methods are recorded evidence, not provider-confirmed settlement.
 */
export type FlowMethod={method:string;totalMinor:number};
export type RecordedFlow={
  recordedOnly:true;
  collectedMinor:number;
  refundedMinor:number;
  netMinor:number;
  collectionsByMethod:FlowMethod[];
  refundsByMethod:FlowMethod[];
  /** Noncash transfer legs are separate and never added to netMinor. */
  internalCreditAppliedMinor?:number;
  internalCreditReleasedMinor?:number;
};


/** Actual money methods only; the internal EXCHANGE_CREDIT is an offset in
 * invoice paid/refund balances, not cash, bank or mobile money transfer.
 * Keep the two legs separate because event dates can span report windows. */
export function splitRecordedExchangeMethods(methods:FlowMethod[]):{
  actual:FlowMethod[];internalMinor:number
}{
  const actual:FlowMethod[]=[];
  let internal=0n,physical=0n;
  for(const row of methods){
    if(!Number.isSafeInteger(row.totalMinor)|| (row.totalMinor<0&& !['MANUAL_BANK','MANUAL_MOBILE'].includes(row.method)))
      throw Error('REPORT_AMOUNT_INVALID');
    if(row.method==='EXCHANGE_CREDIT')internal+=BigInt(row.totalMinor);
    else if(['CASH','MANUAL_MOBILE','MANUAL_BANK'].includes(row.method)){
      physical+=BigInt(row.totalMinor);
      actual.push(row);
    }
    else throw Error('REPORT_UNKNOWN_FINANCIAL_METHOD');
  }
  // Source rows are individually safe, but summed method groups can overflow.
  reportMinor(physical);
  return {actual,internalMinor:reportMinor(internal)};
}
const safeTotal=(methods:FlowMethod[]):number=>
  reportMinor(methods.reduce((total,m)=>{
    if(!Number.isSafeInteger(m.totalMinor)||(m.totalMinor<0&&!['MANUAL_BANK','MANUAL_MOBILE'].includes(m.method)))
      throw new Error('REPORT_AMOUNT_INVALID');
    return total+BigInt(m.totalMinor);
  },0n));

/** Build a separate F4 flow summary from the *same* repeatable-read report snapshot.
 * Payment rows include original inflows on refunded invoices, with received_on
 * fallback applied by the existing SQL. Refunds are grouped by recorded_at.
 */
export function recordedFlowFromSnapshot(
  collectedMinor:number,
  refundedMinor:number,
  collectionsByMethod:FlowMethod[],
  refundsByMethod:FlowMethod[],
  internalCreditAppliedMinor=0,
  internalCreditReleasedMinor=0
):RecordedFlow{
  if(!Number.isSafeInteger(collectedMinor)||!Number.isSafeInteger(refundedMinor)||
    (collectedMinor<0&&!collectionsByMethod.some(x=>x.totalMinor<0&&['MANUAL_BANK','MANUAL_MOBILE'].includes(x.method)))||refundedMinor<0)
    throw new Error('REPORT_AMOUNT_INVALID');
  if(collectionsByMethod.some(x=>x.method==='EXCHANGE_CREDIT')||
    refundsByMethod.some(x=>x.method==='EXCHANGE_CREDIT'))
    throw Error('REPORT_NONCASH_LEAK_IN_CASHFLOW');
  if(!Number.isSafeInteger(internalCreditAppliedMinor)||internalCreditAppliedMinor<0||
     !Number.isSafeInteger(internalCreditReleasedMinor)||internalCreditReleasedMinor<0)
    throw Error('REPORT_NONCASH_AMOUNT_INVALID');
  if(safeTotal(collectionsByMethod)!==collectedMinor||
    safeTotal(refundsByMethod)!==refundedMinor)
    throw new Error('REPORT_CASHFLOW_MISMATCH');
  return {
    recordedOnly:true,
    collectedMinor,refundedMinor,
    netMinor:reportMinor(BigInt(collectedMinor)-BigInt(refundedMinor)),
    collectionsByMethod,refundsByMethod,
    ...(internalCreditAppliedMinor>0||internalCreditReleasedMinor>0
      ?{internalCreditAppliedMinor,internalCreditReleasedMinor}:{})
  };
}
