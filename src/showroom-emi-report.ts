/**
 * Full-shop EMI aging aggregation. Money is accumulated in BigInt until the
 * HTTP DTO boundary; unsafe JS integers are rejected, never rounded.
 * This is a read-only projection of canonical invoice/payment evidence.
 */
export type EmiAgingInput={
  effectiveStatus:string;
  remainingMinor:number;
  overdueMinor:number;
  installments:ReadonlyArray<{
    dueOn:string;remainingMinor:number;status:string;overdueDays:number;
  }>;
};
function minor(value:number):bigint{
  if(!Number.isSafeInteger(value)||value<0)throw new RangeError('Unsafe EMI minor units');
  return BigInt(value);
}
function toSafe(value:bigint):number{
  if(value>BigInt(Number.MAX_SAFE_INTEGER)||value<0n)
    throw new RangeError('EMI shop aggregate exceeds safe BDT minor units');
  return Number(value);
}
function isoDay(value:string):number{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new RangeError('Invalid EMI report calendar day');
  const timestamp=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==value)
    throw new RangeError('Invalid EMI report calendar day');
  return timestamp/86_400_000;
}
export function createEmiAgingAccumulator(asOf:string){
  const today=isoDay(asOf);
  let count=0;
  let dueToday=0n,overdue=0n,receivable=0n,reviewRequired=0n,upcoming30=0n;
  let days1To7=0n,days8To30=0n,days31To60=0n,days61Plus=0n;
  return {
    add(plan:EmiAgingInput){
      count++;
      if(!Number.isSafeInteger(count))throw new RangeError('Unsafe EMI plan count');
      if(plan.effectiveStatus==='REVIEW_REQUIRED'){
        const actual=minor(plan.remainingMinor);
        receivable+=actual;reviewRequired+=actual;
        return; // Signed agreement cannot determine aging until owner reschedules.
      }
      if(plan.effectiveStatus!=='ACTIVE')return;
      receivable+=minor(plan.remainingMinor);
      overdue+=minor(plan.overdueMinor);
      for(const x of plan.installments){
        const amount=minor(x.remainingMinor);
        if(x.status==='DUE_TODAY')dueToday+=amount;
        const delta=isoDay(x.dueOn)-today;
        if(delta>0&&delta<=30)upcoming30+=amount;
        if(x.status==='OVERDUE'){
          if(!Number.isSafeInteger(x.overdueDays)||x.overdueDays<1)
            throw new RangeError('Invalid overdue day count');
          if(x.overdueDays<=7)days1To7+=amount;
          else if(x.overdueDays<=30)days8To30+=amount;
          else if(x.overdueDays<=60)days31To60+=amount;
          else days61Plus+=amount;
        }
      }
    },
    finish(){
      return {
        asOf,scope:'ALL_PLANS' as const,totalPlans:count,planCount:count,partial:false as const,
        dueTodayMinor:toSafe(dueToday),overdueMinor:toSafe(overdue),
        upcoming30Minor:toSafe(upcoming30),receivableMinor:toSafe(receivable),
        reviewRequiredMinor:toSafe(reviewRequired),
        aging:{
          days1To7Minor:toSafe(days1To7),days8To30Minor:toSafe(days8To30),
          days31To60Minor:toSafe(days31To60),days61PlusMinor:toSafe(days61Plus)
        }
      };
    }
  };
}
