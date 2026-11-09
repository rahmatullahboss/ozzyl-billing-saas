import {useEffect,useRef,useState,type FormEvent} from 'react';
import {OrderRequestError,returnTrackedOrder,trackedReturnAvailability,trackedQuantityMilli,newOrderKey,
  type TrackedOrderDetailResponse,type TrackedReturnInput,type TrackedReturnRecord} from '../order-delivery-api.js';
import './refund-dialog.css';
import {formatReturnStockCounts} from './return-stock-summary.js';

export type RefundView={
  id:string;invoiceId:string;status:'REFUNDED';amountMinor:number;
  method:'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK';
  reason:string;reference:string|null;recordedAt:string;
  recordedOnly:true;externalReversalExecuted:false;replayed?:boolean;
};
type RefundDialogProps={
  open:boolean;shopId:string;invoiceId:string;invoiceNumber:string;
  status:string;totalMinor:number;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(record:RefundView)=>void;
};
const money=(minor:number)=>{
  if(!Number.isSafeInteger(minor)||minor<0)return 'যাচাই হয়নি';
  const exact=BigInt(minor);
  return '৳'+(exact/100n).toLocaleString('en-BD')+'.'+(exact%100n).toString().padStart(2,'0');
};
// Keep focus inside the financial dialog and restore the entry action on close.
export function useRefundFocus(open:boolean,locked:boolean,onClose:()=>void){
  const dialog=useRef<HTMLElement|null>(null);
  const state=useRef({locked,onClose});state.current={locked,onClose};
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    function keyboard(event:KeyboardEvent){
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        if(!state.current.locked)state.current.onClose();
      }
      if(event.key!=='Tab')return;
      const fields=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')??[]);
      const first=fields[0],last=fields.at(-1);
      if(!first){event.preventDefault();dialog.current?.focus();return;}
      if(event.shiftKey&&(document.activeElement===first||!dialog.current?.contains(document.activeElement))){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!dialog.current?.contains(document.activeElement))){event.preventDefault();first.focus();}
    }
    document.addEventListener('keydown',keyboard,true);
    return()=>{document.removeEventListener('keydown',keyboard,true);previous?.focus();};
  },[open]);
  return dialog;
}
class RefundRequestError extends Error{
  constructor(message:string,readonly status:number){super(message);}
}
const head={'content-type':'application/json','x-ozzyl-client':'1'};
async function api<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{...init,credentials:'same-origin',
    headers:{...head,...init?.headers},cache:'no-store'});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new RefundRequestError((typeof body.message==='string'?body.message:'অনুরোধটি সম্পন্ন হয়নি')+(typeof body.code==='string'?' ('+body.code+')':''),response.status);
  return body as T;
}

// An HTTP 2xx alone does not prove a financial write belongs to this invoice.
// If the response is incomplete/mismatched, preserve the original key and retry.
function validRefundResponse(value:unknown,expected:{
  invoiceId:string;amountMinor:number;method:RefundView['method'];
  reason:string;reference:string|null;
}):value is RefundView{
  if(!value||typeof value!=='object')return false;
  const response=value as Partial<RefundView>;
  return typeof response.id==='string'&&response.id.length>0&&
    response.invoiceId===expected.invoiceId&&response.status==='REFUNDED'&&
    response.amountMinor===expected.amountMinor&&response.method===expected.method&&
    response.reason===expected.reason&&response.reference===expected.reference&&
    typeof response.recordedAt==='string'&&Number.isFinite(Date.parse(response.recordedAt))&&
    response.recordedOnly===true&&response.externalReversalExecuted===false&&
    (response.replayed===undefined||typeof response.replayed==='boolean');
}

