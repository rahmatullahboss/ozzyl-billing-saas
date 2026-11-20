import React,{useEffect,useState} from 'react';
import {HandCoins} from 'lucide-react';
import {formatBDT} from '../../src/money.js';
import {useLanguage} from '../i18n.js';
type RefundRow={
  refundRecordId:string;invoiceId:string;invoiceNo:string;amountMinor:string;
  method:string;recordedAt:string;payoutId:string|null;paidShiftId:string|null;
  paidAt:string|null;recordedOnly:true;cashPhysicallyDisbursed:boolean
};
export type CashPayoutDraft={refundRecordId:string;amountMinor:string;reason:string;reference:string|null;confirmed:true};
async function api<T>(path:string,init?:RequestInit):Promise<T>{
  const r=await fetch('/api'+path,{...init,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(init?.headers||{})}});
  const data=await r.json().catch(()=>({message:'সার্ভার থেকে উত্তর পাওয়া যায়নি'}));
  if(!r.ok)throw Object.assign(new Error(data.message||'কাজটি ব্যর্থ হয়েছে'),{status:r.status});
  return data as T;
}
export default function CashRefundPayout({shopId,shiftId,active,onSubmitPayout}:{
  shopId:string;shiftId:string;active:boolean;onSubmitPayout:(draft:CashPayoutDraft)=>void
}){
  const {t,number}=useLanguage();
  const [refunds,setRefunds]=useState<RefundRow[]>([]);
  const [selected,setSelected]=useState('');
  const [reason,setReason]=useState('');
  const [reference,setReference]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState('');
  const base='/shops/'+shopId;
  async function reload(){
    const result=await api<{refunds:RefundRow[]}>(base+'/cash-refunds/physical-status');
    setRefunds(result.refunds);
  }
  useEffect(()=>{
    setRefunds([]);setSelected('');setConfirmed(false);setReason('');setReference('');setError('');
    void reload().catch(e=>setError((e as Error).message));
  },[shopId,shiftId]);
  const eligible=refunds.filter(r=>r.method==='CASH'&&!r.cashPhysicallyDisbursed);
  const row=eligible.find(r=>r.refundRecordId===selected);
  function submit(e:React.FormEvent){
    e.preventDefault();setError('');
    if(!active)return;
    if(!row){setError(t('cashRefund.needRecord'));return;}
    if(!confirmed){setError(t('cashRefund.needConfirm'));return;}
    onSubmitPayout({refundRecordId:row.refundRecordId,amountMinor:row.amountMinor,
      reason:reason.trim(),reference:reference.trim()||null,confirmed:true});
  }
  return <form className="cash-shift-form" onSubmit={e=>void submit(e)}>
    <h3><HandCoins size={17}/>{t('cashRefund.title')}</h3>
    <small>{t('cashRefund.policy')}</small>
    {error&&<p role="alert" className="alert error">{error}</p>}
    <label>{t('cashRefund.record')}
      <select aria-label="Physical Cash Refund Source" required value={selected}
        disabled={!active} onChange={e=>setSelected(e.target.value)}>
        <option value="">{t('cashRefund.choose')}</option>
        {eligible.map(r=><option key={r.refundRecordId} value={r.refundRecordId}>
          {r.invoiceNo} — {formatBDT(Number(r.amountMinor))} ({t('cashRefund.recordOnly')})
        </option>)}
      </select>
    </label>
    {row&&<p>{t('cashRefund.record')}: {formatBDT(Number(row.amountMinor))} · {t('purchase.cash')} · {t('cashRefund.notPaid')}</p>}
    <label>{t('cashRefund.reason')}
      <input aria-label="Physical Refund Reason" required minLength={5} maxLength={300}
        disabled={!active} value={reason}
        onChange={e=>setReason(e.target.value)}/></label>
    <label>{t('cashRefund.reference')}
      <input aria-label="Physical Refund Reference" maxLength={120}
        disabled={!active} value={reference}
        onChange={e=>setReference(e.target.value)}/></label>
    <label><input aria-label="Confirm Physical Cash Handout" type="checkbox"
      required checked={confirmed} disabled={!active}
      onChange={e=>setConfirmed(e.target.checked)}/>
      {t('cashRefund.confirm')}</label>
    <button className="secondary" disabled={!active||!row}>
      <HandCoins size={16}/>{t('cashRefund.button')}
    </button>
    {!eligible.length&&<small>{t('cashRefund.none')}</small>}
    <button type="button" className="secondary" disabled={!active} onClick={()=>void reload().catch(e=>setError((e as Error).message))}>{t('cashRefund.refresh')}</button>
    <small>{t('cashRefund.confirmed')}: {number(refunds.filter(r=>r.cashPhysicallyDisbursed).length)} · {t('cashRefund.pending')}: {number(eligible.length)}</small>
  </form>;
}
