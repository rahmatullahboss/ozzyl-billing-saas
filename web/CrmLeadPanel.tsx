import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';

type Lead={leadId:string;name:string;phone:string;source:string;status:'new'|'contacted'|'qualified'|'won'|'lost';note?:string};
type Activity={id:string;leadId:string;activityType:'NOTE'|'CALL'|'MEETING'|'FOLLOW_UP';body:string;happenedAt:string};
async function getJson<T>(url:string):Promise<T>{ const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }
async function postJson<T>(url:string,body:unknown):Promise<T>{ const r=await fetch(url,{method:'POST',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }

export function CrmLeadPanel({shopId}:{shopId:string}){
  const [items,setItems]=useState<Lead[]>([]);
  const [name,setName]=useState(''); const [phone,setPhone]=useState(''); const [source,setSource]=useState('walk-in'); const [status,setStatus]=useState<Lead['status']>('new'); const [note,setNote]=useState('');
  const [selectedLeadId,setSelectedLeadId]=useState(''); const [activities,setActivities]=useState<Activity[]>([]);
  const [activityType,setActivityType]=useState<Activity['activityType']>('NOTE'); const [activityBody,setActivityBody]=useState('');
  const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/crm/leads';
  async function load(){ setBusy(true);setErr(''); try{ setItems(await getJson<Lead[]>(base)); }catch{ setErr('CRM lead তথ্য লোড করা যায়নি।'); } finally{ setBusy(false); } }
  async function loadActivities(leadId:string){ if(!leadId){ setActivities([]); return; } try{ setActivities(await getJson<Activity[]>(base+'/'+encodeURIComponent(leadId)+'/activities')); }catch{ setErr('Lead activity লোড করা যায়নি।'); } }
  useEffect(()=>{ void load(); },[shopId]);
  useEffect(()=>{ void loadActivities(selectedLeadId); },[selectedLeadId]);
  async function add(){
    if(!name.trim()||!phone.trim()||!source.trim()) return;
    setBusy(true);setErr('');setMsg('');
    try{
      await postJson(base,{name:name.trim(),phone:phone.trim(),source:source.trim(),status,note:note.trim()||undefined});
      setName('');setPhone('');setNote(''); setMsg('Lead যোগ হয়েছে (no SMS/automation)।'); await load();
    }catch{ setErr('Lead যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }
  async function addActivity(){
    if(!selectedLeadId || !activityBody.trim()) return;
    setBusy(true);setErr('');setMsg('');
    try{
      await postJson(base+'/'+encodeURIComponent(selectedLeadId)+'/activities',{activityType,body:activityBody.trim()});
      setActivityBody(''); setMsg('Activity যোগ হয়েছে।'); await loadActivities(selectedLeadId);
    }catch{ setErr('Activity যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="CRM Leads">
    <div className="account-settings-section-head"><div>
      <h2>CRM Leads (bounded)</h2>
      <p>Lead capture/list + follow-up activity (owner-only)। কোনো SMS/automation/provider send নেই।</p>
    </div></div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}{err&&<p role="alert" className="error-text">{err}</p>}{msg&&<p role="status">{msg}</p>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" aria-label="Lead name" />
      <input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Phone (01...)" aria-label="Phone" />
      <input value={source} onChange={e=>setSource(e.target.value)} placeholder="Source" aria-label="Source" />
      <select value={status} onChange={e=>setStatus(e.target.value as Lead['status'])} aria-label="Status">
        {['new','contacted','qualified','won','lost'].map(s=><option key={s} value={s}>{s}</option>)}
      </select>
      <input value={note} onChange={e=>setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" />
      <button type="button" className="btn-secondary" onClick={()=>void add()} disabled={busy}>Add lead</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    <div style={{overflow:'auto',marginBottom:8}}>
      {items.map(l=>(<div key={l.leadId} style={{display:'flex',gap:8,marginBottom:6,flexWrap:'wrap',alignItems:'center'}}>
        <button type="button" className={selectedLeadId===l.leadId?'btn-primary':'btn-secondary'} onClick={()=>setSelectedLeadId(l.leadId)}>{l.name}</button>
        <span>{l.phone}</span><span>{l.source}</span><span>{l.status}</span>{l.note?<span>{l.note}</span>:null}
      </div>))}
      {!busy && items.length===0 && <p>কোনো lead নেই।</p>}
    </div>
    <div style={{borderTop:'1px solid #ddd',paddingTop:8}}>
      <strong>Lead activity</strong> {selectedLeadId ? <span>(selected lead)</span> : <span>(lead select করুন)</span>}
      <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'8px 0'}}>
        <select value={activityType} onChange={e=>setActivityType(e.target.value as Activity['activityType'])} aria-label="Activity type" disabled={!selectedLeadId}>
          {['NOTE','CALL','MEETING','FOLLOW_UP'].map(t=><option key={t} value={t}>{t}</option>)}
        </select>
        <input value={activityBody} onChange={e=>setActivityBody(e.target.value)} placeholder="Activity note" aria-label="Activity note" disabled={!selectedLeadId} />
        <button type="button" className="btn-secondary" onClick={()=>void addActivity()} disabled={busy||!selectedLeadId}>Add activity</button>
      </div>
      <div style={{overflow:'auto'}}>
        {activities.map(a=>(<div key={a.id} style={{display:'flex',gap:8,marginBottom:6,flexWrap:'wrap'}}><strong>{a.activityType}</strong><span>{a.body}</span><small>{a.happenedAt}</small></div>))}
        {selectedLeadId && !busy && activities.length===0 && <p>কোনো activity নেই।</p>}
      </div>
    </div>
  </section>;
}
