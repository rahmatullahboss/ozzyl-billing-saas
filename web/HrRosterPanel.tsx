import React,{useEffect,useRef,useState} from 'react';
import type {RosterShift} from '../shared/hr-roster-contract.ts';
import {buildRosterBoard,rosterWindowDays,formatRosterMinutes} from '../shared/hr-roster-board.ts';
import {HR_ROSTER_PRESETS,selectRosterShift,describeRosterShift,formatRosterClock,presetForRosterShift,type HrRosterPreset} from '../shared/hr-roster-presets.ts';
import {HrRosterAttendanceReviewPanel} from './HrRosterAttendanceReviewPanel';
import {HrRosterLeaveReviewPanel} from './HrRosterLeaveReviewPanel';
import './restaurant-owner-settings.css';

type Employee={id:string;shopId:string;name:string;department:string;roleTitle:string;joinDate:string;status:'active'|'inactive'};
type Assignment={id:string;shopId:string;employeeId:string;date:string;revision:number;requestId:string;shift:RosterShift};
type Snapshot={employees:Employee[];assignments:Assignment[]};
type RosterView='DAY'|'NEXT_SEVEN';
function sameRosterShift(a:RosterShift,b:RosterShift){return !!a&&a.kind===b.kind&&a.startMinute===b.startMinute&&a.endMinute===b.endMinute&&a.endDayOffset===b.endDayOffset;}
async function getJson<T>(url:string):Promise<T>{
  const r=await fetch(url,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json','x-ozzyl-client':'1'}});
  if(!r.ok)throw new Error('HTTP_'+r.status);
  return r.json() as Promise<T>;
}
async function putJson<T>(url:string,body:unknown):Promise<T>{
  const r=await fetch(url,{method:'PUT',credentials:'same-origin',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},
    body:JSON.stringify(body)});
  if(!r.ok)throw new Error('HTTP_'+r.status);
  return r.json() as Promise<T>;
}

