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
};

const safeTotal=(methods:FlowMethod[]):number=>
  reportMinor(methods.reduce((total,m)=>{
    if(!Number.isSafeInteger(m.totalMinor)||m.totalMinor<0)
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
  refundsByMethod:FlowMethod[]
):RecordedFlow{
  if(!Number.isSafeInteger(collectedMinor)||!Number.isSafeInteger(refundedMinor)||
    collectedMinor<0||refundedMinor<0)
    throw new Error('REPORT_AMOUNT_INVALID');
  if(safeTotal(collectionsByMethod)!==collectedMinor||
    safeTotal(refundsByMethod)!==refundedMinor)
    throw new Error('REPORT_CASHFLOW_MISMATCH');
  return {
    recordedOnly:true,
    collectedMinor,refundedMinor,
    netMinor:reportMinor(BigInt(collectedMinor)-BigInt(refundedMinor)),
    collectionsByMethod,refundsByMethod
  };
}
