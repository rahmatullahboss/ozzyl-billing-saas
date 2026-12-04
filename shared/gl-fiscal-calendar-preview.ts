/** Advisory date window for a SHOP fiscal calendar configuration only.
 * Never establishes a posted, closed, audited or verified accounting period. */
export type FiscalWindow={
  currentMonthStart:string; currentMonthEnd:string;
  fiscalYearStart:string; fiscalYearEnd:string;
  fiscalYearLabel:string; cadence:'MONTHLY';
  timezone:'Asia/Dhaka'; periodOpen:false; periodClosed:false;
  journalPostingEnabled:false; reportDateFilterChanged:false;
};
const date=(year:number,month:number,day:number)=>
  [String(year).padStart(4,'0'),String(month).padStart(2,'0'),
    String(day).padStart(2,'0')].join('-');
function strictDate(input:string):[number,number,number]{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input))throw Error('INVALID_FISCAL_REFERENCE_DATE');
  const [y,m,d]=input.split('-').map(Number);
  const dt=new Date(Date.UTC(y,m-1,d));
  if(y<2000||y>9998||dt.getUTCFullYear()!==y||
     dt.getUTCMonth()+1!==m||dt.getUTCDate()!==d)
    throw Error('INVALID_FISCAL_REFERENCE_DATE');
  return [y,m,d];
}
export function fiscalPeriodPreview(referenceDhakaDay:string,startMonth:number):FiscalWindow{
  if(!Number.isInteger(startMonth)||startMonth<1||startMonth>12)
    throw Error('INVALID_FISCAL_START_MONTH');
  const [year,month]=strictDate(referenceDhakaDay);
  const startYear=month>=startMonth?year:year-1;
  const endYear=startYear+1;
  const nextMonth=month===12?1:month+1;
  const nextMonthYear=month===12?year+1:year;
  const endOfMonth=new Date(Date.UTC(nextMonthYear,nextMonth-1,0));
  const endOfFiscal=new Date(Date.UTC(endYear,startMonth-1,0));
  return {
    currentMonthStart:date(year,month,1),
    currentMonthEnd:date(endOfMonth.getUTCFullYear(),endOfMonth.getUTCMonth()+1,endOfMonth.getUTCDate()),
    fiscalYearStart:date(startYear,startMonth,1),
    fiscalYearEnd:date(endOfFiscal.getUTCFullYear(),endOfFiscal.getUTCMonth()+1,endOfFiscal.getUTCDate()),
    fiscalYearLabel:String(startYear)+'–'+String(endYear),
    cadence:'MONTHLY',timezone:'Asia/Dhaka',
    periodOpen:false,periodClosed:false,journalPostingEnabled:false,reportDateFilterChanged:false
  };
}
