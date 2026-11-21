import React,{useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw,UnlockKeyhole,LockKeyhole,Wallet,PlusCircle,MinusCircle} from 'lucide-react';
import {takaToMinor,formatBDT} from '../../src/money.js';
import './cash-shifts.css';
import CashRefundPayout,{type CashPayoutDraft} from './CashRefundPayout.js';
import {verifyShiftMutation,type ShiftPending} from './cash-shift-operation.js';
import {useLanguage,getStoredLanguage,translate,type AppLanguage} from '../i18n.js';

type ShiftRow={
  id:string;cashierUserId:string;branchId?:string|null;status:'OPEN'|'CLOSED';openedAt:string;closedAt:string|null;
  openingFloatMinor:string;countedCashMinor:string|null;expectedCashMinor:string|null;varianceMinor:string|null;
};
type Shift=ShiftRow&{collectedCashMinor:string;cashRefundsMinor:string;cashPaidOutMinor:string;
  cashTopupsMinor:string;closingNote:string|null;eventCount:string};
type Event={id:string;kind:string;amountMinor:string;recordedAt:string;reason:string|null;
  reference:string|null;actorUserId:string;invoicePaymentId:string|null;supplierPaymentId?:string|null;supplierRefundReceiptId?:string|null};
type HandoverOffer={sourceShiftId:string;branchId:string;countedMinor:string;offeredAt:string};
type HandoverReceipt={sourceShiftId:string;receiverUserId:string;countedMinor:string;offeredAt:string;destinationShiftId:string|null;acceptedAt:string|null};
type Detail={shift:Shift|null;events:Event[];g16Active?:boolean;handoverEnabled?:boolean;
  pendingHandovers?:HandoverOffer[];eligibleHandoverReceivers?:Array<{userId:string;name:string}>;handover?:HandoverReceipt[]|null};
