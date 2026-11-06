import {useEffect,useRef,useState,type FormEvent} from 'react';
import './refund-dialog.css';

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
const money=(minor:number)=>'৳'+(minor/100).toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:2});
const head={'content-type':'application/json','x-ozzyl-client':'1'};
async function api<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{...init,credentials:'same-origin',
    headers:{...head,...init?.headers},cache:'no-store'});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(typeof body.message==='string'?body.message:'অনুরোধটি সম্পন্ন হয়নি');
  return body as T;
}

export function RefundDialog({open,shopId,invoiceId,invoiceNumber,status,totalMinor,role,onClose,onRecorded}:RefundDialogProps){
  const [reason,setReason]=useState('');
  const [reference,setReference]=useState('');
  const [method,setMethod]=useState<RefundView['method']>('CASH');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const key=useRef<string|null>(null);
  useEffect(()=>{if(open){setReason('');setReference('');setMethod('CASH');
    setConfirmed(false);setError('');key.current=null;}},[open,invoiceId]);
  if(!open)return null;
  const eligible=status==='POSTED'&&Number.isSafeInteger(totalMinor)&&totalMinor>0;
  function resetKey(){key.current=null;setError('');}
  async function submit(event:FormEvent){
    event.preventDefault();
    if(!eligible||reason.trim().length<4||!confirmed||busy)return;
    if(!key.current)key.current=crypto.randomUUID();
    setBusy(true);setError('');
    try{
      const result=await api<RefundView>(`/api/shops/${shopId}/bills/${invoiceId}/refund`,{
        method:'POST',headers:{'idempotency-key':key.current},
        body:JSON.stringify({confirmed:true,reason:reason.trim(),method,
          expectedAmountMinor:totalMinor,...(reference.trim()?{reference:reference.trim()}:{})})
      });
      onRecorded(result);
    }catch(e){setError(e instanceof Error?e.message:'রিফান্ড রেকর্ড করা যায়নি');}
    finally{setBusy(false);}
  }
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}>
    <section className="retail-refund-dialog" role="dialog" aria-modal="true" aria-labelledby="retail-refund-title">
      <header className="retail-refund-head">
        <h2 id="retail-refund-title">পূর্ণ বিক্রির রিফান্ড রেকর্ড</h2>
        <button type="button" onClick={onClose} disabled={busy} aria-label="বন্ধ করুন">×</button>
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
          <select value={method} onChange={e=>{setMethod(e.target.value as RefundView['method']);resetKey();}} disabled={busy}>
            <option value="CASH">নগদ ফেরত</option>
            <option value="MANUAL_MOBILE">ম্যানুয়াল মোবাইল রিটার্ন</option>
            <option value="MANUAL_BANK">ম্যানুয়াল ব্যাংক রিটার্ন</option>
          </select>
        </label>
        <label>রিফান্ডের কারণ <span aria-hidden="true">*</span>
          <textarea minLength={4} maxLength={300} rows={2} required value={reason}
            onChange={e=>{setReason(e.target.value);resetKey();}} disabled={busy}
            placeholder="রিফান্ড দেওয়ার কারণ লিখুন"/>
        </label>
        <label>রেফারেন্স (ঐচ্ছিক)
          <input value={reference} maxLength={120} disabled={busy}
            onChange={e=>{setReference(e.target.value);resetKey();}}
            placeholder="রসিদ / লেনদেন রেফারেন্স"/>
        </label>
        <label className="retail-refund-check">
          <input type="checkbox" checked={confirmed} disabled={busy}
            onChange={e=>setConfirmed(e.target.checked)}/>
          আমি নিশ্চিত করছি {money(totalMinor)} সম্পূর্ণ টাকা ফেরত দেওয়া হয়েছে।
        </label>
        {role==='CASHIER'&&<p className="retail-refund-hint">ক্যাশিয়ার কেবল মালিকের অনুমতিতে আজকের নিজের বিল রিফান্ড করতে পারবেন।</p>}
        {!eligible&&<p role="alert">এই বিলটি পূর্ণ রিফান্ডের উপযুক্ত নয়।</p>}
        {error&&<p className="retail-refund-error" role="alert">{error}</p>}
        <footer className="retail-refund-actions">
          <button type="button" onClick={onClose} disabled={busy}>বাতিল</button>
          <button type="submit" disabled={busy||!eligible||!confirmed||reason.trim().length<4}>
            {busy?'রেকর্ড হচ্ছে…':'রিফান্ড রেকর্ড করুন'}
          </button>
        </footer>
      </form>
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
