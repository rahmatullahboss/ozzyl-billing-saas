import React,{useEffect,useRef,useState} from 'react';
import {LEAVE_DECISIONS,type LeaveDecision} from '../shared/hr-leave-decision.ts';
import type {UsageLeave} from '../shared/hr-approved-leave-usage.ts';
import {hasExpectedLeaveCreation,hasExpectedLeaveDecision} from '../shared/hr-leave-acknowledgement.ts';
import {HrApprovedLeaveUsagePanel} from './HrApprovedLeaveUsagePanel';
import {HrLeaveEntitlementPanel} from './HrLeaveEntitlementPanel';
import './restaurant-owner-settings.css';
type Employee={id:string;shopId:string;name:string;status:'active'|'inactive';joinDate:string};
type Leave=UsageLeave&{shopId:string;reason:string|null};
const types=['CASUAL','SICK','UNPAID','OTHER'] as const;
type LeaveType=typeof types[number];
async function request<T>(url:string,body?:unknown):Promise<T>{
  const r=await fetch(url,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
    headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!r.ok){
    if(r.status===409){
      const failure=await r.json().catch(()=>null) as {code?:unknown}|null;
      if(failure?.code==='LEAVE_APPROVAL_OVERLAP')throw new Error('LEAVE_APPROVAL_OVERLAP');
    }
    throw new Error('HTTP_'+r.status);
  }
  return await r.json() as T;
}
export function HrLeavePanel({shopId}:{shopId:string}){
  // Switching tenants must remount every request, form, confirmation and list.
  return <HrLeavePanelForShop key={shopId} shopId={shopId}/>;
}
function HrLeavePanelForShop({shopId}:{shopId:string}){
  const base='/api/shops/'+encodeURIComponent(shopId)+'/hr';
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [leaves,setLeaves]=useState<Leave[]>([]);
  const [employeeId,setEmployeeId]=useState('');
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const [type,setType]=useState<LeaveType>('CASUAL');
  const [reason,setReason]=useState('');
  const [filter,setFilter]=useState('PENDING');
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false);
  const [confirm,setConfirm]=useState<{id:string;status:LeaveDecision}|null>(null);
  const inFlight=useRef(false);
  const mounted=useRef(false);
  async function refresh(){
    setReady(false);setConfirm(null);
    const [e,l]=await Promise.all([request<Employee[]>(base+'/employees'),request<Leave[]>(base+'/leaves')]);
    if(!Array.isArray(e)||!Array.isArray(l)||e.some(row=>row.shopId!==shopId)||l.some(row=>row.shopId!==shopId))throw new Error('INVALID_LEAVE_RESPONSE');
    if(mounted.current){setEmployees(e);setLeaves(l);setReady(true);}
  }
  async function run(action?:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setMessage('');
    try{if(action)await action();await refresh();}
    catch(e){
      if(mounted.current){setReady(false);setError(e instanceof Error&&e.message==='LEAVE_APPROVAL_OVERLAP'
        ?'এই কর্মীর একই তারিখে অন্য একটি Approved Leave আছে। আগে আবেদনগুলো যাচাই করুন।'
        :e instanceof Error&&e.message==='HTTP_409'
        ?'আবেদনের অবস্থা বদলেছে অথবা অনুরোধে সংঘর্ষ হয়েছে। Refresh করুন।'
        :action?'ফলাফল নিশ্চিত করা যায়নি। Refresh করে তালিকায় আবেদন বা সিদ্ধান্ত আছে কি না যাচাই করুন; সরাসরি আবার পাঠাবেন না।':'ছুটির তথ্য লোড হয়নি। Refresh করুন।');}
    }finally{inFlight.current=false;if(mounted.current)setBusy(false);}
  }
  useEffect(()=>{mounted.current=true;void run();return()=>{mounted.current=false;};},[shopId]);
  const selected=employees.find(e=>e.id===employeeId&&e.status==='active');
  async function create(){
    if(!ready||!selected||!from||!to||from>to||from<selected.joinDate||reason.trim().length>300)return;
    await run(async()=>{
      const submitted={shopId,employeeId,fromDate:from,toDate:to,leaveType:type,reason:reason.trim()||null};
      const response=await request<unknown>(base+'/leaves',{
        employeeId,fromDate:from,toDate:to,leaveType:type,reason:submitted.reason??undefined
      });
      if(!hasExpectedLeaveCreation(response,submitted))
        throw new Error('LEAVE_CREATION_ACK_UNCONFIRMED');
      if(mounted.current){setEmployeeId('');setFrom('');setTo('');setReason('');setMessage('আবেদন তৈরি হয়েছে।');}
    });
  }
  async function decide(){
    if(!ready||!confirm||!leaves.some(l=>l.id===confirm.id&&l.status==='PENDING'))return;
    const {id,status}=confirm;setConfirm(null);
    await run(async()=>{
      const response=await request<unknown>(base+'/leaves/'+encodeURIComponent(id)+'/decision',{status});
      if(!hasExpectedLeaveDecision(response,{shopId,id,status}))throw new Error('LEAVE_DECISION_ACK_UNCONFIRMED');
      if(mounted.current)setMessage('সিদ্ধান্ত সংরক্ষিত হয়েছে।');
    });
  }
  const names=new Map(employees.map(e=>[e.id,e.name]));
  const visible=filter==='ALL'?leaves:leaves.filter(l=>l.status===filter);
  const disabled=busy||!ready;
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="Leave management">
    <h2>Leave Management / ছুটি ব্যবস্থাপনা</h2>
    <p>Owner-only আবেদন ও সিদ্ধান্ত। Leave balance, attendance এবং payroll স্বয়ংক্রিয়ভাবে পরিবর্তিত হয় না।</p>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void run()}>Refresh</button>
    <fieldset disabled={disabled} style={{border:0,padding:0,margin:0}}>
      <legend>নতুন ছুটির আবেদন</legend>
      <label>Employee <select value={employeeId} onChange={e=>setEmployeeId(e.target.value)}>
        <option value="">নির্বাচন করুন</option>{employees.filter(e=>e.status==='active').map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
      </select></label>
      <label>From <input type="date" value={from} min={selected?.joinDate} onChange={e=>setFrom(e.target.value)}/></label>
      <label>To <input type="date" value={to} min={from||selected?.joinDate} onChange={e=>setTo(e.target.value)}/></label>
      <label>Type <select value={type} onChange={e=>setType(e.target.value as LeaveType)}>{types.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Reason (optional) <input value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label>
      <button type="button" className="btn-secondary" disabled={!selected||!from||!to||from>to||from<selected.joinDate}
        onClick={()=>void create()}>Create request</button>
    </fieldset>
    <label>Status <select value={filter} onChange={e=>{setFilter(e.target.value);setConfirm(null);}}>
      {['PENDING','APPROVED','REJECTED','CANCELLED','ALL'].map(s=><option key={s}>{s}</option>)}
    </select></label>
    {busy&&<p role="status">লোড হচ্ছে…</p>}
    {ready&&<>
      <HrApprovedLeaveUsagePanel shopId={shopId} employees={employees} leaves={leaves}/>
      <HrLeaveEntitlementPanel shopId={shopId} employees={employees}/>
      <p>{visible.length} টি প্রদর্শিত আবেদন (সর্বশেষ সর্বোচ্চ ৫০০)।</p>
      <div style={{overflowX:'auto'}}><table><thead><tr><th>Employee</th><th>Period</th><th>Type</th><th>Status</th><th>Reason</th><th>Decision</th></tr></thead>
        <tbody>{visible.map(l=><tr key={l.id}><td>{names.get(l.employeeId)||l.employeeId}</td><td>{l.fromDate} – {l.toDate}</td>
          <td>{l.leaveType}</td><td>{l.status}</td><td>{l.reason||'—'}</td><td>{l.status==='PENDING'&&LEAVE_DECISIONS.map(s=>
            <button key={s} type="button" className="btn-secondary" disabled={disabled} onClick={()=>setConfirm({id:l.id,status:s})}>{s}</button>)}</td>
        </tr>)}</tbody></table></div>
      {confirm&&<div role="group" aria-label="Confirm leave decision"><p>চূড়ান্ত সিদ্ধান্ত: {confirm.status} — {names.get(leaves.find(l=>l.id===confirm.id)?.employeeId||'')||confirm.id}। পরে এই সিদ্ধান্ত পুনর্লিখন করা যাবে না।</p>
        <button type="button" disabled={disabled} onClick={()=>void decide()}>Confirm</button>
        <button type="button" onClick={()=>setConfirm(null)}>Back</button></div>}
    </>}
  </section>;
}