/** Candidate UI, intentionally NOT mounted until migration/writer review and local QA pass. */
export function HrRosterPanel({shopId}:{shopId:string}){
  return <HrRosterPanelForShop key={shopId} shopId={shopId}/>;
}
function HrRosterPanelForShop({shopId}:{shopId:string}){
  const base='/api/shops/'+encodeURIComponent(shopId)+'/hr';
  const [day,setDay]=useState('');
  const [view,setView]=useState<RosterView>('DAY');
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [assignments,setAssignments]=useState<Assignment[]>([]);
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [retry,setRetry]=useState(0);
  const [editing,setEditing]=useState<string|null>(null);
  const [preset,setPreset]=useState<HrRosterPreset>('MORNING');
  const [start,setStart]=useState('08:00');
  const [end,setEnd]=useState('14:00');
  const [nextDay,setNextDay]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const epoch=useRef(0);
  const saveInFlight=useRef(false);
  function invalidateForSelection(){
    // Discard in-flight GET responses immediately, before the next effect cleanup.
    epoch.current++;
    setReady(false);setEditing(null);setAssignments([]);setEmployees([]);
    setError('');setMessage('');
  }
  async function readSnapshot(date:string,mode:RosterView):Promise<Snapshot>{
    const dates=rosterWindowDays(date,mode==='DAY'?1:7);
    const last=dates[dates.length-1];
    const [staff,result]=await Promise.all([
      getJson<Employee[]>(base+'/employees'),
      getJson<{items:Assignment[];truncated:boolean}>(base+'/roster?from='+encodeURIComponent(date)+'&to='+encodeURIComponent(last))
    ]);
    if(!Array.isArray(staff)||staff.length>=500||!result||!Array.isArray(result.items)||result.truncated||
       staff.some(e=>e.shopId!==shopId)||
       result.items.some(a=>a.shopId!==shopId||!dates.includes(a.date)||!staff.some(e=>e.id===a.employeeId)))
      throw new Error('ROSTER_SNAPSHOT_UNTRUSTED');
    // Reject duplicates, invalid shifts and incomplete employee responses before exposing a board.
    buildRosterBoard(date,staff,result.items,dates.length);
    return {employees:staff,assignments:result.items};
  }
  useEffect(()=>{
    const current=++epoch.current;
    setReady(false);setEditing(null);setError('');setMessage('');
    if(!day){setEmployees([]);setAssignments([]);setBusy(false);return()=>{epoch.current++;};}
    setBusy(true);
    void readSnapshot(day,view).then(s=>{
      if(epoch.current!==current)return;
      setEmployees(s.employees);setAssignments(s.assignments);setReady(true);
    }).catch(()=>{
      if(epoch.current===current)setError('Roster লোড করা যায়নি; Save বন্ধ রাখা হয়েছে।');
    }).finally(()=>{if(epoch.current===current)setBusy(false);});
    return()=>{epoch.current++;};
  },[shopId,day,view,retry]);

  const activeStaff=employees.filter(e=>e.status==='active');
  function beginEdit(id:string){
    if(!ready||busy)return;
    const existing=assignments.find(a=>a.employeeId===id);
    const shift=existing?.shift;
    setEditing(id);setPreset(shift?presetForRosterShift(shift):'MORNING');
    setStart(shift?.kind==='SHIFT'?formatRosterClock(shift.startMinute):'08:00');
    setEnd(shift?.kind==='SHIFT'?formatRosterClock(shift.endMinute):'14:00');
    setNextDay(shift?.kind==='SHIFT'?shift.endDayOffset===1:false);
    setMessage('');setError('');
  }
  async function save(){
    if(saveInFlight.current||busy||!ready||!day||!editing)return;
    const employee=activeStaff.find(e=>e.id===editing&&e.joinDate<=day);
    if(!employee){setError('এই তারিখে কর্মীর দায়িত্ব নির্ধারণ করা যাবে না।');return;}
    let shift:RosterShift;
    try{shift=selectRosterShift(preset,{start,end,nextDay});}
    catch{setError('Shift সময় ভুল বা ২৪ ঘণ্টার বেশি।');return;}
    if(!globalThis.crypto?.randomUUID){setError('Secure request ID পাওয়া যায়নি।');return;}
    const requestId=globalThis.crypto.randomUUID();
    const existing=assignments.find(a=>a.employeeId===employee.id);
    const payload={employeeId:employee.id,date:day,expectedRevision:existing?.revision??0,requestId,shift};
    const current=epoch.current;
    saveInFlight.current=true;setBusy(true);setReady(false);setError('');setMessage('');
    let mutationError='';
    try {
      const written=await putJson<Assignment>(base+'/roster',payload);
      if(written.requestId!==requestId||written.shopId!==shopId||written.employeeId!==employee.id||written.date!==day||written.revision!==payload.expectedRevision+1||!sameRosterShift(written.shift,shift))
        throw new Error('ROSTER_RESPONSE_UNTRUSTED');
    } catch(err) {
      mutationError=err instanceof Error?err.message:'UNKNOWN_OUTCOME';
    }
    // Always reconcile with a fresh authoritative read. Do not auto-repeat an unknown write.
    try{
      const latest=await readSnapshot(day,view);
      if(epoch.current!==current)return;
      setEmployees(latest.employees);setAssignments(latest.assignments);
      setReady(true);setEditing(null);
      if(latest.assignments.some(a=>a.requestId===requestId&&a.shopId===shopId&&a.employeeId===employee.id&&a.date===day&&a.revision===payload.expectedRevision+1&&sameRosterShift(a.shift,shift))){
        setMessage('Duty Shift সংরক্ষিত হয়েছে। এটি Attendance বা Payroll নয়।');
      }else if(mutationError==='HTTP_409'){
        setError('অন্য কোনো পরিবর্তনের সঙ্গে সংঘর্ষ হয়েছে। নতুন Revision দেখে আবার নির্বাচন করুন।');
      }else if(mutationError){
        setError('পরিবর্তনের ফল নিশ্চিত নয়। তালিকা যাচাই করুন; আগের request স্বয়ংক্রিয়ভাবে আবার পাঠানো হয়নি।');
      }else{
        setError('Server acknowledgement ও বর্তমান roster মিলছে না। আবার Save না করে পর্যালোচনা করুন।');
      }
    }catch{
      if(epoch.current===current){setReady(false);setError('নতুন roster যাচাই করা যায়নি। Refresh না করা পর্যন্ত Save বন্ধ।');}
    }finally{
      saveInFlight.current=false;
      if(epoch.current===current)setBusy(false);
    }
  }
  const byEmployee=new Map(assignments.filter(a=>a.date===day).map(a=>[a.employeeId,a]));
  const board=ready&&day&&view==='NEXT_SEVEN'?buildRosterBoard(day,employees,assignments,7):null;
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="Duty roster">
    <div className="account-settings-section-head"><div>
      <h2>Duty Roster / ডিউটি রোস্টার</h2>
      <p>Owner-only planned shift। রাত পেরোনো shift সমর্থিত; Punch, Attendance ও Payroll পরিবর্তিত হয় না।</p>
    </div></div>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginBottom:10}}>
      <label>Start date <input type="date" value={day} disabled={busy} onChange={e=>{invalidateForSelection();setDay(e.target.value);}}/></label>
      <label>View <select value={view} disabled={busy} onChange={e=>{invalidateForSelection();setView(e.target.value as RosterView);}}>
        <option value="DAY">Selected day / একটি দিন</option>
        <option value="NEXT_SEVEN">Next 7 days / সাত দিন</option>
      </select></label>
      <button type="button" className="btn-secondary" disabled={busy||!day}
        onClick={()=>setRetry(v=>v+1)}>Refresh</button>
    </div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}
    {ready&&view==='DAY'&&<div style={{overflowX:'auto'}}>
      <table><caption>{day} — {activeStaff.length} active employee(s), {assignments.length} assigned</caption>
        <thead><tr><th>Employee</th><th>Department</th><th>Shift</th><th>Revision</th><th>Action</th></tr></thead>
        <tbody>{employees.map(e=>{
          const assignment=byEmployee.get(e.id);
          const eligible=e.status==='active'&&e.joinDate<=day;
          return <React.Fragment key={e.id}>
            <tr><th scope="row">{e.name}</th><td>{e.department}</td>
              <td>{assignment?describeRosterShift(assignment.shift):'Not assigned'}</td>
              <td>{assignment?.revision??'—'}</td>
              <td><button type="button" className="btn-secondary" disabled={busy||!eligible}
                onClick={()=>beginEdit(e.id)}>Select & Save</button></td>
            </tr>
            {editing===e.id&&<tr><td colSpan={5}>
              <fieldset disabled={busy} style={{border:'1px solid var(--border-color, #aaa)',padding:10}}>
                <legend>{e.name} — {day}</legend>
                <label>Shift
                  <select value={preset} onChange={ev=>setPreset(ev.target.value as HrRosterPreset)}>
                    {HR_ROSTER_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
                    <option value="CUSTOM">Custom / নিজস্ব সময়</option>
                  </select>
                </label>
                {preset==='CUSTOM'&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                  <label>Start <input type="time" value={start} onChange={ev=>setStart(ev.target.value)}/></label>
                  <label>End <input type="time" value={end} onChange={ev=>setEnd(ev.target.value)}/></label>
                  <label><input type="checkbox" checked={nextDay} onChange={ev=>setNextDay(ev.target.checked)}/> End next day</label>
                </div>}
                <p>পূর্বের shift পরিবর্তন করলে নতুন revision তৈরি হবে। সময়ের সংঘর্ষ server প্রত্যাখ্যান করবে।</p>
                <button type="button" className="btn-secondary" onClick={()=>void save()}>Save shift</button>
                <button type="button" className="btn-secondary" onClick={()=>setEditing(null)}>Cancel</button>
              </fieldset>
            </td></tr>}
          </React.Fragment>;
        })}</tbody>
      </table>
    </div>}
    {ready&&day&&view==='DAY'&&<HrRosterAttendanceReviewPanel
      key={shopId+':'+day+':'+retry}
      shopId={shopId} day={day} employees={employees} assignments={assignments}/>}
    {ready&&day&&view==='DAY'&&<HrRosterLeaveReviewPanel
      key={shopId+':'+day+':leave:'+retry}
      shopId={shopId} day={day} employees={employees} assignments={assignments}/>}
    {board&&<div style={{overflowX:'auto'}}>
      <p>সাত দিনের পরিকল্পিত Shift (start-date ভিত্তিক)। রাতের Shift পরের দিনে শেষ হলেও শুরু হওয়া দিনের হিসাবেই ঘণ্টা দেখানো হয়েছে; এটি উপস্থিতির হিসাব নয়।</p>
      <table>
        <caption>{board.days[0]} থেকে {board.days[6]} — {board.rows.length} বর্তমান active কর্মী</caption>
        <thead><tr><th scope="col">Employee</th>{board.days.map(d=><th key={d} scope="col">{d}</th>)}<th scope="col">Total hours</th></tr></thead>
        <tbody>
          {board.rows.map(row=><tr key={row.employeeId}>
            <th scope="row">{row.name}</th>
            {row.cells.map(cell=><td key={cell.date}>
              <button type="button" className="btn-secondary" disabled={busy}
                title={'Open '+cell.date+' for editing'} onClick={()=>{invalidateForSelection();setDay(cell.date);setView('DAY');}}>
                {cell.shift?describeRosterShift(cell.shift):'Unassigned'}
              </button>
            </td>)}
            <td>{formatRosterMinutes(row.plannedMinutes)}</td>
          </tr>)}
          <tr><th scope="row">Working / Off / Unassigned</th>
            {board.totals.map(t=><td key={t.date}>{t.working} / {t.off} / {t.unassigned}</td>)}
            <td>—</td>
          </tr>
          <tr><th scope="row">Planned hours (start date)</th>
            {board.totals.map(t=><td key={t.date}>{formatRosterMinutes(t.plannedMinutes)}</td>)}
            <td>{formatRosterMinutes(board.totalPlannedMinutes)}</td>
          </tr>
        </tbody>
      </table>
      <p>Unassigned মানে তথ্য নেই, OFF বা অনুপস্থিত নয়। কর্মীর কোনো দিনে Shift বদলাতে সেই দিনের ঘরে ক্লিক করুন।</p>
    </div>}
    {ready&&employees.length===0&&<p>কোনো কর্মী পাওয়া যায়নি। আগে Employee যোগ করুন।</p>}
  </section>;
}
