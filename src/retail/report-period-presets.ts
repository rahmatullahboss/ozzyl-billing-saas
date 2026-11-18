/**
 * SHOP-REPORT-PERIOD-01: deterministic Bangladesh report-date selection.
 *
 * This is a read-only selection contract, NOT a profit calculation or a
 * financial authority. The server must validate the window and source data.
 */
export type ReportPeriodPreset='TODAY'|'THIS_WEEK'|'THIS_MONTH'|'THIS_YEAR';
export type ReportPeriodWindow={
  preset:ReportPeriodPreset;from:string;to:string;
  timeZone:'Asia/Dhaka';basis:'CALENDAR_DAY_TO_DATE';
};
const DAY_MS=86_400_000;
const dhakaCalendar=new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'
});

function parseDay(day:string):{year:number;month:number;date:number;epoch:number}{
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(day))
    throw Error('INVALID_DHAKA_CALENDAR_DATE');
  const year=Number(day.slice(0,4)),month=Number(day.slice(5,7)),
    date=Number(day.slice(8,10));
  if(year<100||month<1||month>12||date<1||date>31)
    throw Error('INVALID_DHAKA_CALENDAR_DATE');
  const epoch=Date.UTC(year,month-1,date),roundTrip=new Date(epoch);
  if(!Number.isFinite(epoch)||roundTrip.getUTCFullYear()!==year||
     roundTrip.getUTCMonth()+1!==month||roundTrip.getUTCDate()!==date)
    throw Error('INVALID_DHAKA_CALENDAR_DATE');
  return {year,month,date,epoch};
}

function isoDay(epoch:number):string{
  return new Date(epoch).toISOString().slice(0,10);
}

/** Inclusive start/end. "Week" always begins Monday. */
export function reportPeriodWindow(
  preset:ReportPeriodPreset,asOfDhakaDate:string
):ReportPeriodWindow{
  const {year,month,epoch}=parseDay(asOfDhakaDate);
  let from:string;
  switch(preset){
    case 'TODAY':from=asOfDhakaDate;break;
    case 'THIS_WEEK':{
      const mondayOffset=(new Date(epoch).getUTCDay()+6)%7;
      from=isoDay(epoch-mondayOffset*DAY_MS);
      break;
    }
    case 'THIS_MONTH':from=isoDay(Date.UTC(year,month-1,1));break;
    case 'THIS_YEAR':from=isoDay(Date.UTC(year,0,1));break;
    default:throw Error('UNKNOWN_REPORT_PERIOD_PRESET');
  }
  return {preset,from,to:asOfDhakaDate,
    timeZone:'Asia/Dhaka',basis:'CALENDAR_DAY_TO_DATE'};
}

/** Derive a report anchor without relying on the device/browser timezone. */
export function reportPeriodWindowAtInstant(
  preset:ReportPeriodPreset,instant:Date
):ReportPeriodWindow{
  if(!(instant instanceof Date)||!Number.isFinite(instant.getTime()))
    throw Error('INVALID_REPORT_INSTANT');
  const parts=dhakaCalendar.formatToParts(instant);
  const value=(kind:'year'|'month'|'day')=>{
    const part=parts.find(part=>part.type===kind)?.value;
    if(!part)throw Error('INVALID_REPORT_INSTANT');
    return part.padStart(kind==='year'?4:2,'0');
  };
  return reportPeriodWindow(preset,
    value('year')+'-'+value('month')+'-'+value('day'));
}
