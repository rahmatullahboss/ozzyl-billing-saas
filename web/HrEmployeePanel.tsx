import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';
import {HrPayrollPreview} from './HrPayrollPreview';
import {parsePayrollMinor} from '../shared/hr-payroll-preview.ts';

type Employee={id:string;name:string;phone:string;roleTitle:string;department:string;joinDate:string;status:'active'|'inactive';baseSalaryMinor?:number};
type Attendance={id:string;employeeId:string;attendanceDate:string;status:string;note:string|null};

async function getJson<T>(url:string):Promise<T>{
  const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
  const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T;
}
async function sendJson<T>(url:string,method:'POST'|'PUT'|'PATCH',body:unknown):Promise<T>{
  const r=await fetch(url,{method,credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T;
}

export function HrEmployeePanel({shopId}:{shopId:string}){
  return <ShopHrEmployeePanel key={shopId} shopId={shopId}/>;
}
function ShopHrEmployeePanel({shopId}:{shopId:string}){
  const today=new Date().toISOString().slice(0,10);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [attendance,setAttendance]=useState<Attendance[]>([]);
  const [name,setName]=useState(''); const [phone,setPhone]=useState(''); const [roleTitle,setRoleTitle]=useState(''); const [department,setDepartment]=useState('');
  const [baseSalary,setBaseSalary]=useState('');
  const [joinDate,setJoinDate]=useState(today); const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/hr';

  async function load(){
    setBusy(true);setErr('');
    try{
      const [e,a]=await Promise.all([
        getJson<Employee[]>(base+'/employees'),
        getJson<Attendance[]>(base+'/attendance?from='+encodeURIComponent(today)+'&to='+encodeURIComponent(today))
      ]);
      setEmployees(e); setAttendance(a);
    }catch{ setErr('HR তথ্য লোড করা যায়নি।'); } finally{ setBusy(false); }
  }
  useEffect(()=>{ void load(); },[shopId]);

  async function addEmployee(){
    if(!name.trim()||!phone.trim()||!roleTitle.trim()||!department.trim()) return;
    let baseSalaryMinor:number|undefined;
    try{baseSalaryMinor=baseSalary===''?undefined:parsePayrollMinor(baseSalary);}catch{setErr('মূল বেতন minor units-এ সঠিকভাবে লিখুন।');return;}
    setBusy(true);setErr('');setMsg('');
    try{
      await sendJson(base+'/employees','POST',{name:name.trim(),phone:phone.trim(),roleTitle:roleTitle.trim(),department:department.trim(),joinDate,status:'active',baseSalaryMinor});
      setName('');setPhone('');setRoleTitle('');setDepartment('');setBaseSalary(''); setMsg('কর্মী যোগ হয়েছে (non-posting HR master)।');
      await load();
    }catch{ setErr('কর্মী যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }

  async function mark(employeeId:string,status:string){
    setBusy(true);setErr('');setMsg('');
    try{
      await sendJson(base+'/attendance','PUT',{employeeId,attendanceDate:today,status});
      setMsg('Attendance সেভ হয়েছে।'); await load();
    }catch{ setErr('Attendance সেভ করা যায়নি।'); } finally{ setBusy(false); }
  }

  const attByEmp=new Map(attendance.map(a=>[a.employeeId,a.status]));
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="HR Employees">
    <div className="account-settings-section-head"><div>
      <h2>HR / Employees (bounded)</h2>
      <p>কর্মী তালিকা ও আজকের attendance (owner-only)। Payroll preview আছে; কোনো payroll/payment posting নেই।</p>
    </div></div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}
    {err&&<p role="alert" className="error-text">{err}</p>}
    {msg&&<p role="status">{msg}</p>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" aria-label="Employee name" />
      <input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Phone" aria-label="Phone" />
      <input value={roleTitle} onChange={e=>setRoleTitle(e.target.value)} placeholder="Role" aria-label="Role" />
      <input value={department} onChange={e=>setDepartment(e.target.value)} placeholder="Department" aria-label="Department" />
      <input type="date" value={joinDate} onChange={e=>setJoinDate(e.target.value)} aria-label="Join date" />
      <input inputMode="numeric" value={baseSalary} onChange={e=>setBaseSalary(e.target.value)} placeholder="Base salary (minor, optional)" aria-label="Base salary in minor units (optional)" />
      <button type="button" className="btn-secondary" onClick={()=>void addEmployee()} disabled={busy}>Add employee</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    <div style={{overflow:'auto'}}>
      {employees.map(e=>(
        <div key={e.id} style={{display:'flex',gap:8,alignItems:'center',marginBottom:6,flexWrap:'wrap'}}>
          <strong>{e.name}</strong><span>{e.roleTitle}</span><span>{e.department}</span><span>{e.status}</span>
          <span>Today: {attByEmp.get(e.id)||'—'}</span>
          {(['PRESENT','LATE','ABSENT','LEAVE'] as const).map(s=>
            <button key={s} type="button" className="btn-secondary" onClick={()=>void mark(e.id,s)} disabled={busy}>{s}</button>
          )}
          <HrPayrollPreview key={e.id} employee={e}/>
        </div>
      ))}
      {!busy && employees.length===0 && <p>কোনো কর্মী নেই।</p>}
    </div>
  </section>;
}
