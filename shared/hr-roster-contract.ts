/** Planned shifts only; no attendance, wages or financial posting. Local wall-clock minutes, Asia/Dhaka. */
export type RosterShift = Readonly<{kind:'OFF';startMinute:null;endMinute:null;endDayOffset:0}|{kind:'SHIFT';startMinute:number;endMinute:number;endDayOffset:0|1}>;
export type DatedRosterShift = Readonly<{date:string;shift:RosterShift}>;
export function rosterDay(date:string):number{
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new RangeError('INVALID_ROSTER_DATE');
  const [y,m,d]=date.split('-').map(Number);
  if(y<1900||y>9999||m<1||m>12||d<1||d>31)throw new RangeError('INVALID_ROSTER_DATE');
  const ms=Date.UTC(y,m-1,d);
  if(new Date(ms).toISOString().slice(0,10)!==date)throw new RangeError('INVALID_ROSTER_DATE');
  return ms/86400000;
}
export function plannedShiftMinutes(shift:RosterShift):number{
  if(!shift||typeof shift!=='object')throw new RangeError('INVALID_ROSTER_SHIFT');
  if(shift.kind==='OFF'){
    if(shift.startMinute!==null||shift.endMinute!==null||shift.endDayOffset!==0)throw new RangeError('INVALID_ROSTER_SHIFT');
    return 0;
  }
  if(shift.kind!=='SHIFT'||!Number.isInteger(shift.startMinute)||!Number.isInteger(shift.endMinute)
    ||shift.startMinute<0||shift.startMinute>1439||shift.endMinute<0||shift.endMinute>1439
    ||(shift.endDayOffset!==0&&shift.endDayOffset!==1))throw new RangeError('INVALID_ROSTER_SHIFT');
  const duration=shift.endMinute+1440*shift.endDayOffset-shift.startMinute;
  if(duration<1||duration>1440)throw new RangeError('INVALID_ROSTER_SHIFT');
  return duration;
}
export function rosterIntervalsOverlap(a:DatedRosterShift,b:DatedRosterShift):boolean{
  const da=rosterDay(a.date),db=rosterDay(b.date);
  const am=plannedShiftMinutes(a.shift),bm=plannedShiftMinutes(b.shift);
  if(a.shift.kind==='OFF'||b.shift.kind==='OFF')return false;
  const startA=da*1440+a.shift.startMinute,startB=db*1440+b.shift.startMinute;
  return startA<startB+bm&&startB<startA+am;
}
