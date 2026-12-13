import React,{useEffect,useRef,useState} from 'react';
import {HR_USAGE_LEAVE_TYPES,type UsageLeaveType} from '../shared/hr-approved-leave-usage.ts';
import {calendarDaysInYear,validateLeaveQuotas,leaveBalance,type LeaveQuotas,type LeaveCounts} from '../shared/hr-leave-entitlement.ts';
type Employee={id:string;shopId:string;name:string;joinDate:string;status:'active'|'inactive'};
type Policy={id:string;shopId:string;employeeId:string;year:number;revision:number;requestId:string;quotas:LeaveQuotas;reason:string};
type Snapshot={shopId:string;employeeId:string;year:number;policy:Policy|null;balances:ReturnType<typeof leaveBalance>;pendingRequestCount:number;basis:'CALENDAR_DAYS';postingAllowed:false};
const blank=()=>({CASUAL:'',SICK:'',UNPAID:'',OTHER:''});
function readQuota(input:string):number|null{
 if(input==='')return null;
 if(!/^\d{1,3}$/.test(input))throw Error('INVALID_QUOTA');
 return Number(input);
}
function checkSnapshot(value:Snapshot,shopId:string,employeeId:string,year:number):Snapshot{
 if(!value||value.shopId!==shopId||value.employeeId!==employeeId||value.year!==year||
 value.basis!=='CALENDAR_DAYS'||value.postingAllowed!==false||!Array.isArray(value.balances)||value.balances.length!==4||
 !Number.isSafeInteger(value.pendingRequestCount)||value.pendingRequestCount<0)throw Error('INVALID_SNAPSHOT');
 const policy=value.policy;
 if(policy!==null){
  if(!policy||policy.shopId!==shopId||policy.employeeId!==employeeId||policy.year!==year||!Number.isInteger(policy.revision)||policy.revision<1)throw Error('INVALID_POLICY');
  validateLeaveQuotas(year,policy.quotas);
 }
 const used={} as Record<UsageLeaveType,number>;
 for(const type of HR_USAGE_LEAVE_TYPES){const matches=value.balances.filter(x=>x.type===type);if(matches.length!==1)throw Error('INVALID_BALANCE');used[type]=matches[0].used;}
 const calculated=leaveBalance(year,policy?.quotas??null,used as LeaveCounts);
 for(const x of calculated){const r=value.balances.find(b=>b.type===x.type);if(!r||r.entitlement!==x.entitlement||r.remaining!==x.remaining)throw Error('INVALID_BALANCE');}
 return value;
}
async function request<T>(url:string,body?:unknown):Promise<T>{
 const r=await fetch(url,{method:body===undefined?'GET':'PUT',cache:'no-store',credentials:'same-origin',redirect:'error',
 headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;
}
export function HrLeaveEntitlementPanel({shopId,employees}:{shopId:string;employees:readonly Employee[]}){
 const [open,setOpen]=useState(false),[employeeId,setEmployeeId]=useState(''),[year,setYear]=useState(String(new Date().getFullYear()));
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[quotas,setQuotas]=useState(blank),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const generation=useRef(0),inFlight=useRef(false);
 useEffect(()=>()=>{generation.current++;},[]);
 const employee=employees.find(e=>e.id===employeeId&&e.shopId===shopId);
 const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/leave-entitlement';
 function reset(){generation.current++;setSnapshot(null);setQuotas(blank());setReason('');setMessage('');setError('');setBusy(false);}
 function accept(s:Snapshot){setSnapshot(s);setQuotas(Object.fromEntries(HR_USAGE_LEAVE_TYPES.map(t=>[t,s.policy?.quotas[t]===null||s.policy?.quotas[t]===undefined?'':String(s.policy.quotas[t])])) as ReturnType<typeof blank>);setReason('');}
 async function read(id:string,y:number){return checkSnapshot(await request<Snapshot>(base+'?employeeId='+encodeURIComponent(id)+'&year='+y),shopId,id,y);}
 async function load(){
  if(inFlight.current||!employee)return;
  const y=Number(year);try{if(!/^\d{4}$/.test(year))throw Error('YEAR');calendarDaysInYear(y);}catch{setError('সঠিক বছর নির্বাচন করুন।');return;}
  const g=++generation.current;inFlight.current=true;setBusy(true);setSnapshot(null);setError('');setMessage('');
  try{const s=await read(employee.id,y);if(g===generation.current)accept(s);}
  catch{if(g===generation.current)setError('Leave balance লোড করা যায়নি।');}
  finally{inFlight.current=false;if(g===generation.current)setBusy(false);}
 }
 async function save(){
  if(inFlight.current||!snapshot||!employee||employee.status!=='active'||!reason.trim())return;
  let values:LeaveQuotas;try{values=Object.fromEntries(HR_USAGE_LEAVE_TYPES.map(t=>[t,readQuota(quotas[t])])) as LeaveQuotas;validateLeaveQuotas(snapshot.year,values);}catch{setError('দিনের সংখ্যা সঠিকভাবে লিখুন; ফাঁকা মান অনির্ধারিত।');return;}
  if(!globalThis.crypto?.randomUUID){setError('নিরাপদ request ID তৈরি করা যায়নি।');return;}
  const id=employee.id,y=snapshot.year,expectedRevision=snapshot.policy?.revision??0,requestId=crypto.randomUUID(),why=reason.trim(),g=++generation.current;
  inFlight.current=true;setBusy(true);setSnapshot(null);setError('');setMessage('');
  try{
   const result=await request<Policy>(base,{employeeId:id,year:y,quotas:values,reason:why,expectedRevision,requestId});
   const latest=await read(id,y);
   const matches=(p:Policy|null)=>!!p&&p.shopId===shopId&&p.employeeId===id&&p.year===y&&p.revision===expectedRevision+1&&p.requestId===requestId&&p.reason===why&&HR_USAGE_LEAVE_TYPES.every(t=>p.quotas[t]===values[t]);
   if(!matches(result)||!matches(latest.policy))throw Error('ACK_UNCONFIRMED');
   if(g===generation.current){accept(latest);setMessage('বার্ষিক Leave entitlement সংরক্ষিত হয়েছে।');}
  }catch{if(g===generation.current)setError('সংরক্ষণের ফল নিশ্চিত নয় বা revision বদলেছে। Load balance দিয়ে বর্তমান তথ্য যাচাই করুন; পুনরায় স্বয়ংক্রিয় Save করা হয়নি।');}
  finally{inFlight.current=false;if(g===generation.current)setBusy(false);}
 }
 return <section aria-label="Annual leave entitlement">
  <h3>Annual Leave Balance / বার্ষিক ছুটির হিসাব</h3>
  <p>মালিক নির্ধারিত calendar-day quota। ফাঁকা মান অনির্ধারিত, ০ মান শূন্য entitlement। অতিরিক্ত ব্যবহারে ঋণাত্মক balance দেখাবে; approval, attendance বা salary পরিবর্তন করবে না। কর্মদিবস, holiday, carry-forward ও statutory accrual এই হিসাবে নেই।</p>
  <button type="button" className="btn-secondary" aria-expanded={open} disabled={busy} onClick={()=>{reset();setOpen(v=>!v);}}>Annual leave balance</button>
  {open&&<div><label>Entitlement employee <select value={employeeId} disabled={busy} onChange={e=>{reset();setEmployeeId(e.target.value);}}><option value="">নির্বাচন করুন</option>{employees.filter(e=>e.shopId===shopId).map(e=><option key={e.id} value={e.id}>{e.name} ({e.status})</option>)}</select></label>
   <label>Entitlement year <input type="number" min={1900} max={9999} value={year} disabled={busy} onChange={e=>{reset();setYear(e.target.value);}}/></label>
   <button type="button" className="btn-secondary" disabled={busy||!employee} onClick={()=>void load()}>Load balance</button>
   {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
   {snapshot&&<><p>Saved revision: {snapshot.policy?.revision??0} · Pending requests: {snapshot.pendingRequestCount}</p>
    <div style={{overflowX:'auto'}}><table><thead><tr><th>Type</th><th>Saved quota</th><th>Approved days</th><th>Remaining</th><th>New quota</th></tr></thead><tbody>{snapshot.balances.map(b=><tr key={b.type}><th scope="row">{b.type}</th><td>{b.entitlement??'Not configured'}</td><td>{b.used}</td><td>{b.remaining??'Unknown'}</td><td><input aria-label={b.type+' quota'} inputMode="numeric" value={quotas[b.type]} maxLength={3} disabled={busy||employee?.status!=='active'} onChange={e=>setQuotas(q=>({...q,[b.type]:e.target.value}))}/></td></tr>)}</tbody></table></div>
    <label>Entitlement change reason <input value={reason} maxLength={300} disabled={busy||employee?.status!=='active'} onChange={e=>setReason(e.target.value)}/></label>
    <button type="button" className="btn-secondary" disabled={busy||employee?.status!=='active'||!reason.trim()} onClick={()=>void save()}>Save entitlement</button>
   </>}
  </div>}
 </section>;
}
