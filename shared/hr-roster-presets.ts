import {plannedShiftMinutes,type RosterShift} from './hr-roster-contract.js';

export const HR_ROSTER_PRESETS = [
  {id:'MORNING',label:'Morning / সকাল',shift:{kind:'SHIFT',startMinute:480,endMinute:840,endDayOffset:0}},
  {id:'EVENING',label:'Evening / বিকেল',shift:{kind:'SHIFT',startMinute:840,endMinute:1200,endDayOffset:0}},
  {id:'NIGHT',label:'Night / রাত',shift:{kind:'SHIFT',startMinute:1200,endMinute:480,endDayOffset:1}},
  {id:'FULL_DAY',label:'Full day / পূর্ণদিন',shift:{kind:'SHIFT',startMinute:0,endMinute:0,endDayOffset:1}},
  {id:'OFF',label:'Off / ছুটি',shift:{kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0}},
] as const satisfies readonly {id:string;label:string;shift:RosterShift}[];

export type HrRosterPreset = typeof HR_ROSTER_PRESETS[number]['id'] | 'CUSTOM';
export function parseRosterClock(value:string):number {
  if(typeof value!=='string'||!/^([01]\d|2[0-3]):([0-5]\d)$/.test(value))
    throw new RangeError('INVALID_ROSTER_CLOCK');
  const [h,m]=value.split(':').map(Number);
  return h*60+m;
}
export function formatRosterClock(value:number):string {
  if(!Number.isInteger(value)||value<0||value>1439)
    throw new RangeError('INVALID_ROSTER_CLOCK');
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
}
export function selectRosterShift(preset:HrRosterPreset,custom?:{start:string;end:string;nextDay:boolean}):RosterShift{
  if(preset==='CUSTOM'){
    if(!custom)throw new RangeError('CUSTOM_ROSTER_TIME_REQUIRED');
    const shift:RosterShift={kind:'SHIFT',startMinute:parseRosterClock(custom.start),
      endMinute:parseRosterClock(custom.end),endDayOffset:custom.nextDay?1:0};
    plannedShiftMinutes(shift);
    return shift;
  }
  const item=HR_ROSTER_PRESETS.find(p=>p.id===preset);
  if(!item)throw new RangeError('INVALID_ROSTER_PRESET');
  return item.shift;
}
export function describeRosterShift(shift:RosterShift):string{
  plannedShiftMinutes(shift);
  if(shift.kind==='OFF')return 'Off';
  const start=formatRosterClock(shift.startMinute),end=formatRosterClock(shift.endMinute);
  return start+'–'+end+(shift.endDayOffset===1?' (+1 day)':'');
}

export function presetForRosterShift(shift:RosterShift):HrRosterPreset{
  plannedShiftMinutes(shift);
  const found=HR_ROSTER_PRESETS.find(p=>p.shift.kind===shift.kind&&
    p.shift.startMinute===shift.startMinute&&p.shift.endMinute===shift.endMinute&&
    p.shift.endDayOffset===shift.endDayOffset);
  return found?.id??'CUSTOM';
}
