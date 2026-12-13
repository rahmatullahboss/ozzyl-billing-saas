import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';
import {HrPayrollPreview} from './HrPayrollPreview';
import {HrPayrollRegister} from './HrPayrollRegister';
import {parsePayrollTaka,formatPayrollTaka} from '../shared/hr-payroll-preview.ts';

type Employee={id:string;shopId:string;name:string;phone:string;roleTitle:string;department:string;joinDate:string;status:'active'|'inactive';baseSalaryMinor?:number};
type Attendance={id:string;shopId:string;employeeId:string;attendanceDate:string;status:string;note:string|null};

async function getJson<T>(url:string):Promise<T>{
  const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
  const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T;
}
async function sendJson<T>(url:string,method:'POST'|'PUT'|'PATCH',body:unknown):Promise<T>{
  const r=await fetch(url,{method,credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T;
}

export function HrEmployeePanel({shopId,shopName}:{shopId:string;shopName?:string}){
  return <ShopHrEmployeePanel key={shopId} shopId={shopId} shopName={shopName}/>;
}
function ShopHrEmployeePanel({shopId,shopName}:{shopId:string;shopName?:string}){
  const today=new Date().toISOString().slice(0,10);
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [attendance,setAttendance]=useState<Attendance[]>([]);
  const [name,setName]=useState(''); const [phone,setPhone]=useState(''); const [roleTitle,setRoleTitle]=useState(''); const [department,setDepartment]=useState('');
  const [baseSalary,setBaseSalary]=useState('');
  const [ready,setReady]=useState(false);
  const [salaryEdit,setSalaryEdit]=useState<{id:string;expected:number|null;value:string}|null>(null);
  const [joinDate,setJoinDate]=useState(today); const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/hr';

  async function load(){
    setBusy(true);setReady(false);setErr('');setSalaryEdit(null);
    try{
      const [e,a]=await Promise.all([
        getJson<Employee[]>(base+'/employees'),
        getJson<Attendance[]>(base+'/attendance?from='+encodeURIComponent(today)+'&to='+encodeURIComponent(today))
      ]);
      if(!Array.isArray(e)||!Array.isArray(a)||e.some(x=>x.shopId!==shopId)||a.some(x=>x.shopId!==shopId))throw Error('INVALID_HR_SNAPSHOT');
      setEmployees(e); setAttendance(a);setReady(true);
    }catch{ setErr('HR তথ্য লোড করা যায়নি।'); } finally{ setBusy(false); }
  }
  useEffect(()=>{ void load(); },[shopId]);

  async function addEmployee(){
    if(busy||!ready||!name.trim()||!phone.trim()||!roleTitle.trim()||!department.trim()) return;
    let baseSalaryMinor:number|undefined;
    try{baseSalaryMinor=baseSalary===''?undefined:parsePayrollTaka(baseSalary);}catch{setErr('মূল বেতন টাকায় সঠিকভাবে লিখুন।');return;}
    setBusy(true);setErr('');setMsg('');
    try{
      await sendJson(base+'/employees','POST',{name:name.trim(),phone:phone.trim(),roleTitle:roleTitle.trim(),department:department.trim(),joinDate,status:'active',baseSalaryMinor});
      setName('');setPhone('');setRoleTitle('');setDepartment('');setBaseSalary(''); setMsg('কর্মী যোগ হয়েছে (non-posting HR master)।');
      await load();
    }catch{ setErr('কর্মী যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }

  async function saveSalary(){
    if(busy||!ready||!salaryEdit)return;
    const edit=salaryEdit;let value:number|null;
    try{value=edit.value===''?null:parsePayrollTaka(edit.value);}catch{setErr('বেতনের অঙ্ক সঠিক নয়।');return;}
    setBusy(true);setReady(false);setErr('');setMsg('');
    try{
      const r=await sendJson<Employee>(base+'/employees/'+encodeURIComponent(edit.id),'PATCH',{baseSalaryMinor:value,expectedBaseSalaryMinor:edit.expected});
      if(r.shopId!==shopId||r.id!==edit.id||(r.baseSalaryMinor??null)!==value)throw Error('SALARY_ACK_UNCONFIRMED');
      setMsg('বর্তমান মূল বেতন আপডেট হয়েছে। আগের মাসের বেতন পরিবর্তন হয়নি।');
      await load();
    }catch{setErr('বেতন পরিবর্তনের ফল নিশ্চিত নয় বা অন্য পরিবর্তন হয়েছে। Refresh করে বর্তমান বেতন দেখুন।');}
    finally{setBusy(false);}
  }
  async function mark(employeeId:string,status:string){
    if(!ready||busy)return;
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
      <p>কর্মী তালিকা ও আজকের attendance (owner-only)। Payroll register, salary expense ও manual payment record আছে; GL posting নেই।</p>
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
      <input inputMode="decimal" value={baseSalary} onChange={e=>setBaseSalary(e.target.value)} placeholder="Base salary (৳, optional)" aria-label="Base salary in taka (optional)" />
      <button type="button" className="btn-secondary" onClick={()=>void addEmployee()} disabled={busy||!ready}>Add employee</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    {ready&&<HrPayrollRegister key={shopId} shopId={shopId} shopName={shopName??'Shop '+shopId} employees={employees}/>}
    <div style={{overflow:'auto'}}>
      {ready&&employees.map(e=>(
        <div key={e.id} style={{display:'flex',gap:8,alignItems:'center',marginBottom:6,flexWrap:'wrap'}}>
          <strong>{e.name}</strong><span>{e.roleTitle}</span><span>{e.department}</span><span>{e.status}</span>
          <span>Today: {attByEmp.get(e.id)||'—'}</span>
          {(['PRESENT','LATE','ABSENT','LEAVE'] as const).map(s=>
            <button key={s} type="button" className="btn-secondary" onClick={()=>void mark(e.id,s)} disabled={busy}>{s}</button>
          )}
          <span>Current base: {e.baseSalaryMinor===undefined?'Not configured':'৳'+formatPayrollTaka(e.baseSalaryMinor)}</span>
          <button type="button" className="btn-secondary" disabled={busy} onClick={()=>setSalaryEdit({id:e.id,expected:e.baseSalaryMinor??null,value:e.baseSalaryMinor===undefined?'':formatPayrollTaka(e.baseSalaryMinor)})}>Edit current salary</button>
          {salaryEdit?.id===e.id&&<div style={{flexBasis:'100%'}}><label>Current monthly base salary (৳) <input inputMode="decimal" value={salaryEdit.value} disabled={busy} onChange={ev=>setSalaryEdit(s=>s?{...s,value:ev.target.value}:null)}/></label><p>ফাঁকা রাখলে বর্তমান বেতন অনির্ধারিত হবে। এটি historical salary revision বা pay run নয়।</p><button type="button" disabled={busy} onClick={()=>void saveSalary()}>Save salary</button><button type="button" disabled={busy} onClick={()=>setSalaryEdit(null)}>Cancel</button></div>}
          <HrPayrollPreview key={e.id+':'+String(e.baseSalaryMinor)} employee={e}/>
        </div>
      ))}
      {!busy && employees.length===0 && <p>কোনো কর্মী নেই।</p>}
    </div>
  </section>;
}
