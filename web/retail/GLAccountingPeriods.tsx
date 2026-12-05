import React,{useEffect,useRef,useState} from 'react';

type Period={periodStart:string;status:'OPEN'|'CLOSED';revision:string;changedAt:string;lastRequestId:string};
type List={mode:'PERIOD_CONTROL';periods:Period[];todayDhaka:string;nextBefore:string|null;canPostJournal:false};
type Receipt={mode:'PERIOD_CONTROL';period:Period;canPostJournal:false};
type Event={periodStart:string;revision:string;requestId:string;status:'OPEN'|'CLOSED';reason:string;changedAt:string};
type EventReply={mode:'PERIOD_AUDIT_ONLY';events:Event[]};
function month(v:string){return /^\d{4}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'-01T00:00:00Z'))?v+'-01':'';}
function known(r:List){if(r.mode!=='PERIOD_CONTROL'||r.canPostJournal!==false||!Array.isArray(r.periods)||
  !/^\d{4}-\d{2}-\d{2}$/.test(r.todayDhaka))throw Error('Period তথ্য যাচাই করা যায়নি');return r;}
export function GLAccountingPeriods({shopId,configured}:{shopId:string;configured:boolean}){
 const [opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
 const [periods,setPeriods]=useState<Period[]>([]),[today,setToday]=useState(''),[chosen,setChosen]=useState('');
 const [reason,setReason]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [refresh,setRefresh]=useState(0),[events,setEvents]=useState<Event[]>([]);
 const retry=useRef<{key:string;requestId:string}|null>(null);
 const api='/api/shops/'+encodeURIComponent(shopId)+'/accounting/periods';
 const selected=periods.find(p=>p.periodStart===month(chosen));
 const desired:Period['status']=selected?.status==='OPEN'?'CLOSED':'OPEN';
 const allowed=!!month(chosen)&&!!today&&month(chosen)<=today.slice(0,7)+'-01'&&configured;
 const reload=()=>setRefresh(x=>x+1);
 useEffect(()=>{
  if(!opened||!configured)return;
  const abort=new AbortController();setLoaded(false);setError('');setEvents([]);
  void fetch(api,{credentials:'same-origin',signal:abort.signal}).then(async r=>{
   if(!r.ok)throw Error('Period list (HTTP '+r.status+')');return known(await r.json() as List);
  }).then(r=>{
   if(abort.signal.aborted)return;
   setPeriods(r.periods);setToday(r.todayDhaka);setChosen(v=>v||r.todayDhaka.slice(0,7));setLoaded(true);
  }).catch(e=>{if(!abort.signal.aborted){setError(String(e.message??e));setLoaded(true);}});
  return()=>abort.abort();
 },[api,opened,configured,refresh]);
 async function save(){
  if(!allowed||busy||!loaded||!reason.trim()||reason.trim().length<8||reason.trim().length>300)return;
  const revision=selected?.revision??'0';
  const key=month(chosen)+':'+revision+':'+desired+':'+reason.trim();
  if(retry.current?.key!==key)retry.current={key,requestId:crypto.randomUUID()};
  const requestId=retry.current.requestId;
  setBusy(true);setError('');setMessage('');
  try{
   const response=await fetch(api,{method:'PUT',credentials:'same-origin',
     headers:{'content-type':'application/json','x-ozzyl-client':'1'},
     body:JSON.stringify({periodStart:month(chosen),expectedRevision:Number(revision),status:desired,
       requestId,reason:reason.trim()})});
   if(!response.ok)throw Error(response.status===409?'Period অন্যভাবে পরিবর্তিত হয়েছে। Reload করুন।':
     'Period পরিবর্তন ব্যর্থ (HTTP '+response.status+')');
   const result=await response.json() as Receipt;
   if(result.mode!=='PERIOD_CONTROL'||result.canPostJournal!==false||
      result.period?.periodStart!==month(chosen)||result.period?.status!==desired||
      result.period?.revision!==String(BigInt(revision)+1n)||
      result.period?.lastRequestId!==requestId)throw Error('Period সেভের সুনির্দিষ্ট প্রমাণ পাওয়া যায়নি; একই অনুরোধ পুনরায় করুন।');
   retry.current=null;
   setPeriods(prev=>[result.period,...prev.filter(p=>p.periodStart!==result.period.periodStart)]
     .sort((a,b)=>b.periodStart.localeCompare(a.periodStart)));
   setReason('');setMessage(desired==='OPEN'?'Accounting Period খোলা হয়েছে।':'Accounting Period বন্ধ হয়েছে; এই মাসে নতুন Journal গ্রহণ হবে না।');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function history(){
  if(!selected||busy)return;setError('');
  try{
   const r=await fetch(api+'/'+selected.periodStart+'/events',{credentials:'same-origin'});
   if(!r.ok)throw Error('Period history লোড হয়নি');
   const data=await r.json() as EventReply;
   if(data.mode!=='PERIOD_AUDIT_ONLY'||!Array.isArray(data.events))throw Error('Audit response invalid');
   setEvents(data.events);
  }catch(e){setError((e as Error).message);}
 }
 return <section className="g17-fiscal-preview" aria-label="Accounting period control">
  <details onToggle={e=>setOpened(e.currentTarget.open)}>
   <summary>Accounting Period — Open / Close (Owner)</summary>
   <p className="g17-fiscal-note">মাসভিত্তিক Open/Close এবং অপরিবর্তনীয় audit history। এই setting বদলালে পুরোনো বিল, পেমেন্ট ও Journal বদলায় না। Closed month-এ নতুন Journal গ্রহণ নিষিদ্ধ।</p>
   {!configured?<p role="status">প্রথমে Fiscal Calendar সেট করুন।</p>:null}
   {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
   {configured&&opened&&!loaded?<p>Period লোড হচ্ছে…</p>:null}
   {configured&&opened&&loaded&&<div className="g17-fiscal-controls">
    <label>হিসাবের মাস <input type="month" aria-label="Accounting period month" value={chosen} max={today.slice(0,7)}
     disabled={busy} onChange={e=>{setChosen(e.target.value);setReason('');setMessage('');setEvents([]);retry.current=null;}}/></label>
    <p className="g17-fiscal-note">{selected?'বর্তমান অবস্থা: '+(selected.status==='OPEN'?'Open':'Closed')+' · Revision '+selected.revision:'এই মাসের Period এখনো তৈরি হয়নি।'}</p>
    <label>পরিবর্তনের কারণ (Audit)
     <input aria-label="Accounting period reason" maxLength={300} value={reason} disabled={busy||!allowed}
      placeholder="যেমন: ডিসেম্বর মাসের হিসাব বন্ধ" onChange={e=>{setReason(e.target.value);setMessage('');}}/>
    </label>
    <div className="g17-fiscal-actions">
     <button type="button" disabled={!allowed||busy||reason.trim().length<8} onClick={()=>void save()}>
      {busy?'সেভ হচ্ছে…':desired==='OPEN'?'Open Accounting Period':'Close Accounting Period'}
     </button>
     <button type="button" className="secondary" disabled={busy} onClick={reload}>Reload</button>
     {selected&&<button type="button" className="secondary" disabled={busy} onClick={()=>void history()}>Audit History</button>}
    </div>
    {events.length>0&&<table aria-label="Period audit history"><thead><tr><th>Revision</th><th>Status</th><th>Reason</th></tr></thead>
     <tbody>{events.map(e=><tr key={e.requestId}><td>{e.revision}</td><td>{e.status}</td><td>{e.reason}</td></tr>)}</tbody></table>}
    <p className="g17-fiscal-note">Open Period মানেই automatic Journal Posting শুরু নয়; শুধুমাত্র canonical source যাচাই এবং Account Mapping থাকলেই ভবিষ্যতে posting করা যাবে।</p>
   </div>}
  </details>
 </section>;
}
