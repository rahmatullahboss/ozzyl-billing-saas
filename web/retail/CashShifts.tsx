import React,{useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw,UnlockKeyhole,LockKeyhole,Wallet,PlusCircle,MinusCircle} from 'lucide-react';
import {takaToMinor,formatBDT} from '../../src/money.js';
import './cash-shifts.css';
import CashRefundPayout from './CashRefundPayout.js';

type ShiftRow={
  id:string;cashierUserId:string;status:'OPEN'|'CLOSED';openedAt:string;closedAt:string|null;
  openingFloatMinor:string;countedCashMinor:string|null;expectedCashMinor:string|null;varianceMinor:string|null;
};
type Shift=ShiftRow&{collectedCashMinor:string;cashRefundsMinor:string;cashPaidOutMinor:string;
  cashTopupsMinor:string;closingNote:string|null;eventCount:string};
type Event={id:string;kind:string;amountMinor:string;recordedAt:string;reason:string|null;
  reference:string|null;actorUserId:string;invoicePaymentId:string|null};
type Detail={shift:Shift|null;events:Event[]};
type Pending={path:string;body:unknown;key:string;tag:string};
const money=(minor:string|null)=>formatBDT(Number(minor??'0'));
const unit=(raw:string)=>String(takaToMinor(raw.trim()));
const date=(raw:string)=>new Date(raw).toLocaleString('bn-BD',{dateStyle:'medium',timeStyle:'short'});
function labelKind(kind:string){
  return kind==='CASH_SALE'?'নগদ বিক্রয়':kind==='CASH_COLLECTION'?'বকেয়া নগদ আদায়':
    kind==='CASH_PAID_OUT'?'ড্রয়ার থেকে নগদ বের':kind==='CASH_TOPUP'?'ড্রয়ারে নগদ যোগ':'নগদ রিফান্ড';
}
async function request<T>(path:string,method='GET',payload?:unknown,key?:string):Promise<T>{
  const r=await fetch('/api'+path,{method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',
      ...(key?{'idempotency-key':key}:{})},
    ...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  const data=await r.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!r.ok)throw Object.assign(new Error(data.message||'কাজটি সম্পন্ন হয়নি'),{status:r.status});
  return data as T;
}
export default function CashShifts({shopId,active,owner}:{shopId:string;active:boolean;owner:boolean}){
  const base='/shops/'+shopId+'/cash-shifts';
  const [current,setCurrent]=useState<Detail>({shift:null,events:[]});
  const [selected,setSelected]=useState<Detail|null>(null);
  const [history,setHistory]=useState<ShiftRow[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [openingFloat,setOpeningFloat]=useState('0');
  const [counted,setCounted]=useState('');
  const [closingNote,setClosingNote]=useState('');
  const [movementKind,setMovementKind]=useState<'CASH_TOPUP'|'CASH_PAID_OUT'>('CASH_TOPUP');
  const [movementAmount,setMovementAmount]=useState('');
  const [movementReason,setMovementReason]=useState('');
  const [movementReference,setMovementReference]=useState('');
  const pending=useRef<Pending|null>(null);
  const reload=useCallback(async()=>{
    const [now,list]=await Promise.all([
      request<Detail>(base+'/current'),request<{shifts:ShiftRow[]}>(base)
    ]);
    setCurrent(now);setHistory(list.shifts);
    // A selected historic row may have closed since last refresh; re-read it.
    setSelected(previous=>previous);
  },[base]);
  useEffect(()=>{
    let activeEffect=true;
    setCurrent({shift:null,events:[]});setSelected(null);setHistory([]);
    void reload().catch(e=>{if(activeEffect)setError((e as Error).message);});
    return()=>{activeEffect=false;pending.current=null;};
  },[reload]);
  async function run(operation:()=>Promise<void>){
    setBusy(true);setError('');setNotice('');
    try{await operation();}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function commit(tag:string,path:string,body:unknown):Promise<void>{
    const existing=pending.current;
    const entry=existing??{tag,path,body,key:crypto.randomUUID()};
    if(existing&&(existing.tag!==tag||existing.path!==path))
      throw Error('আগের অনিশ্চিত অনুরোধটি একইভাবে আবার সম্পন্ন করুন');
    pending.current=entry;
    try{
      await request(path,'POST',entry.body,entry.key);
      pending.current=null;
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429)pending.current=null;
      throw e;
    }
  }
  const detail=selected??current;
  async function view(id:string){
    await run(async()=>{setSelected(await request<Detail>(base+'/'+id));});
  }
  async function afterSave(message:string,shiftId?:string){
    await reload();
    if(shiftId)setSelected(await request<Detail>(base+'/'+shiftId));
    setNotice(message);
  }
  function open(e:React.FormEvent){
    e.preventDefault();
    void run(async()=>{
      await commit('OPEN',base+'/open',{openingFloatMinor:unit(openingFloat)});
      setOpeningFloat('0');
      setSelected(null);
      await afterSave('আপনার ক্যাশ শিফট খোলা হয়েছে। শুধু নতুন নগদ পেমেন্ট এই শিফটে যোগ হবে।');
    });
  }
  function close(e:React.FormEvent,shift:Shift){
    e.preventDefault();
    void run(async()=>{
      await commit('CLOSE',base+'/'+shift.id+'/close',
        {countedCashMinor:unit(counted),closingNote:closingNote.trim()});
      setCounted('');setClosingNote('');
      await afterSave('শিফট বন্ধ হয়েছে; কাউন্ট ও পার্থক্য অডিটসহ সংরক্ষিত।',shift.id);
    });
  }
  function adjust(e:React.FormEvent,shift:Shift){
    e.preventDefault();
    void run(async()=>{
      await commit('ADJUST',base+'/'+shift.id+'/adjustments',
        {kind:movementKind,amountMinor:unit(movementAmount),
          reason:movementReason.trim(),reference:movementReference.trim()||null});
      setMovementAmount('');setMovementReason('');setMovementReference('');
      await afterSave('ড্রয়ারের ম্যানুয়াল নগদ movement অডিটসহ সংরক্ষিত হয়েছে।',shift.id);
    });
  }
  return <section className="cash-shifts">
    <div className="heading">
      <div><div className="eyebrow">CASH DRAWER · EXACT BDT</div><h1>Cash Shift</h1>
        <p>নগদ বিক্রয়, ড্রয়ারের হিসাব এবং শিফট শেষে হাতে গোনা টাকা মিলিয়ে দেখুন।</p></div>
      <button type="button" className="secondary" disabled={busy}
        onClick={()=>void run(async()=>{await reload();if(selected?.shift)setSelected(await request<Detail>(base+'/'+selected.shift.id));})}>
        <RefreshCw size={16}/>রিফ্রেশ
      </button>
    </div>
    {!active&&<p role="alert" className="alert error">সাবস্ক্রিপশন বন্ধ; পূর্বের শিফট দেখতে পারবেন, নতুন শিফট/ক্লোজ করতে পারবেন না।</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    <p className="cash-shift-note">শুধু সত্যিকারের CASH payment এই শিফটের নগদ বিক্রয় হিসাবে ধরা হবে। ব্যাংক ও মোবাইল পেমেন্ট যোগ হবে না।
      কেবল রিফান্ড রেকর্ড করলেই ড্রয়ার থেকে টাকা বাদ যায় না। মালিক সত্যি CASH হাতে ফেরত দেওয়ার পরে নিচের আলাদা confirmation করবেন; সাধারণ নগদ খরচ আলাদা movement।</p>
    {!current.shift&&<form className="panel cash-shift-form" onSubmit={open}>
      <h2><UnlockKeyhole size={19}/>নিজের শিফট খুলুন</h2>
      <label>ড্রয়ারে শুরুর নগদ (৳)
        <input aria-label="Shift Opening Float" type="number" min="0" step=".01" required
          disabled={!active||busy||!!pending.current} value={openingFloat}
          onChange={e=>setOpeningFloat(e.target.value)}/></label>
      <button className="primary" disabled={!active||busy}>Open Shift</button>
    </form>}
    {current.shift&&<p className="cash-shift-note">আপনার নিজের শিফট খোলা আছে। বিক্রয়ের CASH payment স্বয়ংক্রিয়ভাবে এতে যুক্ত হবে।</p>}
    {detail.shift&&<div className="panel cash-shift-details">
      <div className="cash-shift-head">
        <div><h2>{detail.shift.status==='OPEN'?'চলমান শিফট':'বন্ধ শিফট'}</h2>
          <small>শুরু: {date(detail.shift.openedAt)} · ক্যাশিয়ার {detail.shift.cashierUserId.slice(0,8)}</small></div>
        <span className="cash-shift-status">{detail.shift.status==='OPEN'?'OPEN':'CLOSED'}</span>
      </div>
      <div className="cash-shift-metrics">
        <div><small>শুরুর নগদ</small><strong>{money(detail.shift.openingFloatMinor)}</strong></div>
        <div><small>নগদ আদায়</small><strong>{money(detail.shift.collectedCashMinor)}</strong></div>
        <div><small>নগদ যোগ</small><strong>{money(detail.shift.cashTopupsMinor)}</strong></div>
        <div><small>নগদ বের</small><strong>{money(detail.shift.cashPaidOutMinor)}</strong></div>
        <div><small>বাস্তবে দেওয়া CASH refund</small><strong>{money(detail.shift.cashRefundsMinor)}</strong></div>
        <div><small>Expected Cash</small><strong>{money(detail.shift.expectedCashMinor)}</strong></div>
        {detail.shift.status==='CLOSED'&&<div><small>Counted Cash</small><strong>{money(detail.shift.countedCashMinor)}</strong></div>}
        {detail.shift.status==='CLOSED'&&<div><small>পার্থক্য (+/−)</small><strong>{money(detail.shift.varianceMinor)}</strong></div>}
      </div>
      {detail.shift.status==='CLOSED'&&<p className="cash-shift-note">ক্লোজ নোট: {detail.shift.closingNote}</p>}
      {detail.shift.status==='OPEN'&&<div className="cash-shift-actions">
        {owner&&<form className="cash-shift-form" onSubmit={e=>adjust(e,detail.shift!)}>
          <h3>ড্রয়ারে নগদ যোগ / বের</h3>
          <label>ধরন<select aria-label="Cash Drawer Movement Kind" disabled={busy||!active||!!pending.current}
            value={movementKind} onChange={e=>setMovementKind(e.target.value as typeof movementKind)}>
            <option value="CASH_TOPUP">নগদ যোগ</option><option value="CASH_PAID_OUT">নগদ বের</option>
          </select></label>
          <label>টাকা (৳)<input aria-label="Cash Drawer Movement Amount" required type="number" step=".01" min=".01"
            disabled={busy||!active||!!pending.current} value={movementAmount}
            onChange={e=>setMovementAmount(e.target.value)}/></label>
          <label>কারণ<input aria-label="Cash Drawer Movement Reason" minLength={5} maxLength={300} required
            disabled={busy||!active||!!pending.current} value={movementReason}
            onChange={e=>setMovementReason(e.target.value)}/></label>
          <label>রেফারেন্স (ঐচ্ছিক)<input aria-label="Cash Drawer Movement Reference" maxLength={120}
            disabled={busy||!active||!!pending.current} value={movementReference}
            onChange={e=>setMovementReference(e.target.value)}/></label>
          <button className="secondary" disabled={busy||!active}>
            {movementKind==='CASH_TOPUP'?<PlusCircle size={16}/>:<MinusCircle size={16}/>}
            নগদ Movement রেকর্ড
          </button>
        </form>}
        {owner&&<CashRefundPayout shopId={shopId} shiftId={detail.shift.id} active={active&&!busy}
          onSuccess={()=>afterSave('নগদ টাকা হাতে ফেরত দেওয়া নিশ্চিত হয়েছে; ড্রয়ারে একবারই বাদ গেছে।',detail.shift!.id)}/>}
        <form className="cash-shift-form" onSubmit={e=>close(e,detail.shift!)}>
          <h3><LockKeyhole size={17}/>শিফট বন্ধ করুন</h3>
          <label>হাতে গোনা নগদ টাকা (৳)
            <input aria-label="Shift Counted Cash" type="number" step=".01" min="0" required
              disabled={busy||!active||!!pending.current} value={counted}
              onChange={e=>setCounted(e.target.value)}/></label>
          <label>ক্লোজ নোট
            <input aria-label="Shift Close Note" minLength={5} maxLength={300} required
              disabled={busy||!active||!!pending.current} value={closingNote}
              onChange={e=>setClosingNote(e.target.value)}/></label>
          <button className="primary" disabled={busy||!active}><Wallet size={16}/>Save & Close Shift</button>
          <small>নগদ কম/বেশি হলে পার্থক্য ও কারণ Audit History-তে থাকবে।</small>
        </form>
      </div>}
      <h3>ড্রয়ারের ঘটনাপঞ্জি ({detail.shift.eventCount})</h3>
      {detail.events.length>0?<div className="cash-shift-events">
        {detail.events.map(event=><div key={event.id} className="cash-shift-event">
          <span><strong>{labelKind(event.kind)}</strong><small>{date(event.recordedAt)}{event.reason?' · '+event.reason:''}</small></span>
          <strong>{event.kind==='CASH_PAID_OUT'||event.kind==='CASH_REFUND'?'-':'+'}{money(event.amountMinor)}</strong>
        </div>)}
      </div>:<p>এই শিফটে এখনো কোনো CASH event নেই।</p>}
      {detail.events.length===100&&<p className="cash-shift-note">সর্বশেষ ১০০টি ঘটনা দেখানো হচ্ছে; মোট হিসাব সব event ধরে।</p>}
    </div>}
    <div className="panel cash-shift-history"><h2>সাম্প্রতিক শিফট</h2>
      {history.map(s=><button className="cash-shift-history-row" type="button" key={s.id} disabled={busy}
        onClick={()=>void view(s.id)}>
        <span><strong>{s.status==='OPEN'?'খোলা শিফট':'বন্ধ শিফট'}</strong>
          <small>{date(s.openedAt)} · ক্যাশিয়ার {s.cashierUserId.slice(0,8)}</small></span>
        <span>{s.status==='CLOSED'?'পার্থক্য: '+money(s.varianceMinor):'দেখুন'}</span>
      </button>)}
      {!history.length&&<p>এখনো কোনো শিফট নেই।</p>}
    </div>
  </section>;
}
