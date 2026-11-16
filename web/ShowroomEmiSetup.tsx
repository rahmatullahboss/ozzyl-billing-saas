import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,CheckCircle2,RefreshCw} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {newOrderKey,OrderRequestError} from './order-delivery-api.js';
import {createEmi,previewEmi,validateEmiTerms,
  type EmiDetail,type EmiPreview,type EmiTerms} from './showroom-emi-api.js';
import {useLanguage} from './i18n.js';
import './showroom-emi.css';

export function ShowroomEmiTermsFields({value,onChange,disabled=false}:{
  value:EmiTerms;onChange:(value:EmiTerms)=>void;disabled?:boolean
}){
  const {language}=useLanguage();
  const tr=(bn:string,en:string)=>language==='bn'?bn:en;
  return <div className="emi-terms">
    <label>{tr('কিস্তির সংখ্যা','Installments')}
      <input type="number" min={1} max={60} step={1} required disabled={disabled}
        value={value.installmentCount} onChange={e=>onChange({...value,installmentCount:Number(e.target.value)})}/></label>
    <label>{tr('পরিশোধের সময়সূচি','Frequency')}
      <select value={value.frequency} disabled={disabled}
        onChange={e=>onChange({...value,frequency:e.target.value as EmiTerms['frequency']})}>
        <option value="MONTHLY">{tr('প্রতি মাসে','Monthly')}</option>
        <option value="WEEKLY">{tr('প্রতি সপ্তাহে','Weekly')}</option>
      </select></label>
    <label>{tr('প্রথম কিস্তির তারিখ','First due date')}
      <input type="date" required disabled={disabled} value={value.firstDueOn}
        onChange={e=>onChange({...value,firstDueOn:e.target.value})}/></label>
  </div>;
}

/** Stage two begins only after canonical tracked checkout confirms the invoice.
 * Preview is server-sourced and read-only; the confirm button creates EMI terms,
 * NOT a second sale/payment or an extra downpayment.
 */
export function ShowroomEmiSetup({shopId,invoiceId,initialTerms,onCreated}:{
  shopId:string;invoiceId:string;initialTerms:EmiTerms;onCreated?:(detail:EmiDetail)=>void
}){
  const {language}=useLanguage();
  const tr=(bn:string,en:string)=>language==='bn'?bn:en;
  const [terms,setTerms]=useState(initialTerms);
  const [preview,setPreview]=useState<EmiPreview|null>(null);
  const [previewTerms,setPreviewTerms]=useState('');
  const [created,setCreated]=useState<EmiDetail|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const attempt=useRef<{key:string;terms:EmiTerms}|null>(null);
  const activeTerms=JSON.stringify(terms);
  useEffect(()=>{
    setTerms(initialTerms);setPreview(null);setPreviewTerms('');setCreated(null);setError('');attempt.current=null;
  },[shopId,invoiceId]);
  async function showPreview(){
    if(busy)return;
    if(validateEmiTerms(terms)){setError(tr('কিস্তির সংখ্যা ও তারিখ যাচাই করুন।','Check the count and first date.'));return;}
    setBusy(true);setError('');setPreview(null);setPreviewTerms('');
    try{
      const result=await previewEmi(shopId,invoiceId,terms);
      setPreview(result);setPreviewTerms(JSON.stringify(terms));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function save(){
    if(busy||created||!preview||previewTerms!==activeTerms)return;
    if(!attempt.current)attempt.current={key:newOrderKey(),terms:{...terms}};
    setBusy(true);setError('');
    try{
      const result=await createEmi(shopId,invoiceId,attempt.current.terms,attempt.current.key);
      attempt.current=null;setCreated(result);onCreated?.(result);
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500){
        attempt.current=null;setPreview(null);
        setError(tr('পরিকল্পনা পরিবর্তিত হতে পারে। নতুন তথ্য নিয়ে আবার প্রিভিউ করুন। ',
          'The invoice may have changed. Refresh the preview. ')+(e as Error).message);
      }else setError((e as Error).message+tr(' একই কী দিয়ে পুনরায় চেষ্টা করুন।',' Retry safely with the same request.'));
    }finally{setBusy(false);}
  }
  return <section className="emi-setup" aria-label={tr('কিস্তি পরিকল্পনা','Installment setup')}>
    <h3><CalendarDays size={18}/>{tr('কিস্তি পরিকল্পনা','Installment plan')}</h3>
    {created?<div role="status" className="alert success"><CheckCircle2 size={17}/>
      {tr('কিস্তি পরিকল্পনা সেভ হয়েছে।','Installment plan saved.')} · {created.planId.slice(0,8)}
    </div>:<>
      <p className="emi-muted">{tr(
        'বিলটি আগে সার্ভারে সেভ হয়েছে। অগ্রিম টাকা মূল বিলেই রেকর্ড হয়েছে; এখানে আর কোনো টাকা কাটা হবে না।',
        'The invoice is saved. Its down payment is already recorded on the invoice; no money is posted here.')}</p>
      <ShowroomEmiTermsFields value={terms} onChange={next=>{setTerms(next);setPreview(null);setPreviewTerms('');}} disabled={busy||!!attempt.current}/>
      {error&&<p role="alert" className="alert error">{error}</p>}
      <button type="button" className="secondary" disabled={busy||!!attempt.current} onClick={()=>void showPreview()}>
        <RefreshCw size={16}/>{tr('সার্ভার থেকে শিডিউল দেখুন','Preview server schedule')}</button>
      {preview&&previewTerms===activeTerms&&<div className="emi-preview">
        <div className="emi-total"><span>{tr('বিলের মোট','Invoice total')} <b>{formatBDT(preview.finances.invoiceTotalMinor)}</b></span>
          <span>{tr('আগে আদায়','Already collected')} <b>{formatBDT(preview.finances.invoicePaidMinor)}</b></span>
          <span>{tr('কিস্তির টাকা','Scheduled principal')} <b>{formatBDT(preview.schedule.financedMinor)}</b></span></div>
        <div className="emi-installment-list">
          {preview.schedule.installments.map(line=><div key={line.installmentNo}>
            <span>#{line.installmentNo} · {line.dueOn}</span><strong>{formatBDT(line.dueMinor)}</strong></div>)}
        </div>
        <button className="primary" type="button" disabled={busy} onClick={()=>void save()}>
          {tr('নিশ্চিত করুন ও EMI সেভ করুন','Confirm & save EMI')}</button>
      </div>}
    </>}
  </section>;
}
