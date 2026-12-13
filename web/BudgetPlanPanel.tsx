import {HrFinancePeriodReport} from './HrFinancePeriodReport.js';
import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';

type Plan={id:string;name:string;periodStart:string;periodEnd:string;amountMinor:number;status:'draft'|'active'|'closed';note:string|null};
async function getJson<T>(url:string):Promise<T>{ const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }
async function postJson<T>(url:string,body:unknown):Promise<T>{ const r=await fetch(url,{method:'POST',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }

export function BudgetPlanPanel({shopId}:{shopId:string}){
  const today=new Date().toISOString().slice(0,10);
  const [items,setItems]=useState<Plan[]>([]);const [selectedBudget,setSelectedBudget]=useState<Plan|null>(null);
  const [name,setName]=useState(''); const [periodStart,setPeriodStart]=useState(today.slice(0,8)+'01'); const [periodEnd,setPeriodEnd]=useState(today);
  const [amount,setAmount]=useState('0'); const [status,setStatus]=useState<Plan['status']>('draft'); const [note,setNote]=useState('');
  const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/budgets';
  async function load(){ setBusy(true);setErr(''); try{ setItems(await getJson<Plan[]>(base)); }catch{ setErr('Budget তথ্য লোড করা যায়নি।'); } finally{ setBusy(false); } }
  useEffect(()=>{ void load(); },[shopId]);
  async function add(){
    if(!name.trim()) return;
    const amountMinor=Number(amount); if(!Number.isInteger(amountMinor)||amountMinor<0){ setErr('Amount সঠিক নয়।'); return; }
    setBusy(true);setErr('');setMsg('');
    try{
      await postJson(base,{name:name.trim(),periodStart,periodEnd,amountMinor,status,note:note.trim()||undefined});
      setName(''); setNote(''); setMsg('Budget plan যোগ হয়েছে (non-posting)।'); await load();
    }catch{ setErr('Budget plan যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }

  async function showVsActual(id:string){
    setSelectedBudget(items.find(b=>b.id===id)??null);
    setBusy(true);setErr('');setMsg('');
    try{
      const r=await getJson<{budgetMinor:number;actualExpenseMinor:number;varianceMinor:number;actualSource:string;glCertified:boolean}>(base+'/'+encodeURIComponent(id)+'/vs-actual');
      setMsg(`Budget ${r.budgetMinor} · Actual(${r.actualSource==='expenses_and_reviewed_payroll'?'Expense + reviewed Payroll':'Expense'}, non-GL) ${r.actualExpenseMinor} · Variance ${r.varianceMinor}`);
    }catch{ setErr('Budget vs actual লোড করা যায়নি।'); } finally{ setBusy(false); }
  }
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="Budget Plans">
    <div className="account-settings-section-head"><div>
      <h2>Budget Plans (bounded)</h2>
      <p>Budget plan register (owner-only)। কোনো spend enforcement/posting নেই।</p>
    </div></div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}{err&&<p role="alert" className="error-text">{err}</p>}{msg&&<p role="status">{msg}</p>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" aria-label="Budget name" />
      <input type="date" value={periodStart} onChange={e=>setPeriodStart(e.target.value)} aria-label="Period start" />
      <input type="date" value={periodEnd} onChange={e=>setPeriodEnd(e.target.value)} aria-label="Period end" />
      <input value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Amount minor" aria-label="Amount minor" style={{width:120}} />
      <select value={status} onChange={e=>setStatus(e.target.value as Plan['status'])} aria-label="Status">{['draft','active','closed'].map(s=><option key={s} value={s}>{s}</option>)}</select>
      <input value={note} onChange={e=>setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" />
      <button type="button" className="btn-secondary" onClick={()=>void add()} disabled={busy}>Add budget</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    {selectedBudget&&<HrFinancePeriodReport key={shopId+selectedBudget.id} shopId={shopId} from={selectedBudget.periodStart} to={selectedBudget.periodEnd} budgetMinor={selectedBudget.amountMinor}/>}
    <div style={{overflow:'auto'}}>
      {items.map(b=>(<div key={b.id} style={{display:'flex',gap:8,marginBottom:6,flexWrap:'wrap',alignItems:'center'}}><strong>{b.name}</strong><span>{b.periodStart}..{b.periodEnd}</span><span>{b.amountMinor}</span><span>{b.status}</span>{b.note?<span>{b.note}</span>:null}<button type="button" className="btn-secondary" onClick={()=>void showVsActual(b.id)} disabled={busy}>Vs actual</button></div>))}
      {!busy && items.length===0 && <p>কোনো budget plan নেই।</p>}
    </div>
  </section>;
}
