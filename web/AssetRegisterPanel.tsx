import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';

type Asset={assetId:string;name:string;category:string;acquisitionDate:string;acquisitionCostMinor:number;residualValueMinor:number;usefulLifeMonths:number;status:'draft'|'active'|'disposed'};
async function getJson<T>(url:string):Promise<T>{ const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }
async function postJson<T>(url:string,body:unknown):Promise<T>{ const r=await fetch(url,{method:'POST',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)}); const j=await r.json().catch(()=>null); if(!r.ok) throw new Error('HTTP_'+r.status); return j as T; }

export function AssetRegisterPanel({shopId}:{shopId:string}){
  const today=new Date().toISOString().slice(0,10);
  const [items,setItems]=useState<Asset[]>([]);
  const [name,setName]=useState(''); const [category,setCategory]=useState(''); const [date,setDate]=useState(today);
  const [cost,setCost]=useState('0'); const [residual,setResidual]=useState('0'); const [life,setLife]=useState('36');
  const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/assets';
  async function load(){ setBusy(true);setErr(''); try{ setItems(await getJson<Asset[]>(base)); }catch{ setErr('Asset তথ্য লোড করা যায়নি।'); } finally{ setBusy(false); } }
  useEffect(()=>{ void load(); },[shopId]);
  async function add(){
    if(!name.trim()||!category.trim()) return;
    const acquisitionCostMinor=Number(cost), residualValueMinor=Number(residual), usefulLifeMonths=Number(life);
    if(!Number.isInteger(acquisitionCostMinor)||!Number.isInteger(residualValueMinor)||!Number.isInteger(usefulLifeMonths)){ setErr('সংখ্যা সঠিক নয়।'); return; }
    setBusy(true);setErr('');setMsg('');
    try{
      await postJson(base,{name:name.trim(),category:category.trim(),acquisitionDate:date,acquisitionCostMinor,residualValueMinor,usefulLifeMonths,status:'active',branchId:null});
      setName('');setCategory(''); setMsg('Asset যোগ হয়েছে (non-posting register)।'); await load();
    }catch{ setErr('Asset যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }
  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="Asset Register">
    <div className="account-settings-section-head"><div>
      <h2>Asset Register (bounded)</h2>
      <p>Asset master/register (owner-only)। কোনো depreciation/journal posting নেই।</p>
    </div></div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}{err&&<p role="alert" className="error-text">{err}</p>}{msg&&<p role="status">{msg}</p>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" aria-label="Asset name" />
      <input value={category} onChange={e=>setCategory(e.target.value)} placeholder="Category" aria-label="Category" />
      <input type="date" value={date} onChange={e=>setDate(e.target.value)} aria-label="Acquisition date" />
      <input value={cost} onChange={e=>setCost(e.target.value)} placeholder="Cost minor" aria-label="Cost minor" style={{width:110}} />
      <input value={residual} onChange={e=>setResidual(e.target.value)} placeholder="Residual minor" aria-label="Residual minor" style={{width:110}} />
      <input value={life} onChange={e=>setLife(e.target.value)} placeholder="Life months" aria-label="Useful life months" style={{width:100}} />
      <button type="button" className="btn-secondary" onClick={()=>void add()} disabled={busy}>Add asset</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    <div style={{overflow:'auto'}}>
      {items.map(a=>(<div key={a.assetId} style={{display:'flex',gap:8,marginBottom:6,flexWrap:'wrap'}}><strong>{a.name}</strong><span>{a.category}</span><span>{a.acquisitionDate}</span><span>{a.status}</span><span>cost {a.acquisitionCostMinor}</span></div>))}
      {!busy && items.length===0 && <p>কোনো asset নেই।</p>}
    </div>
  </section>;
}
