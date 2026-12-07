import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from './i18n.js';
import './commerce-capabilities-settings.css';

type Module={id:'G07'|'G08';name:string;enabled:boolean;version:number;
  operatorEligible:boolean;available:boolean};
type Snapshot={schemaReady:boolean;writerConfigured:boolean;modules:Module[]};
type Event={module:string;enabled:boolean;version:string;reason:string;recorded_at:string};
type Pending={id:Module['id'];enabled:boolean;expectedVersion:number;reason:string;key:string};
const base=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/inventory/pilot-modules/settings';
async function request<T>(path:string,method:'GET'|'PUT'='GET',body?:object,key?:string):Promise<T>{
  const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{
    'x-ozzyl-client':'1',...(method==='PUT'?{'content-type':'application/json'}:{}),
    ...(key?{'idempotency-key':key}:{})
  },...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json().catch(()=>({code:'NETWORK_RESPONSE_INVALID'}));
  if(!r.ok)throw Error(String((data as {code?:string}).code??'INVENTORY_SETTINGS_FAILED'));
  return data as T;
}
export function InventoryOwnerModuleSettings({shopId}:{shopId:string}){
  const {language}=useLanguage(),bn=language==='bn';
  const tr=(a:string,b:string)=>bn?a:b;
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[events,setEvents]=useState<Event[]>([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [pending,setPending]=useState<Pending|null>(null);
  const [reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const inFlight=useRef(false);
  async function reload(){
    const [data,history]=await Promise.all([
      request<Snapshot>(base(shopId)),
      request<{events:Event[]}>(base(shopId)+'/history')]);
    setSnapshot(data);setEvents(history.events);
  }
  useEffect(()=>{
    let live=true;
    setSnapshot(null);setEvents([]);setPending(null);setReason('');setError('');setNotice('');
    setLoading(true);
    Promise.all([request<Snapshot>(base(shopId)),request<{events:Event[]}>(base(shopId)+'/history')])
      .then(([a,b])=>{if(live){setSnapshot(a);setEvents(b.events);}})
      .catch(e=>{if(live)setError(String((e as Error).message??e));})
      .finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[shopId]);
  async function submit(cmd:Pending){
    if(inFlight.current)return;
    inFlight.current=true;
    setNotice('');setError('');setPending(cmd);setBusy(true);
    try{
      const result=await request<{replayed:boolean}>(base(shopId)+'/'+cmd.id,'PUT',
        {enabled:cmd.enabled,expectedVersion:cmd.expectedVersion,reason:cmd.reason},cmd.key);
      await reload();setReason('');setPending(null);
      setNotice(result.replayed?tr('আগের অনুরোধ নিশ্চিত হয়েছে','Previous request confirmed'):
        tr('অডিটসহ সংরক্ষিত হয়েছে','Saved with audit history'));
    }catch(e){setError(String((e as Error).message??e));}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function save(module:Module,enabled:boolean){
    if(inFlight.current||pending||!snapshot?.schemaReady||!snapshot.writerConfigured)return;
    setNotice('');setError('');
    if(enabled&&!module.operatorEligible)return setError('INVENTORY_OPERATOR_PILOT_NOT_APPROVED');
    const why=reason.trim();
    if(why.length<8)return setError(tr('কমপক্ষে ৮ অক্ষরে কারণ লিখুন',
      'Enter a reason of at least 8 characters'));
    await submit({id:module.id,enabled,expectedVersion:module.version,
      reason:why,key:crypto.randomUUID()});
  }
  async function refresh(){
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setNotice('');setError('');
    try{
      await reload();
      setPending(null);setReason('');
    }catch(e){
      // A failed readback never unlocks a new write from stale state.
      setSnapshot(null);setEvents([]);
      setError(String((e as Error).message??e));
    }finally{inFlight.current=false;setBusy(false);}
  }
  return <section id="settings-inventory" className="panel commerce-cap-settings"
    aria-label={tr('ইনভেন্টরি ফিচার সেটিংস','Inventory module settings')}>
    <header><h2>{tr('ইনভেন্টরি ফিচার চালু/বন্ধ','Inventory feature activation')}</h2>
      <p>{tr('সব দোকানে উপলভ্য থাকলে ডিফল্ট চালু। শুধু দোকানের মালিক নিজ দোকানের ফিচার চালু বা বন্ধ করতে পারবেন।',
        'Available by default when released system-wide. Only the shop owner can change these settings.')}</p>
    </header>
    {loading&&<p role="status">{tr('লোড হচ্ছে…','Loading…')}</p>}
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {snapshot&&!snapshot.writerConfigured&&<p role="status">
      {tr('নিরাপদ Settings writer সংযুক্ত নয়; সক্রিয় করার অনুরোধ এখন বন্ধ।',
        'Restricted settings writer is not configured. Activation changes are unavailable.')}
    </p>}
    {snapshot&&!snapshot.schemaReady&&<p role="status">
      {tr('নিরাপদ Settings migration প্রস্তুত নয়; ফিচার বন্ধ।',
        'Restricted settings migration is not installed; modules remain off.')}
    </p>}
    {snapshot&&<>
      <label className="commerce-cap-reason">
        <span>{tr('পরিবর্তনের কারণ (অডিটে সংরক্ষিত হবে)','Reason (recorded in audit)')}</span>
        <input value={reason} maxLength={300} disabled={busy||!!pending}
          placeholder={tr('যেমন: স্টক গণনা চালু বা বন্ধ','Example: Enable or disable stock count')}
          onChange={e=>setReason(e.target.value)}/>
      </label>
      <div className="commerce-cap-grid">
        {snapshot.modules.map(module=><div className="commerce-cap-item" key={module.id}>
          <div><strong>{module.id==='G07'?tr('স্টক গণনা','Stock Count'):
            tr('সাইজ / রঙের ভ্যারিয়েন্ট','Size / Color Variants')}</strong>
            <small>{module.available?tr('সক্রিয়','Active'):
              module.enabled?tr('সংরক্ষিত, deploy বাকি','Saved, deployment pending'):
                tr('বন্ধ','Off')} · v{module.version}</small>
          </div>
          <label className="commerce-cap-switch">
            <input type="checkbox" checked={module.enabled}
              disabled={!snapshot.schemaReady||!snapshot.writerConfigured||busy||!!pending||
                (!module.enabled&&!module.operatorEligible)}
              onChange={e=>void save(module,e.target.checked)}/>
            <span>{module.enabled?tr('চালু পছন্দ','Opted in'):tr('বন্ধ','Off')}</span>
          </label>
          {!module.operatorEligible&&<small>
            {tr('এই ফিচার বর্তমানে সিস্টেমে উপলভ্য নয়','This feature is currently unavailable for this shop')}
          </small>}
        </div>)}
      </div>
      <details className="commerce-cap-history"><summary>
        {tr('ইনভেন্টরি সেটিংস অডিট','Inventory audit history')} ({events.length})
      </summary>{events.length===0?<p>{tr('এখনো পরিবর্তন নেই','No changes yet')}</p>:
        <ul>{events.slice(0,25).map((event,i)=><li key={event.module+'-'+event.version+'-'+i}>
          <strong>{event.module}</strong> · {event.enabled?'ON':'OFF'} · v{event.version}
          <small>{new Date(event.recorded_at).toLocaleString(bn?'bn-BD':'en-GB')}</small>
          <p>{event.reason}</p>
        </li>)}</ul>}</details>
    </>}
    {pending&&!busy&&<div className="commerce-cap-retry">
      <button type="button" onClick={()=>void submit(pending)}>{tr('একই অনুরোধ আবার পাঠান','Retry identical request')}</button>
      <button type="button" className="secondary" onClick={()=>void refresh()}>{tr('বাতিল করে পুনরায় লোড','Discard and reload')}</button>
    </div>}
    {!snapshot&&!pending&&!loading&&!busy&&<button type="button" className="secondary" onClick={()=>void refresh()}>{tr('পুনরায় লোড করুন','Reload settings')}</button>}
  </section>;
}
