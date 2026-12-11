import React,{useEffect,useState}from'react';
import './restaurant-owner-settings.css';

type Summary={ticketsByStatus:{status:string;count:number}[];openTicketsByTable:{tableId:string;tableName:string;openTickets:number}[]};
type Ticket={id:string;ticketNo:number;status:string;tableId:string;note:string|null};
type Table={id:string;name:string;floorId:string;active:boolean};
type Handoff={kind:string;postingAllowed:boolean;canonicalCheckout:string;ticket:{id:string;ticketNo:number;status:string;tableName:string;floorName:string};cartLines:{productId:string|null;description:string;quantity:string;qty:number;note:string|null}[]};

type Kot={kind:string;postingAllowed:boolean;ticket:{id:string;ticketNo:number;status:string;note:string|null;openedAt:string};table:{id:string;name:string;floorName:string};items:{id:string;name:string;qty:number;note:string|null;status:string}[]};

async function getJson<T>(url:string):Promise<T>{
  const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
  const j=await r.json().catch(()=>null);
  if(!r.ok) throw new Error('HTTP_'+r.status);
  return j as T;
}
async function postJson<T>(url:string,body:unknown):Promise<T>{
  const r=await fetch(url,{method:'POST',credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>null);
  if(!r.ok) throw new Error('HTTP_'+r.status);
  return j as T;
}

export function RestaurantTicketPanel({shopId}:{shopId:string}){
  const [summary,setSummary]=useState<Summary|null>(null);
  const [tickets,setTickets]=useState<Ticket[]>([]);
  const [tables,setTables]=useState<Table[]>([]);
  const [selected,setSelected]=useState<string>('');
  const [tableId,setTableId]=useState('');
  const [itemName,setItemName]=useState(''); const [itemQty,setItemQty]=useState('1');
  const [handoff,setHandoff]=useState<Handoff|null>(null);
  const [kot,setKot]=useState<Kot|null>(null);
  const [msg,setMsg]=useState(''); const [err,setErr]=useState(''); const [busy,setBusy]=useState(false);
  const base='/api/shops/'+encodeURIComponent(shopId)+'/restaurant';

  async function load(){
    setBusy(true);setErr('');setMsg('');
    try{
      const [s,t]=await Promise.all([
        getJson<Summary>(base+'/summary'),
        getJson<Ticket[]>(base+'/tickets')
      ]);
      setSummary(s); setTickets(t);
      const tabs = (s.openTicketsByTable||[]).map(x=>({id:x.tableId,name:x.tableName,floorId:'',active:true}));
      setTables(tabs);
      if((!tableId || !tabs.some(x=>x.id===tableId)) && tabs[0]) setTableId(tabs[0].id);
    }catch{ setErr('Restaurant টিকিট তথ্য লোড করা যায়নি।'); }
    finally{ setBusy(false); }
  }
  useEffect(()=>{ void load(); },[shopId]);

  async function openHandoff(ticketId:string){
    setSelected(ticketId);setHandoff(null);setKot(null);setErr('');setMsg('');
    try{
      const h=await getJson<Handoff>(base+'/tickets/'+encodeURIComponent(ticketId)+'/bill-handoff');
      setHandoff(h);
    }catch{ setErr('Bill handoff লোড করা যায়নি।'); }
  }

  async function loadKot(){
    if(!selected) return;
    setErr('');setMsg('');
    try{
      const k=await getJson<Kot>(base+'/tickets/'+encodeURIComponent(selected)+'/kot');
      setKot(k);
    }catch{ setErr('KOT লোড করা যায়নি।'); }
  }

  async function createTicket(){
    if(!tableId) return;
    setBusy(true);setErr('');setMsg('');
    try{
      const t=await postJson<Ticket>(base+'/tickets',{tableId});
      setMsg(`টিকিট #${t.ticketNo} তৈরি হয়েছে (posting হয়নি)।`);
      setSelected(t.id);
      await load(); await openHandoff(t.id);
    }catch{ setErr('টিকিট তৈরি করা যায়নি।'); } finally{ setBusy(false); }
  }

  async function addItem(){
    if(!selected || !itemName.trim()) return;
    const qty=Number(itemQty||'1');
    if(!Number.isInteger(qty)||qty<=0) { setErr('Qty সঠিক নয়।'); return; }
    setBusy(true);setErr('');setMsg('');
    try{
      await postJson(base+'/tickets/'+encodeURIComponent(selected)+'/items',{nameSnapshot:itemName.trim(),qty});
      setItemName(''); setItemQty('1');
      setMsg('আইটেম যোগ হয়েছে (posting হয়নি)।');
      await openHandoff(selected);
      await load();
    }catch{ setErr('আইটেম যোগ করা যায়নি।'); } finally{ setBusy(false); }
  }

  async function copyHandoff(){
    if(!handoff) return;
    const text=JSON.stringify({canonicalCheckout:handoff.canonicalCheckout,postingAllowed:false,cartLines:handoff.cartLines,ticket:handoff.ticket},null,2);
    try{ await navigator.clipboard.writeText(text); setMsg('Handoff JSON কপি হয়েছে (posting হয়নি)।'); }
    catch{ setMsg('কপি করা যায়নি; নিচের JSON вручনি ব্যবহার করুন।'); }
  }

  return <section className="panel account-settings-section restaurant-owner-setting" aria-label="Restaurant Tickets Read Model">
    <div className="account-settings-section-head"><div>
      <h2>Restaurant Tickets (non-posting)</h2>
      <p>টিকিট তৈরি/আইটেম যোগ/হ্যান্ডঅফ read-model: restaurant ticket API ব্যবহার করে, কিন্তু কোনো বিল/স্টক/পেমেন্ট পোস্ট করে না। Canonical checkout <code>/api/shops/:shopId/bills</code>।</p>
    </div></div>
    {busy&&<p role="status">লোড হচ্ছে…</p>}
    {err&&<p role="alert" className="error-text">{err}</p>}
    {msg&&<p role="status">{msg}</p>}
    {summary&&<div style={{marginBottom:8}}>
      <strong>Summary:</strong> {summary.ticketsByStatus.length?summary.ticketsByStatus.map(s=>`${s.status}:${s.count}`).join(' · '):'No tickets'}
    </div>}
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <select value={tableId} onChange={e=>setTableId(e.target.value)} aria-label="Table">
        <option value="">Select table</option>
        {tables.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <button type="button" className="btn-secondary" onClick={()=>void createTicket()} disabled={busy||!tableId}>Create ticket</button>
      <button type="button" className="btn-secondary" onClick={()=>void load()} disabled={busy}>Refresh</button>
    </div>
    <div style={{maxHeight:220,overflow:'auto',marginBottom:8}}>
      {tickets.map(t=>(
        <button key={t.id} type="button" className={selected===t.id?'btn-primary':'btn-secondary'} style={{margin:'2px'}} onClick={()=>void openHandoff(t.id)}>
          #{t.ticketNo} · {t.status}
        </button>
      ))}
      {!busy && tickets.length===0 && <p>কোনো টিকিট নেই।</p>}
    </div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
      <input value={itemName} onChange={e=>setItemName(e.target.value)} placeholder="Item name" aria-label="Item name" />
      <input value={itemQty} onChange={e=>setItemQty(e.target.value)} placeholder="Qty" aria-label="Qty" style={{width:80}} />
      <button type="button" className="btn-secondary" onClick={()=>void addItem()} disabled={busy||!selected}>Add item</button>
    </div>
    {handoff&&<div>
      <p><strong>Handoff:</strong> #{handoff.ticket.ticketNo} · {handoff.ticket.tableName} ({handoff.ticket.floorName}) · {handoff.ticket.status}</p>
      <p><small>postingAllowed: {String(handoff.postingAllowed)} · canonical: {handoff.canonicalCheckout}</small></p>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:8}}>
        <button type="button" className="btn-secondary" onClick={()=>void copyHandoff()}>Copy handoff JSON</button>
        <button type="button" className="btn-secondary" onClick={()=>void loadKot()} disabled={!selected}>Load KOT</button>
      </div>
      <pre style={{whiteSpace:'pre-wrap',fontSize:12,marginTop:8}}>{JSON.stringify(handoff.cartLines,null,2)}</pre>
    </div>}
    {kot&&<div style={{marginTop:8}}>
      <p><strong>KOT (read-only):</strong> #{kot.ticket.ticketNo} · {kot.table.name} ({kot.table.floorName}) · {kot.ticket.status}</p>
      <p><small>postingAllowed: {String(kot.postingAllowed)}</small></p>
      <pre style={{whiteSpace:'pre-wrap',fontSize:12,marginTop:8}}>{JSON.stringify(kot.items,null,2)}</pre>
    </div>}
  </section>;
}
