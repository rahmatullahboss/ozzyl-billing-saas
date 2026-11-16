/**
 * Non-posting showroom EMI projection. Existing invoice/payment rows are
 * authoritative; this module only builds and displays a proposed schedule.
 * BDT values are integer poisha, never floating point taka.
 * No fees, interest, late charges or collection writes are introduced here.
 */
export type ShowroomEmiFrequency='WEEKLY'|'MONTHLY';
export type ShowroomEmiStatus='PAID'|'OVERDUE'|'DUE_TODAY'|'UPCOMING';

export interface ShowroomEmiInput {
  invoiceTotalMinor:number;
  alreadyPaidMinor:number;
  installmentCount:number;
  firstDueOn:string;
  frequency:ShowroomEmiFrequency;
}
export interface ShowroomEmiInstallment {
  installmentNo:number;
  dueOn:string;
  dueMinor:number;
}
export interface ShowroomEmiPlan {
  invoiceTotalMinor:number;
  alreadyPaidMinor:number;
  financedMinor:number;
  installments:ShowroomEmiInstallment[];
}
export interface ShowroomEmiProjection extends ShowroomEmiInstallment {
  paidMinor:number;
  remainingMinor:number;
  status:ShowroomEmiStatus;
}

function safeMinor(value:number,label:string):void {
  if(!Number.isSafeInteger(value)||value<0)
    throw new RangeError(label+' must be a nonnegative safe integer in poisha');
}
function parseDate(value:string):{year:number;month:number;day:number} {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new RangeError('Expected strict YYYY-MM-DD date');
  const year=Number(value.slice(0,4));
  const month=Number(value.slice(5,7));
  const day=Number(value.slice(8,10));
  if(year<1900||year>9999||month<1||month>12)
    throw new RangeError('Date outside supported calendar range');
  const max=new Date(Date.UTC(year,month,0)).getUTCDate();
  if(day<1||day>max)throw new RangeError('Nonexistent calendar date');
  return {year,month,day};
}
function dateString(value:Date):string {
  if(!Number.isFinite(value.getTime())||value.getUTCFullYear()>9999)
    throw new RangeError('Installment date outside supported calendar range');
  return value.toISOString().slice(0,10);
}
function addDueDate(
  first:{year:number;month:number;day:number},
  frequency:ShowroomEmiFrequency,
  offset:number
):string {
  if(frequency==='WEEKLY')
    return dateString(new Date(Date.UTC(first.year,first.month-1,first.day+offset*7)));
  const anchorEnd=first.day===new Date(Date.UTC(first.year,first.month,0)).getUTCDate();
  const monthStart=new Date(Date.UTC(first.year,first.month-1+offset,1));
  const year=monthStart.getUTCFullYear();
  const month=monthStart.getUTCMonth()+1;
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  return dateString(new Date(Date.UTC(year,month-1,anchorEnd?last:Math.min(first.day,last))));
}

/** Snapshot principal after the existing invoice's initial recorded payments. */
export function buildShowroomEmiSchedule(input:ShowroomEmiInput):ShowroomEmiPlan {
  safeMinor(input.invoiceTotalMinor,'invoiceTotalMinor');
  safeMinor(input.alreadyPaidMinor,'alreadyPaidMinor');
  if(input.invoiceTotalMinor===0||input.alreadyPaidMinor>=input.invoiceTotalMinor)
    throw new RangeError('An EMI plan requires an outstanding invoice balance');
  if(!Number.isInteger(input.installmentCount)||input.installmentCount<1||input.installmentCount>60)
    throw new RangeError('installmentCount must be 1..60');
  if(input.frequency!=='WEEKLY'&&input.frequency!=='MONTHLY')
    throw new RangeError('Unsupported installment frequency');
  const first=parseDate(input.firstDueOn);
  const financed=BigInt(input.invoiceTotalMinor)-BigInt(input.alreadyPaidMinor);
  if(BigInt(input.installmentCount)>financed)
    throw new RangeError('Every installment must be at least one poisha');
  const count=BigInt(input.installmentCount);
  const equal=financed/count;
  const remainder=financed%count;
  const installments=Array.from({length:input.installmentCount},(_,index)=>({
    installmentNo:index+1,
    dueOn:addDueDate(first,input.frequency,index),
    dueMinor:Number(equal+(BigInt(index)<remainder?1n:0n))
  }));
  return {
    invoiceTotalMinor:input.invoiceTotalMinor,
    alreadyPaidMinor:input.alreadyPaidMinor,
    financedMinor:Number(financed),
    installments
  };
}

/**
 * Read-only payment allocation for display/reminders. Caller must supply
 * authoritative subsequent collections, not manually entered SMS confirmations.
 */
export function projectShowroomEmi(
  plan:ShowroomEmiPlan,receivedAfterPlanMinor:number,asOfOn:string
):ShowroomEmiProjection[] {
  safeMinor(receivedAfterPlanMinor,'receivedAfterPlanMinor');
  parseDate(asOfOn);
  if(receivedAfterPlanMinor>plan.financedMinor)
    throw new RangeError('Collections exceed scheduled principal');
  const validSum=plan.installments.reduce((sum,x)=>sum+BigInt(x.dueMinor),0n);
  if(validSum!==BigInt(plan.financedMinor))
    throw new RangeError('Schedule does not reconcile to invoice due');
  let balance=receivedAfterPlanMinor;
  return plan.installments.map(x=>{
    const paidMinor=Math.min(x.dueMinor,balance);
    balance-=paidMinor;
    const remainingMinor=x.dueMinor-paidMinor;
    const status:ShowroomEmiStatus=remainingMinor===0?'PAID':
      x.dueOn<asOfOn?'OVERDUE':x.dueOn===asOfOn?'DUE_TODAY':'UPCOMING';
    return {...x,paidMinor,remainingMinor,status};
  });
}