export function RefundDialog({open,shopId,invoiceId,invoiceNumber,status,totalMinor,role,onClose,onRecorded}:RefundDialogProps){
  const [reason,setReason]=useState('');
  const [reference,setReference]=useState('');
  const [method,setMethod]=useState<RefundView['method']>('CASH');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const key=useRef<string|null>(null);
  const sending=useRef(false);
  const locked=busy||Boolean(key.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{if(open){setReason('');setReference('');setMethod('CASH');
    setConfirmed(false);setError('');key.current=null;}},[open,invoiceId]);
  if(!open)return null;
  const eligible=status==='POSTED'&&Number.isSafeInteger(totalMinor)&&totalMinor>0;
  function resetKey(){key.current=null;setError('');}
  async function submit(event:FormEvent){
    event.preventDefault();
    if((!key.current&&!eligible)||reason.trim().length<4||!confirmed||sending.current)return;
    sending.current=true;
    if(!key.current)key.current=crypto.randomUUID();
    setBusy(true);setError('');
    try{
      const requested={invoiceId,amountMinor:totalMinor,method,reason:reason.trim(),reference:reference.trim()||null};
      const result=await api<unknown>(`/api/shops/${encodeURIComponent(shopId)}/bills/${encodeURIComponent(invoiceId)}/refund`,{
        method:'POST',headers:{'idempotency-key':key.current},
        body:JSON.stringify({confirmed:true,reason:requested.reason,method,
          expectedAmountMinor:totalMinor,...(requested.reference?{reference:requested.reference}:{})})
      });
      if(!validRefundResponse(result,requested))
        throw new Error('রিফান্ডের নিশ্চিত ফল পাওয়া যায়নি');
      key.current=null;
      onRecorded(result);
    }catch(e){
      if(e instanceof RefundRequestError&&e.status>=400&&e.status<500&&e.status!==408)key.current=null;
      setError((e instanceof Error?e.message:'রিফান্ড রেকর্ড করা যায়নি')+(key.current?' — ফল অনিশ্চিত। ফর্ম বদলাবেন না বা নতুন রেকর্ড করবেন না; একই অনুরোধ রিট্রাই করুন।':''));
    }finally{sending.current=false;setBusy(false);}
  }
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked)onClose();}}>
    <section ref={dialog} tabIndex={-1} className="retail-refund-dialog" role="dialog" aria-modal="true" aria-labelledby="retail-refund-title">
      <header className="retail-refund-head">
        <h2 id="retail-refund-title">পূর্ণ বিক্রির রিফান্ড রেকর্ড</h2>
        <button type="button" onClick={onClose} disabled={locked} aria-label="বন্ধ করুন">×</button>
      </header>
      <div className="retail-refund-invoice">
        <span>বিল #{invoiceNumber}</span><strong>{money(totalMinor)}</strong>
      </div>
      <p className="retail-refund-notice">
        এটি দোকানের টাকা ফেরত দেওয়ার <strong>রেকর্ডমাত্র</strong>।
        ব্যাংক, কার্ড বা মোবাইল পেমেন্টে স্বয়ংক্রিয় রিভার্সাল হবে না।
        সম্পূর্ণ টাকা প্রকৃতপক্ষে ফেরত দেওয়ার পরই নিশ্চিত করুন।
      </p>
      <form onSubmit={submit}>
        <label>টাকা ফেরতের মাধ্যম
          <select value={method} onChange={e=>{setMethod(e.target.value as RefundView['method']);resetKey();}} disabled={locked}>
            <option value="CASH">নগদ ফেরত</option>
            <option value="MANUAL_MOBILE">ম্যানুয়াল মোবাইল রিটার্ন</option>
            <option value="MANUAL_BANK">ম্যানুয়াল ব্যাংক রিটার্ন</option>
          </select>
        </label>
        <label>রিফান্ডের কারণ <span aria-hidden="true">*</span>
          <textarea data-autofocus minLength={4} maxLength={300} rows={2} required value={reason}
            onChange={e=>{setReason(e.target.value);resetKey();}} disabled={locked}
            placeholder="রিফান্ড দেওয়ার কারণ লিখুন"/>
        </label>
        <label>রেফারেন্স (ঐচ্ছিক)
          <input value={reference} maxLength={120} disabled={locked}
            onChange={e=>{setReference(e.target.value);resetKey();}}
            placeholder="রসিদ / লেনদেন রেফারেন্স"/>
        </label>
        <label className="retail-refund-check">
          <input type="checkbox" checked={confirmed} disabled={locked}
            onChange={e=>setConfirmed(e.target.checked)}/>
          আমি নিশ্চিত করছি {money(totalMinor)} সম্পূর্ণ টাকা ফেরত দেওয়া হয়েছে।
        </label>
        {role==='CASHIER'&&<p className="retail-refund-hint">ক্যাশিয়ার কেবল মালিকের অনুমতিতে আজকের নিজের বিল রিফান্ড করতে পারবেন।</p>}
        {!eligible&&<p role="alert">এই বিলটি পূর্ণ রিফান্ডের উপযুক্ত নয়।</p>}
        {error&&<p className="retail-refund-error" role="alert">{error}</p>}
        <footer className="retail-refund-actions">
          <button type="button" onClick={onClose} disabled={locked}>বাতিল</button>
          <button type="submit" disabled={busy||(!key.current&&!eligible)||!confirmed||reason.trim().length<4}>
            {busy?'রেকর্ড হচ্ছে…':key.current?'একই রিফান্ড রিট্রাই করুন':'রিফান্ড রেকর্ড করুন'}
          </button>
        </footer>
      </form>
    </section>
  </div>;
}