type BranchOption={id:string;name:string;code:string;active:boolean};
const money=(minor:string|null)=>formatBDT(Number(minor??'0'));
const unit=(raw:string)=>String(takaToMinor(raw.trim()));
const date=(raw:string,language:AppLanguage)=>new Date(raw).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'});
function labelKind(kind:string,language:AppLanguage){
  return translate(kind==='CASH_SALE'?'shift.saleEvent':kind==='CASH_COLLECTION'?'shift.collectionEvent':kind==='CASH_PAID_OUT'?'shift.paidEvent':kind==='CASH_TOPUP'?'shift.topupEvent':'shift.refundEvent',language);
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
  const {t,language,number}=useLanguage();
  const base='/shops/'+shopId+'/cash-shifts';
  const [current,setCurrent]=useState<Detail>({shift:null,events:[]});
  const [selected,setSelected]=useState<Detail|null>(null);
  const [history,setHistory]=useState<ShiftRow[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [openingFloat,setOpeningFloat]=useState('0');
  const [openingBranch,setOpeningBranch]=useState('');
  const [handoverFrom,setHandoverFrom]=useState(''),[handoverTo,setHandoverTo]=useState('');
  const [shiftBranches,setShiftBranches]=useState<BranchOption[]>([]);
  const [counted,setCounted]=useState('');
  const [closingNote,setClosingNote]=useState('');
  const [movementKind,setMovementKind]=useState<'CASH_TOPUP'|'CASH_PAID_OUT'>('CASH_TOPUP');
  const [movementAmount,setMovementAmount]=useState('');
  const [movementReason,setMovementReason]=useState('');
  const [movementReference,setMovementReference]=useState('');
  const pending=useRef<ShiftPending|null>(null);
  const [ready,setReady]=useState(false);
  // React busy state is not synchronous: guard same-tick duplicate submissions.
  const inFlight=useRef(false);
  const reload=useCallback(async()=>{
    const [now,list]=await Promise.all([
      request<Detail>(base+'/current'),request<{shifts:ShiftRow[]}>(base)
    ]);
    // Authoritative ACTIVE mode is supplied by the original shift route.
    // A configured branch does not imply that the shop is ACTIVE.
    const availableBranches=now.g16Active
      ?(await request<{branches:BranchOption[]}>('/shops/'+shopId+'/branches'))
        .branches.filter(branch=>branch.active)
      :[];
    setShiftBranches(availableBranches);
    setOpeningBranch(previous=>availableBranches.some(branch=>branch.id===previous)?previous:'');
    if(typeof now.g16Active!=='boolean')throw Error('Cash shift authority is unavailable.');
    setHandoverFrom(previous=>now.pendingHandovers?.some(h=>h.sourceShiftId===previous)?previous:'');
    setCurrent(now);setHistory(list.shifts);setReady(true);
  },[base,shopId]);
  useEffect(()=>{
    let activeEffect=true;
    setReady(false);setCurrent({shift:null,events:[]});setSelected(null);setHistory([]);
    void reload().catch(e=>{if(activeEffect)setError((e as Error).message);});
    return()=>{activeEffect=false;pending.current=null;};
  },[reload]);
  async function run(operation:()=>Promise<void>){
    if(inFlight.current)return;
    inFlight.current=true;
    setBusy(true);setError('');setNotice('');
    try{await operation();}
    catch(e){setError((e as Error).message);}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function commit(tag:ShiftPending['tag'],path:string,body:unknown,shiftId?:string):Promise<void>{
    const existing=pending.current;
    const entry=existing??{tag,path,body,shiftId,key:crypto.randomUUID()};
    if(existing&&(existing.tag!==tag||existing.path!==path))
      throw Error(t('shift.uncertain'));
    pending.current=entry;
    try{
      const result=await request<unknown>(entry.path,'POST',entry.body,entry.key);
      verifyShiftMutation(entry,result);
      pending.current=null;
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429)pending.current=null;
      throw e;
    }
  }
  const detail=selected??current;
  async function view(id:string){
    if(pending.current)return;
    await run(async()=>{setHandoverTo('');setSelected(await request<Detail>(base+'/'+id));});
  }
  async function afterSave(message:string,shiftId?:string){
    await reload();
    if(shiftId)setSelected(await request<Detail>(base+'/'+shiftId));
    setNotice(message);
  }
  function retryPending(){
    const entry=pending.current;
    if(!entry||!active)return;
    void run(async()=>{
      await commit(entry.tag,entry.path,entry.body,entry.shiftId);
      if(entry.tag==='OPEN'){setOpeningFloat('0');setSelected(null);setHandoverFrom('');}
      if(entry.tag==='CLOSE'){setCounted('');setClosingNote('');setHandoverTo('');}
      if(entry.tag==='ADJUST'){setMovementAmount('');setMovementReason('');setMovementReference('');}
      await afterSave(t(entry.tag==='OPEN'?'shift.opened':entry.tag==='CLOSE'?'shift.closed':entry.tag==='PAYOUT'?'shift.refunded':'shift.adjusted'),entry.shiftId);
    });
  }
  const locked=!!pending.current;
  function open(e:React.FormEvent){
    e.preventDefault();
    if(!ready||locked||!active)return;
    void run(async()=>{
      if(current.g16Active&&!openingBranch)throw Error('G16_SHIFT_BRANCH_REQUIRED');
      const from=current.pendingHandovers?.find(h=>h.sourceShiftId===handoverFrom);
      const openingMinor=unit(openingFloat);
      if(handoverFrom&&(!current.handoverEnabled||!from||from.branchId!==openingBranch||from.countedMinor!==openingMinor))throw Error(language==='bn'?'হস্তান্তরের শাখা ও গণনা করা টাকা মিলতে হবে।':'Handover branch and physically counted amount must match.');
      await commit('OPEN',base+'/open',{openingFloatMinor:openingMinor,
        ...(current.g16Active?{branchId:openingBranch}:{}),...(from?{handoverFromShiftId:from.sourceShiftId}:{})});
      setOpeningFloat('0');setHandoverFrom('');
      setSelected(null);
      await afterSave(t('shift.opened'));
    });
  }
  function close(e:React.FormEvent,shift:Shift){
    e.preventDefault();
    if(locked||!ready||!active)return;
    void run(async()=>{
      if(handoverTo&&(!detail.handoverEnabled||!detail.eligibleHandoverReceivers?.some(r=>r.userId===handoverTo)))throw Error(language==='bn'?'অনুমোদিত গ্রহণকারী নির্বাচন করুন।':'Select an authorized receiver.');
      await commit('CLOSE',base+'/'+shift.id+'/close',
        {countedCashMinor:unit(counted),closingNote:closingNote.trim(),...(handoverTo?{handoverToUserId:handoverTo}:{})},shift.id);
      setCounted('');setClosingNote('');setHandoverTo('');
      await afterSave(t('shift.closed'),shift.id);
    });
  }
  function payout(body:CashPayoutDraft,shift:Shift){
    if(!owner||pending.current||!ready||!active||shift.status!=='OPEN')return;
    void run(async()=>{
      await commit('PAYOUT',base+'/'+shift.id+'/refund-payouts',body,shift.id);
      await afterSave(t('shift.refunded'),shift.id);
    });
  }
  function adjust(e:React.FormEvent,shift:Shift){
    e.preventDefault();
    if(locked||!ready||!active)return;
    void run(async()=>{
      await commit('ADJUST',base+'/'+shift.id+'/adjustments',
        {kind:movementKind,amountMinor:unit(movementAmount),
          reason:movementReason.trim(),reference:movementReference.trim()||null},shift.id);
      setMovementAmount('');setMovementReason('');setMovementReference('');
      await afterSave(t('shift.adjusted'),shift.id);
    });
  }
  return <section className="cash-shifts">
    <div className="heading">
      <div><div className="eyebrow">{t('shift.eyebrow')}</div><h1>{t('shift.title')}</h1>
        <p>{t('shift.description')}</p></div>
      <button type="button" className="secondary" disabled={busy}
        onClick={()=>void run(async()=>{await reload();if(selected?.shift)setSelected(await request<Detail>(base+'/'+selected.shift.id));})}>
        <RefreshCw size={16}/>{t('common.refresh')}
      </button>
    </div>
    {!active&&<p role="alert" className="alert error">{t('shift.inactive')}</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    <p className="cash-shift-note">{t('shift.policy')}</p>
    {locked&&<div className="panel" role="status"><p>{t('shift.uncertain')}</p><button type="button" className="primary" aria-label="Retry original cash shift operation" disabled={busy||!active} onClick={retryPending}>{language==='bn'?'একই অনুরোধ আবার চেষ্টা করুন':'Retry original request'}</button></div>}
    {!ready&&!error&&<p role="status">{language==='bn'?'শিফটের তথ্য যাচাই হচ্ছে…':'Verifying shift authority…'}</p>}
    {ready&&!current.shift&&!locked&&<form className="panel cash-shift-form" onSubmit={open}>
      <h2><UnlockKeyhole size={19}/>{t('shift.openTitle')}</h2>
      {current.handoverEnabled&&!!current.pendingHandovers?.length&&<label>{language==='bn'?'আগের শিফট থেকে টাকা গ্রহণ':'Receive cash from previous shift'}
        <select aria-label="Pending cash handover" value={handoverFrom} disabled={!active||busy} onChange={e=>{
          const source=current.pendingHandovers?.find(h=>h.sourceShiftId===e.target.value);setHandoverFrom(e.target.value);
          if(source){setOpeningBranch(source.branchId);setOpeningFloat('');}
        }}><option value="">{language==='bn'?'নতুন স্বতন্ত্র শিফট':'Independent new shift'}</option>
          {current.pendingHandovers.map(h=><option key={h.sourceShiftId} value={h.sourceShiftId}>{shiftBranches.find(b=>b.id===h.branchId)?.name??h.branchId} · {money(h.countedMinor)} · {date(h.offeredAt,language)}</option>)}
        </select>
        {handoverFrom&&<small>{language==='bn'?'নিজে গুনে পাওয়া টাকা লিখুন; আগের শিফটের পরিমাণের সঙ্গে মিলতে হবে।':'Enter the amount physically counted; it must match the previous shift.'}</small>}
      </label>}
      {current.g16Active&&<label>{language==='bn'?'শাখা':'Branch'}
        <select aria-label="Shift branch" required value={openingBranch}
          disabled={!active||busy||!!pending.current||!!handoverFrom}
          onChange={e=>setOpeningBranch(e.target.value)}>
          <option value="">{language==='bn'?'শাখা নির্বাচন করুন':'Select branch'}</option>
          {shiftBranches.map(branch=><option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}
        </select>
      </label>}
      <label>{t('shift.openFloat')}
        <input aria-label="Shift Opening Float" type="number" min="0" step=".01" required
          disabled={!active||busy||!!pending.current} value={openingFloat}
          onChange={e=>setOpeningFloat(e.target.value)}/></label>
      <button className="primary" disabled={!active||busy||(!!current.g16Active&&!openingBranch)}>{t('shift.openButton')}</button>
    </form>}
    {current.shift&&<p className="cash-shift-note">{t('shift.openInfo')}</p>}
    {detail.shift&&<div className="panel cash-shift-details">
      <div className="cash-shift-head">
        <div><h2>{t(detail.shift.status==='OPEN'?'shift.openStatus':'shift.closeStatus')}</h2>
          <small>{t('shift.started')}: {date(detail.shift.openedAt,language)} · {t('shift.cashier')} {detail.shift.cashierUserId.slice(0,8)}</small>{detail.shift.branchId&&<small aria-label="Shift branch identity">{language==='bn'?'শাখা: ':'Branch: '}{shiftBranches.find(b=>b.id===detail.shift!.branchId)?.name??detail.shift.branchId}</small>}</div>
        <span className="cash-shift-status">{t(detail.shift.status==='OPEN'?'shift.openStatus':'shift.closeStatus')}</span>
      </div>
      <div className="cash-shift-metrics">
        <div><small>{t('shift.openCash')}</small><strong>{money(detail.shift.openingFloatMinor)}</strong></div>
        <div><small>{t('shift.collected')}</small><strong>{money(detail.shift.collectedCashMinor)}</strong></div>
        <div><small>{t('shift.topup')}</small><strong>{money(detail.shift.cashTopupsMinor)}</strong></div>
        <div><small>{t('shift.paidOut')}</small><strong>{money(detail.shift.cashPaidOutMinor)}</strong></div>
        <div><small>{t('shift.refundCash')}</small><strong>{money(detail.shift.cashRefundsMinor)}</strong></div>
        <div><small>{t('shift.expected')}</small><strong>{money(detail.shift.expectedCashMinor)}</strong></div>
        {detail.shift.status==='CLOSED'&&<div><small>{t('shift.counted')}</small><strong>{money(detail.shift.countedCashMinor)}</strong></div>}
        {detail.shift.status==='CLOSED'&&<div><small>{t('shift.variance')}</small><strong>{money(detail.shift.varianceMinor)}</strong></div>}
      </div>
      {detail.handover?.map(h=><div className="cash-shift-note" key={h.sourceShiftId}>
        <strong>{language==='bn'?'ক্যাশ হস্তান্তরের রেকর্ড':'Cash handover record'}</strong> · {money(h.countedMinor)} · {h.acceptedAt?(language==='bn'?'গ্রহণ সম্পন্ন':'Accepted'):(language==='bn'?'গ্রহণের অপেক্ষায়':'Awaiting receipt')}
        <p>{h.sourceShiftId.slice(0,8)} → {h.destinationShiftId?.slice(0,8)??'—'} · {date(h.offeredAt,language)}</p>
      </div>)}
      {detail.shift.status==='CLOSED'&&<p className="cash-shift-note">{t('shift.closeNote')}: {detail.shift.closingNote}</p>}
      {ready&&!locked&&detail.shift.status==='OPEN'&&<div className="cash-shift-actions">
        {owner&&<form className="cash-shift-form" onSubmit={e=>adjust(e,detail.shift!)}>
          <h3>{t('shift.movementTitle')}</h3>
          <label>{t('shift.kind')}<select aria-label="Cash Drawer Movement Kind" disabled={busy||!active||!!pending.current}
            value={movementKind} onChange={e=>setMovementKind(e.target.value as typeof movementKind)}>
            <option value="CASH_TOPUP">{t('shift.topup')}</option><option value="CASH_PAID_OUT">{t('shift.paidOut')}</option>
          </select></label>
          <label>{t('shift.amount')}<input aria-label="Cash Drawer Movement Amount" required type="number" step=".01" min=".01"
            disabled={busy||!active||!!pending.current} value={movementAmount}
            onChange={e=>setMovementAmount(e.target.value)}/></label>
          <label>{t('shift.reason')}<input aria-label="Cash Drawer Movement Reason" minLength={5} maxLength={300} required
            disabled={busy||!active||!!pending.current} value={movementReason}
            onChange={e=>setMovementReason(e.target.value)}/></label>
          <label>{t('shift.reference')}<input aria-label="Cash Drawer Movement Reference" maxLength={120}
            disabled={busy||!active||!!pending.current} value={movementReference}
            onChange={e=>setMovementReference(e.target.value)}/></label>
          <button className="secondary" disabled={busy||!active}>
            {movementKind==='CASH_TOPUP'?<PlusCircle size={16}/>:<MinusCircle size={16}/>}
            {t('shift.movementButton')}
          </button>
        </form>}
        {owner&&<CashRefundPayout key={shopId+'/'+detail.shift.id} shopId={shopId} shiftId={detail.shift.id} active={active&&!busy}
          onSubmitPayout={draft=>payout(draft,detail.shift!)}/>}
        <form className="cash-shift-form" onSubmit={e=>close(e,detail.shift!)}>
          <h3><LockKeyhole size={17}/>{t('shift.closeButton')}</h3>
          <label>{t('shift.countedLabel')}
            <input aria-label="Shift Counted Cash" type="number" step=".01" min="0" required
              disabled={busy||!active||!!pending.current} value={counted}
              onChange={e=>setCounted(e.target.value)}/></label>
          <label>{t('shift.closeNote')}
            <input aria-label="Shift Close Note" minLength={5} maxLength={300} required
              disabled={busy||!active||!!pending.current} value={closingNote}
              onChange={e=>setClosingNote(e.target.value)}/></label>
          {detail.handoverEnabled&&<label>{language==='bn'?'পরবর্তী ক্যাশ গ্রহণকারী (ঐচ্ছিক)':'Next cash receiver (optional)'}
            <select aria-label="Next cash receiver" value={handoverTo} disabled={busy||!active} onChange={e=>setHandoverTo(e.target.value)}>
              <option value="">{language==='bn'?'হস্তান্তর ছাড়া বন্ধ':'Close without handover'}</option>
              {detail.eligibleHandoverReceivers?.map(r=><option key={r.userId} value={r.userId}>{r.name} · {r.userId.slice(0,8)}</option>)}
            </select>
            {handoverTo&&<small>{language==='bn'?'গণনা করা টাকা গ্রহণকারীকে বুঝিয়ে দিন। গ্রহণকারী নিজ শিফট খুলে নিশ্চিত করবেন।':'Hand over the counted cash; the receiver confirms when opening their own shift.'}</small>}
          </label>}
          <button className="primary" disabled={busy||!active}><Wallet size={16}/>{t('shift.saveClose')}</button>
          <small>{t('shift.auditNote')}</small>
        </form>
      </div>}
      <h3>{t('shift.events')} ({number(Number(detail.shift.eventCount))})</h3>
      {detail.events.length>0?<div className="cash-shift-events">
        {detail.events.map(event=><div key={event.id} className="cash-shift-event">
          <span><strong>{event.supplierPaymentId?(language==='bn'?'সাপ্লায়ারকে নগদ প্রদান':'Supplier cash payment'):event.supplierRefundReceiptId?(language==='bn'?'সাপ্লায়ারের ফেরত নগদ':'Supplier cash refund'):labelKind(event.kind,language)}</strong><small>{date(event.recordedAt,language)}{event.reason?' · '+event.reason:''}</small>{(event.supplierPaymentId||event.supplierRefundReceiptId)&&<small>{language==='bn'?'মূল রসিদ: ':'Source receipt: '}{event.supplierPaymentId??event.supplierRefundReceiptId}</small>}</span>
          <strong>{event.kind==='CASH_PAID_OUT'||event.kind==='CASH_REFUND'?'-':'+'}{money(event.amountMinor)}</strong>
        </div>)}
      </div>:<p>{t('shift.noEvents')}</p>}
      {detail.events.length===100&&<p className="cash-shift-note">{t('shift.eventsLimit')}</p>}
    </div>}
    <div className="panel cash-shift-history"><h2>{t('shift.recent')}</h2>
      {history.map(s=><button className="cash-shift-history-row" type="button" key={s.id} disabled={busy||locked}
        onClick={()=>void view(s.id)}>
        <span><strong>{t(s.status==='OPEN'?'shift.openHistory':'shift.closedHistory')}</strong>
          <small>{date(s.openedAt,language)} · {t('shift.cashier')} {s.cashierUserId.slice(0,8)}{s.branchId?' · '+(shiftBranches.find(b=>b.id===s.branchId)?.name??s.branchId):''}</small></span>
        <span>{s.status==='CLOSED'?t('shift.variance')+': '+money(s.varianceMinor):t('shift.view')}</span>
      </button>)}
      {!history.length&&<p>{t('shift.none')}</p>}
    </div>
  </section>;
}
