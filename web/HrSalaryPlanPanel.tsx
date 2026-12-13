import React,{useEffect,useRef,useState} from 'react';
import {formatPayrollTaka,parsePayrollTaka} from '../shared/hr-payroll-preview.ts';
type Plan={id:string;shopId:string;employeeId:string;effectiveMonth:string;revision:number;requestId:string;baseSalaryMinor:number;reason:string;actorId:string;createdAt:string};
type Snapshot={shopId:string;employeeId:string;period:string;effective:Plan|null;expectedRevision:number;canChange:boolean;nextEffectiveMonth:string|null;history:Plan[];historyTruncated:boolean};
const money=(n:number)=>'৳'+formatPayrollTaka(n);
const monthPattern=/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/;
async function req<T>(url:string,body?:unknown):Promise<T>{const r=await fetch(url,{method:body===undefined?'GET':'PUT',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;}
export function HrSalaryPlanPanel({shopId,employeeId,period,onUse,allowUse}:{shopId:string;employeeId:string;period:string;onUse:(amount:number)=>void;allowUse:boolean}){
 const [open,setOpen]=useState(false),[month,setMonth]=useState(period),[data,setData]=useState<Snapshot|null>(null),[salary,setSalary]=useState(''),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const running=useRef(false),alive=useRef(true),base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/salary-plan';
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const validPlan=(r:Plan)=>r&&r.shopId===shopId&&r.employeeId===employeeId&&!!r.id&&!!r.requestId&&monthPattern.test(r.effectiveMonth)&&Number.isInteger(r.revision)&&r.revision>0&&Number.isSafeInteger(r.baseSalaryMinor)&&r.baseSalaryMinor>=0&&r.baseSalaryMinor<=1000000000000;
 async function read(){const s=await req<Snapshot>(base+'?employeeId='+encodeURIComponent(employeeId)+'&period='+encodeURIComponent(month));
 if(!s||s.shopId!==shopId||s.employeeId!==employeeId||s.period!==month||typeof s.canChange!=='boolean'||!Number.isInteger(s.expectedRevision)||s.expectedRevision<0||!Array.isArray(s.history)||s.history.length>50||s.history.some(r=>!validPlan(r))||s.effective!==null&&(!validPlan(s.effective)||s.effective.effectiveMonth>month)||s.expectedRevision!==(s.effective?.effectiveMonth===month?s.effective.revision:0))throw Error('INVALID_SALARY_PLAN');return s;}
 function accept(s:Snapshot){setData(s);setSalary(s.effective?formatPayrollTaka(s.effective.baseSalaryMinor):'');setReason('');setConfirm(false);}
 function reset(){setData(null);setSalary('');setReason('');setConfirm(false);setError('');setMessage('');}
 async function load(){if(running.current||!monthPattern.test(month))return;running.current=true;setBusy(true);reset();try{accept(await read());}catch{setError('Salary schedule লোড করা যায়নি।');}finally{running.current=false;setBusy(false);}}
 let amount:number|null=null;try{amount=parsePayrollTaka(salary);}catch{}
 async function save(){if(running.current||!data?.canChange||!confirm||amount===null||reason.trim().length<8||!globalThis.crypto?.randomUUID)return;
 const v={employeeId,period:month,baseSalaryMinor:amount,expectedRevision:data.expectedRevision,requestId:crypto.randomUUID(),reason:reason.trim()};
 running.current=true;setBusy(true);reset();try{
 const ack=await req<Plan>(base,v),fresh=await read();
 const matches=(r:Plan|null)=>!!r&&validPlan(r)&&r.effectiveMonth===month&&r.revision===v.expectedRevision+1&&r.requestId===v.requestId&&r.baseSalaryMinor===v.baseSalaryMinor&&r.reason===v.reason;
 if(!matches(ack)||!matches(fresh.effective)||ack.id!==fresh.effective?.id)throw Error('UNCONFIRMED');
 if(alive.current){accept(fresh);setMessage('Effective salary সংরক্ষিত ও যাচাই হয়েছে।');}
 }catch{if(alive.current)setError('Salary revision বদলেছে বা মাস অনুমোদিত হয়েছে। Reload করে যাচাই করুন; স্বয়ংক্রিয়ভাবে আবার Save হয়নি।');}
 finally{running.current=false;if(alive.current)setBusy(false);}}
 return <section aria-label="Effective salary schedule"><h4>Effective Salary Schedule</h4><p>মাসের শুরু থেকে কার্যকর বেতন। অনুমোদিত Payroll বদলাবে না। মাঝমাসের proration স্বয়ংক্রিয় নয়। বর্তমান Employee salary ঐতিহাসিক প্রমাণ নয়।</p>
 <button type="button" disabled={busy} aria-expanded={open} onClick={()=>{reset();setOpen(v=>!v);}}>Salary schedule</button>
 {open&&<><label>Salary effective month <input type="month" disabled={busy} value={month} onChange={e=>{reset();setMonth(e.target.value);}}/></label>
 <button type="button" disabled={busy||!monthPattern.test(month)} onClick={()=>void load()}>Load effective salary</button>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {data&&<><p>{data.effective?'Effective base '+money(data.effective.baseSalaryMinor)+' since '+data.effective.effectiveMonth+' · Revision '+data.effective.revision:'No reviewed salary schedule for this month'}</p>
 {data.nextEffectiveMonth&&<p>Next effective month: {data.nextEffectiveMonth}</p>}
 {allowUse&&month===period&&data.effective&&<button type="button" disabled={busy} onClick={()=>onUse(data.effective!.baseSalaryMinor)}>Use effective salary in payroll</button>}
 {data.canChange?<fieldset disabled={busy}><legend>Record reviewed salary rate</legend><label>Effective base salary (৳) <input inputMode="decimal" value={salary} onChange={e=>{setSalary(e.target.value);setConfirm(false);}}/></label><label>Salary change reason <input maxLength={300} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false);}}/></label><label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> এই মাস থেকে পরবর্তী নির্ধারিত salary change পর্যন্ত এই বেতন কার্যকর হবে।</label><button type="button" disabled={!confirm||amount===null||reason.trim().length<8} onClick={()=>void save()}>Save salary schedule</button></fieldset>:<p>এই effective month পরিবর্তন করা যাবে না: employee join date অথবা অনুমোদিত Payroll দ্বারা সুরক্ষিত।</p>}
 <details><summary>Salary revision history</summary>{data.historyTruncated&&<p>সর্বশেষ ৫০টি revision। নির্দিষ্ট পুরোনো মাস নির্বাচন করে কার্যকর rate দেখুন।</p>}<div style={{overflowX:'auto'}}><table><thead><tr><th>Effective month</th><th>Revision</th><th>Base</th><th>Reason</th></tr></thead><tbody>{data.history.map(r=><tr key={r.id}><td>{r.effectiveMonth}</td><td>{r.revision}</td><td>{money(r.baseSalaryMinor)}</td><td>{r.reason}</td></tr>)}</tbody></table></div></details>
 </>}
 </>}
 </section>;
}