/** A01 terminal FULL_RETURN: never claims item-wise partial adjustment support. */
export function TrackedReturnDialog({open,shopId,detail,active,role,onClose,onRecorded,onUnavailable}:{
  open:boolean;shopId:string;detail:TrackedOrderDetailResponse;active:boolean;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(record:TrackedReturnRecord)=>void;onUnavailable?:()=>void;
}){
  const [reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [method,setMethod]=useState<RefundView['method']>('CASH');
  const [inspected,setInspected]=useState<Record<string,boolean>>({});
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [error,setError]=useState(''),[record,setRecord]=useState<TrackedReturnRecord|null>(null);
  const attempt=useRef<{key:string;body:TrackedReturnInput}|null>(null),sending=useRef(false);
  const locked=busy||Boolean(attempt.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{if(open){setReason('');setReference('');setMethod('CASH');setConfirmed(false);setInspected({});
    setError('');setBlocked(false);setRecord(null);attempt.current=null;}},[open,detail.order.invoiceId]);
  useEffect(()=>{if(record)dialog.current?.querySelector<HTMLElement>('[role="status"]')?.focus();},[record]);
  if(!open||role!=='OWNER')return null;
  const available=trackedReturnAvailability(detail,role,active);
  const availability=blocked?{enabled:false,mode:null,reason:
    'সার্ভারে এই রিটার্নটি এখন করা যাচ্ছে না বা অর্ডারের অবস্থা বদলেছে। মেমোটি আবার খুলে যাচাই করুন; প্রয়োজনে সহায়তায় যোগাযোগ করুন।'}:available;
  const order=detail.order,paid=order.receivedMinor;
  const receivedItems=order.lineItems.filter(l=>(trackedQuantityMilli(l.deliveredQuantity)??0n)>0n);
  const allInspected=receivedItems.every(l=>inspected[l.id]===true);
  const releasable=order.lineItems.reduce((sum,l)=>
    sum+BigInt(Number.isSafeInteger(l.reservedPieces)&&l.reservedPieces>=0?l.reservedPieces:0),0n);
  const canConfirm=availability.enabled&&Boolean(availability.mode)&&confirmed&&reason.trim().length>=8&&allInspected;
  const fullReturn=availability.mode==='FULL_RETURN';
  async function submit(event:FormEvent){
    event.preventDefault();
    if(sending.current||record||(!attempt.current&&!canConfirm))return;
    if(!attempt.current){
      const base={confirmed:true as const,reason:reason.trim(),
        expectedCreditMinor:order.totalMinor,refundAmountMinor:paid};
      const body:TrackedReturnInput=fullReturn?{
        ...base,scope:'FULL_RETURN',...(paid>0?{method}:{}),
        ...(paid>0&&reference.trim()?{reference:reference.trim()}:{}),
        receivedItems:receivedItems.map(l=>({invoiceLineId:l.id,quantity:l.deliveredQuantity,inspected:true as const}))
      }:{
        ...base,scope:'FULL_UNDELIVERED',method,
        ...(reference.trim()?{reference:reference.trim()}:{})
      };
      attempt.current={key:newOrderKey(),body};
    }
    const pending=attempt.current;sending.current=true;setBusy(true);setError('');
    try{
      const result=await returnTrackedOrder(shopId,order.invoiceId,pending.body,pending.key);
      attempt.current=null;setRecord(result);onRecorded(result);
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408){
        attempt.current=null;
        // The old detail is no longer authoritative; never submit a new key against it.
        setBlocked(true);onUnavailable?.();
      }
      setError((e instanceof Error?e.message:'রিটার্ন রেকর্ড হয়নি')+(attempt.current?
        ' — ফল অনিশ্চিত। ফর্ম বদলাবেন না বা বন্ধ করবেন না; একই কী দিয়ে অনুরোধটি রিট্রাই করুন।':
        ' — মেমো আবার খুলে বর্তমান হিসাব যাচাই করুন; নতুন রিটার্ন করবেন না।'));
    }finally{sending.current=false;setBusy(false);}
  }
  const refunded=record?.refundAmountMinor??paid;
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked)onClose();}}>
    <section ref={dialog} tabIndex={-1} className="retail-refund-dialog" role="dialog" aria-modal="true" aria-labelledby="tracked-return-title">
      <header className="retail-refund-head"><h2 id="tracked-return-title">রিফান্ড / পুরো মেমো রিটার্ন</h2>
        <button type="button" aria-label="বন্ধ করুন" disabled={locked} onClick={onClose}>×</button></header>
      <div className="retail-refund-invoice"><span>মেমো #{order.invoiceNumber}</span><strong>{money(order.totalMinor)}</strong></div>
      {record?<div className="tracked-return-success" role="status" tabIndex={0}>
        <h3>পুরো মেমো রিটার্ন রেকর্ড হয়েছে{record.replayed?' · একই অনুরোধের ফল':''}</h3>
        <p>রিটার্ন: {record.returnId}{record.refundId?' · রিফান্ড: '+record.refundId:''}<br/>রেকর্ডের সময়: {record.recordedAt}</p>
        <p>Credit সমন্বয় {money(record.creditMinor)} · {refunded>0?'ম্যানুয়াল টাকা ফেরতের রেকর্ড '+money(refunded):'কোনো টাকা ফেরত নেই'} · বর্তমান বাকি {money(record.dueMinor)}</p>
        <p>রিজার্ভ মুক্ত {formatReturnStockCounts((record.scope==='PARTIAL_ITEMS'?[]:record.releasedByProduct).map(p=>({baseUnits:p.pieces,unitCode:order.lineItems.find(l=>l.productId===p.productId)?.unitCode})))} · যাচাই করে স্টকে ফেরত {formatReturnStockCounts(record.scope==='PARTIAL_ITEMS'?[]:record.scope==='FULL_RETURN'?record.restockedByProduct.map(p=>({baseUnits:p.pieces,unitCode:order.lineItems.find(l=>l.productId===p.productId)?.unitCode})):[])}।</p>
        <p>কারণ: {reason.trim()}</p>
        {record.method&&<p>মাধ্যম: {record.method}{record.reference?' · রেফারেন্স: '+record.reference:''}। এটি ম্যানুয়াল রেকর্ড, স্বয়ংক্রিয় প্রদানকারী রিভার্সাল নয়।</p>}
        <footer className="retail-refund-actions"><button type="button" data-autofocus onClick={onClose}>ফিরে যান</button></footer>
      </div>:<form onSubmit={submit}>
        <p className="retail-refund-notice">
          পুরো মেমো রিটার্ন হবে; <strong>একটি পণ্য রেখে বাকিটা ফেরত দেওয়া (item-wise partial return) এখন সমর্থিত নয়।</strong>
          টাকা ফেরত শুধু ম্যানুয়াল রেকর্ড; ব্যাংক/মোবাইলে স্বয়ংক্রিয় রিভার্সাল হবে না।
        </p>
        <dl className="tracked-return-impact" aria-label="রিটার্নের আর্থিক ও স্টক প্রভাব">
          <div><dt>মূল মেমোর মোট</dt><dd>{money(order.totalMinor)}</dd></div>
          <div><dt>প্রকৃত আদায় / সর্বোচ্চ ফেরত</dt><dd>{money(paid)}</dd></div>
          <div><dt>এখন পুরো টাকা ফেরতের রেকর্ড</dt><dd>{availability.enabled?money(paid):'যাচাই হয়নি'}</dd></div>
          <div><dt>Credit সমন্বয় (টাকা ফেরত নয়)</dt><dd>{availability.enabled?money(order.totalMinor):'যাচাই হয়নি'}</dd></div>
          <div><dt>বাকি এখন → পরে</dt><dd>{money(order.dueMinor)} → {availability.enabled?'৳0.00':'যাচাই হয়নি'}</dd></div>
          <div><dt>অবশিষ্ট রিজার্ভ মুক্ত</dt><dd>{releasable>0n?formatReturnStockCounts(order.lineItems.map(l=>({baseUnits:l.reservedPieces,unitCode:l.unitCode})))+' (শারীরিক স্টক বাড়বে না)':'কোনো রিজার্ভ নেই'}</dd></div>
          <div><dt>হাতে ফেরত নিয়ে যাচাই করতে হবে</dt><dd>{receivedItems.length}টি পণ্যের লাইন</dd></div>
        </dl>
        {receivedItems.length>0&&<fieldset className="tracked-return-inspection" disabled={locked||!availability.enabled}>
          <legend>ফেরত পণ্য গ্রহণ ও পরীক্ষা (প্রতিটি বাধ্যতামূলক)</legend>
          {receivedItems.map(l=><label className="retail-refund-check" key={l.id}>
            <input type="checkbox" checked={Boolean(inspected[l.id])} onChange={e=>{setInspected(prev=>({...prev,[l.id]:e.target.checked}));setConfirmed(false);}}/>
            {l.description} — ডেলিভারি করা {l.deliveredQuantity} ইউনিট সম্পূর্ণ ফেরত পেয়েছি ও পরীক্ষা করেছি
          </label>)}
          <p className="retail-refund-hint">শুধু মূল স্টক-ট্র্যাককৃত বিক্রির যাচাইকৃত পরিমাণ পণ্যের নিজস্ব এককে স্টকে যোগ হবে; সঠিক স্টক হিসাব সার্ভারের স্টক হিস্টরিতে দেখাবে। শুধু রিজার্ভ থাকা পণ্যকে ফেরত স্টক ধরবে না।</p>
        </fieldset>}
        {!availability.enabled&&<p role="alert">{availability.reason}</p>}
        {paid>0&&<label>টাকা ফেরতের মাধ্যম<select disabled={locked||!availability.enabled} value={method} onChange={e=>{setMethod(e.target.value as RefundView['method']);setConfirmed(false);}}>
          <option value="CASH">নগদ ফেরত</option><option value="MANUAL_MOBILE">ম্যানুয়াল মোবাইল রিটার্ন</option><option value="MANUAL_BANK">ম্যানুয়াল ব্যাংক রিটার্ন</option></select></label>}
        <label>রিটার্নের কারণ *<textarea data-autofocus required minLength={8} maxLength={300} rows={2} disabled={locked||!availability.enabled}
          value={reason} onChange={e=>setReason(e.target.value)}/></label>
        {paid>0&&<label>টাকা ফেরতের রেফারেন্স (ঐচ্ছিক)<input maxLength={120} disabled={locked||!availability.enabled} value={reference} onChange={e=>setReference(e.target.value)}/></label>}
        <label className="retail-refund-check"><input type="checkbox" disabled={locked||!availability.enabled||!allInspected}
          checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          {paid>0?'আমি '+money(paid)+' প্রকৃত টাকা ফেরত দিয়েছি; ': 'কোনো টাকা ফেরত নেই; '}
          পুরো বিলের credit, বাকি শূন্য, রিজার্ভ মুক্ত ও পরীক্ষা করা পণ্যের স্টক ফেরত বুঝে নিশ্চিত করছি।
        </label>
        {error&&<p className="retail-refund-error" role="alert">{error}</p>}
        <footer className="retail-refund-actions"><button type="button" disabled={locked} onClick={onClose}>বাতিল</button>
          <button type="submit" disabled={busy||(!attempt.current&&!canConfirm)}>
            {busy?'রেকর্ড হচ্ছে…':attempt.current?'একই রিটার্ন রিট্রাই করুন':'পুরো মেমো রিটার্ন রেকর্ড করুন'}</button></footer>
      </form>}
    </section>
  </div>;
}

