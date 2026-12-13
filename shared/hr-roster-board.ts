import {plannedShiftMinutes,rosterDay,type RosterShift} from './hr-roster-contract.js';

export type BoardEmployee = Readonly<{
  id:string; name:string; status:'active'|'inactive'; joinDate:string;
}>;
export type BoardAssignment = Readonly<{
  employeeId:string; date:string; revision:number; shift:RosterShift;
}>;
export type BoardCell = Readonly<{date:string;shift:RosterShift|null;plannedMinutes:number}>;
export type BoardRow = Readonly<{employeeId:string;name:string;cells:readonly BoardCell[];plannedMinutes:number}>;
export type BoardTotal = Readonly<{
  date:string;assigned:number;working:number;off:number;unassigned:number;plannedMinutes:number;
}>;
export type RosterBoard = Readonly<{
  days:readonly string[];rows:readonly BoardRow[];totals:readonly BoardTotal[];
  totalPlannedMinutes:number;
}>;
function invalid():never {throw new RangeError('INVALID_ROSTER_BOARD');}
export function rosterWindowDays(start:string,count=7):string[]{
  if(!Number.isInteger(count)||count<1||count>31)invalid();
  const first=rosterDay(start),dates:string[]=[];
  for(let i=0;i<count;i++){
    const date=new Date((first+i)*86400000).toISOString().slice(0,10);
    rosterDay(date); // Reject calendar overflow beyond the supported year 9999.
    dates.push(date);
  }
  return dates;
}
/**
 * Read-only planned shift *start-date* matrix. Overnight shifts are attributed
 * to their start date, not treated as actual attendance or calendar-day coverage.
 * Missing assignments are unknown/unassigned, never assumed OFF or ABSENT.
 */
export function buildRosterBoard(start:string,employees:readonly BoardEmployee[],
  assignments:readonly BoardAssignment[],count=7):RosterBoard {
  const days=rosterWindowDays(start,count);
  if(!Array.isArray(employees)||!Array.isArray(assignments)||
    employees.length>500||assignments.length>1000)invalid();
  const employeeIds=new Set<string>();
  for(const e of employees){
    if(!e||typeof e.id!=='string'||!e.id||employeeIds.has(e.id)||
       typeof e.name!=='string'||!e.name.trim()||
       (e.status!=='active'&&e.status!=='inactive'))invalid();
    rosterDay(e.joinDate);
    employeeIds.add(e.id);
  }
  const keys=new Map<string,BoardAssignment>();
  const employeeById=new Map(employees.map(e=>[e.id,e]));
  const daySet=new Set(days);
  for(const a of assignments){
    if(!a||!employeeIds.has(a.employeeId)||!daySet.has(a.date)||
       a.date<employeeById.get(a.employeeId)!.joinDate||
       !Number.isInteger(a.revision)||a.revision<1)invalid();
    plannedShiftMinutes(a.shift);
    const key=a.employeeId+'@'+a.date;
    if(keys.has(key))invalid();
    keys.set(key,a);
  }
  const active=employees.filter(e=>e.status==='active'&&e.joinDate<=days[days.length-1]);
  const rows:BoardRow[]=active.map(e=>{
    const cells=days.map(date=>{
      const shift=(date<e.joinDate?null:keys.get(e.id+'@'+date)?.shift??null);
      return {date,shift,plannedMinutes:shift?plannedShiftMinutes(shift):0};
    });
    return {employeeId:e.id,name:e.name,cells,plannedMinutes:cells.reduce((sum,c)=>sum+c.plannedMinutes,0)};
  });
  const totals:BoardTotal[]=days.map((date,i)=>{
    let assigned=0,working=0,off=0,unassigned=0,plannedMinutes=0;
    for(const row of rows){
      // Employees who have not joined by this date do not enter its denominator.
      const employee=employeeById.get(row.employeeId)!;
      if(employee.joinDate>date)continue;
      const cell=row.cells[i];
      if(!cell.shift)unassigned++;
      else {
        assigned++;
        if(cell.shift.kind==='OFF')off++;
        else working++;
        plannedMinutes+=cell.plannedMinutes;
      }
    }
    return {date,assigned,working,off,unassigned,plannedMinutes};
  });
  return {days,rows,totals,totalPlannedMinutes:rows.reduce((sum,r)=>sum+r.plannedMinutes,0)};
}

/** Exact duration display; decimal hours would round one-minute shifts incorrectly. */
export function formatRosterMinutes(minutes:number):string{
  if(!Number.isSafeInteger(minutes)||minutes<0||minutes>31*500*1440)
    throw new RangeError('INVALID_ROSTER_DURATION');
  return Math.floor(minutes/60)+'h '+minutes%60+'m';
}
