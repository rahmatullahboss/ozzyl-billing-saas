/**
 * Pure reconciliation of immutable EMI schedule with authoritative invoice
 * receivable evidence. No collection flags, mutable installment balances, or
 * unapproved finance charges exist.
 */
import {projectShowroomEmi,type ShowroomEmiInstallment,type ShowroomEmiProjection} from './showroom-emi-schedule.js';

export interface EmiCanonicalBalance {
  principalMinor:number;
  baselinePaidMinor:number;
  netPaidMinor:number;
  remainingDueMinor:number;
}
export interface EmiReconciledInstallment extends Omit<ShowroomEmiProjection,'status'> {
  // Return credits settle receivables, but are NEVER reported as money paid.
  status:ShowroomEmiProjection['status']|'CREDIT_ADJUSTED';
  paymentState:'PAID'|'PARTIAL'|'UNPAID';
  creditAdjustedMinor:number;
  overdueDays:number;
}
export interface EmiReconciliation {
  installments:EmiReconciledInstallment[];
  remainingMinor:number;
  overdueMinor:number;
  sinceBaselineCollectedMinor:number;
  effectivePrincipalMinor:number;
  returnCreditAdjustmentMinor:number;
}
function assertMinor(value:number,label:string):void{
  if(!Number.isSafeInteger(value)||value<0)
    throw new RangeError(label+' must be safe nonnegative integer poisha');
}
function utcDay(day:string):number{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new RangeError('Invalid calendar date');
  const d=new Date(day+'T00:00:00.000Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==day)
    throw new RangeError('Nonexistent calendar date');
  return d.getTime()/86_400_000;
}
/**
 * Underlying invoice's net collections after the revision baseline allocate
 * FIFO. Credit from returns reduces latest installments first; a refund that
 * increases amount beyond the signed principal is unsafe and requires review.
 * Original due dates, amounts and revisions are never overwritten.
 */
export function reconcileShowroomEmi(
  original:ReadonlyArray<ShowroomEmiInstallment>,
  balance:EmiCanonicalBalance,
  asOfOn:string
):EmiReconciliation{
  for(const [label,value] of Object.entries(balance))assertMinor(value,label);
  const today=utcDay(asOfOn);
  const originalSum=original.reduce((sum,x)=>sum+BigInt(x.dueMinor),0n);
  if(originalSum!==BigInt(balance.principalMinor)||original.length<1)
    throw new RangeError('Immutable EMI schedule principal does not reconcile');
  const received=Math.max(0,balance.netPaidMinor-balance.baselinePaidMinor);
  const effective=BigInt(balance.remainingDueMinor)+BigInt(received);
  if(effective>BigInt(balance.principalMinor))
    throw new RangeError('Refund/reversal increased receivable beyond signed installment principal');
  const reduced=original.map(x=>({...x}));
  let credit=BigInt(balance.principalMinor)-effective;
  for(let i=reduced.length-1;i>=0&&credit>0n;i--){
    const amount=BigInt(reduced[i].dueMinor);
    const reduce=credit<amount?credit:amount;
    reduced[i].dueMinor=Number(amount-reduce);
    credit-=reduce;
  }
  if(credit!==0n)throw new RangeError('Unable to reconcile return credit');
  const projected=projectShowroomEmi({
    invoiceTotalMinor:balance.principalMinor,
    alreadyPaidMinor:0,
    financedMinor:Number(effective),
    installments:reduced
  },received,asOfOn);
  const installments:EmiReconciledInstallment[]=projected.map((x,index)=>{
    const originalDueMinor=original[index].dueMinor;
    const creditAdjustedMinor=originalDueMinor-x.dueMinor;
    return {
      ...x,
      status:creditAdjustedMinor>0&&x.remainingMinor===0&&x.paidMinor<originalDueMinor
        ?'CREDIT_ADJUSTED':x.status,
      // PAID is strictly backed by canonical post-revision money, never return credit.
      paymentState:x.paidMinor>=originalDueMinor?'PAID':x.paidMinor>0?'PARTIAL':'UNPAID',
      creditAdjustedMinor,
      overdueDays:x.status==='OVERDUE'?today-utcDay(x.dueOn):0
    };
  });
  const total=installments.reduce((s,x)=>s+BigInt(x.remainingMinor),0n);
  if(total!==BigInt(balance.remainingDueMinor))
    throw new RangeError('EMI projection disagrees with canonical invoice balance');
  return {
    installments,
    remainingMinor:Number(total),
    overdueMinor:installments.filter(x=>x.status==='OVERDUE')
      .reduce((sum,x)=>sum+x.remainingMinor,0),
    sinceBaselineCollectedMinor:received,
    effectivePrincipalMinor:Number(effective),
    returnCreditAdjustmentMinor:balance.principalMinor-Number(effective)
  };
}