export function RefundPolicySettings({shopId}:{shopId:string}){
  const [enabled,setEnabled]=useState(false);
  const [reason,setReason]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    let alive=true;
    api<{cashierRefundsEnabled:boolean}>(`/api/shops/${shopId}/refund-policy`)
      .then(x=>{if(alive){setEnabled(x.cashierRefundsEnabled);setMessage('');}})
      .catch(()=>{if(alive)setMessage('রিফান্ড সেটিং লোড করা যায়নি');})
      .finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[shopId]);
  async function save(event:FormEvent){
    event.preventDefault();setSaving(true);setMessage('');
    try{
      const x=await api<{cashierRefundsEnabled:boolean}>(`/api/shops/${shopId}/refund-policy`,{
        method:'PUT',body:JSON.stringify({cashierRefundsEnabled:enabled,reason:reason.trim()})});
      setEnabled(x.cashierRefundsEnabled);setReason('');setMessage('অনুমতি আপডেট হয়েছে');
    }catch(e){setMessage(e instanceof Error?e.message:'সেভ করা যায়নি');}
    finally{setSaving(false);}
  }
  return <form className="retail-refund-policy" onSubmit={save}>
    <h3>ক্যাশিয়ার রিফান্ড অনুমতি</h3>
    <label className="retail-refund-check">
      <input type="checkbox" checked={enabled} disabled={loading||saving}
        onChange={e=>setEnabled(e.target.checked)}/>
      ক্যাশিয়ারকে নিজের আজকের বিল রিফান্ডের অনুমতি দিন
    </label>
    <label>পরিবর্তনের কারণ
      <input required minLength={4} maxLength={300} value={reason}
        onChange={e=>setReason(e.target.value)} disabled={loading||saving}/>
    </label>
    <button type="submit" disabled={loading||saving||reason.trim().length<4}>সেভ করুন</button>
    {message&&<p role="status">{message}</p>}
  </form>;
}
