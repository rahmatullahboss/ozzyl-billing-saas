import React,{useEffect,useState} from 'react';
import {CheckCircle2,Plus,Search,UserRound} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {createCustomer,editCustomer,emptyCustomer,findCustomers,fromCustomer,loadCustomer,validCustomer,
  type Customer,type CustomerDetail,type CustomerDraft} from './customer-api.js';
import './customer-management.css';
import {CustomerIntelligencePanel} from './CustomerIntelligencePanel.js';
import {MarketingConsentPanel} from './MarketingConsentPanel.js';
import {marketingConsentTransport} from './MarketingConsentApi.js';

export function CustomerManagement({shopId,owner,onStartBill}:{shopId:string;owner:boolean;onStartBill?:(customer:Customer)=>void}){
  const [q,setQ]=useState('');
  const [page,setPage]=useState(1);
  const [list,setList]=useState<Customer[]>([]);
  const [total,setTotal]=useState(0);
  const [draft,setDraft]=useState<CustomerDraft>(emptyCustomer);
  const [editing,setEditing]=useState<string|null>(null);
  const [detail,setDetail]=useState<CustomerDetail|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;
    void findCustomers(shopId,q,page).then(r=>{if(active){setList(r.customers);setTotal(r.total);}})
      .catch(e=>{if(active)setError((e as Error).message);});
    return ()=>{active=false;};
  },[shopId,q,page,revision]);
  async function openDetail(id:string){
    if(!owner)return;
    setError('');
    try{setDetail(await loadCustomer(shopId,id));}
    catch(e){setError((e as Error).message);}
  }
  async function save(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    if(!validCustomer(draft)){setError('গ্রাহকের সঠিক নাম ও ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।');return;}
    setBusy(true);setError('');setNotice('');
    try{
      if(editing){
        await editCustomer(shopId,editing,{name:draft.name,phone:draft.phone,address:draft.address||null});
        setNotice('গ্রাহকের তথ্য সংশোধন হয়েছে');
        if(detail?.customer.id===editing)await openDetail(editing);
      }else{
        await createCustomer(shopId,{name:draft.name,phone:draft.phone,address:draft.address});
        setNotice('নতুন গ্রাহক সেভ হয়েছে');
      }
      setDraft(emptyCustomer());setEditing(null);setRevision(x=>x+1);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function restore(customer:Customer){
    if(!owner)return;
    try{await editCustomer(shopId,customer.id,{active:true});setRevision(x=>x+1);setDetail(null);setNotice('গ্রাহক আবার সক্রিয় হয়েছে');}
    catch(e){setError((e as Error).message);}
  }
  async function archive(customer:Customer){
    if(!owner||!window.confirm(customer.name+'-কে নিষ্ক্রিয় করবেন? পুরোনো বিল ও বাকি হিসাব থাকবে।'))return;
    try{await editCustomer(shopId,customer.id,{active:false});setRevision(x=>x+1);setDetail(null);setNotice('গ্রাহক নিষ্ক্রিয় হয়েছে');}
    catch(e){setError((e as Error).message);}
  }
  return <section className="customer-management">
    <div className="heading"><div><div className="eyebrow">CUSTOMERS</div><h1>গ্রাহক ব্যবস্থাপনা</h1>
      <p>গ্রাহকের পরিচয়, ঠিকানা, ক্রয়ের ইতিহাস ও বাকি হিসাব একই জায়গায়।</p></div></div>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success"><CheckCircle2 size={15}/>{notice}</p>}
    <div className="customer-module-layout">
      <div className="panel customer-list-panel">
        <label className="customer-search"><Search size={17}/><input placeholder="নাম বা মোবাইল দিয়ে খুঁজুন"
          aria-label="গ্রাহক খুঁজুন" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/></label>
        <small>মোট {total} জন গ্রাহক</small>
        <div className="customer-directory-list">
          {list.map(c=><div className="customer-directory-row" key={c.id}>
            <div className="customer-avatar"><UserRound size={17}/></div>
            <button type="button" className="customer-row-info" disabled={!owner} onClick={()=>void openDetail(c.id)}>
              <strong>{c.name} {!c.active&&<small>(নিষ্ক্রিয়)</small>}</strong>
              <small>{c.phone}{c.address?' · '+c.address:''}</small></button>
            {owner&&<button type="button" className="secondary customer-edit" onClick={()=>{
              setEditing(c.id);setDraft(fromCustomer(c));}}>এডিট</button>}
          </div>)}
          {!list.length&&<div className="nothing">কোনো গ্রাহক নেই</div>}
        </div>
        <div className="customer-pagination">
          <button className="secondary" type="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>আগের</button>
          <span>পৃষ্ঠা {page}</span>
          <button className="secondary" type="button" disabled={page*25>=total} onClick={()=>setPage(p=>p+1)}>পরের</button>
        </div>
      </div>
      <div className="customer-side">
        <form className="panel customer-editor" onSubmit={save}>
          <h2><Plus size={18}/>{editing?'গ্রাহক সংশোধন':'নতুন গ্রাহক'}</h2>
          <label>নাম *<input required value={draft.name} maxLength={120} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <label>মোবাইল নম্বর *<input required type="tel" inputMode="tel" value={draft.phone} maxLength={22}
            placeholder="01XXXXXXXXX" onChange={e=>setDraft({...draft,phone:e.target.value})}/></label>
          <label>ঠিকানা (ঐচ্ছিক)<textarea rows={2} maxLength={260} value={draft.address}
            onChange={e=>setDraft({...draft,address:e.target.value})}/></label>
          <div className="customer-form-buttons"><button className="primary" disabled={busy}>{busy?'সেভ হচ্ছে…':'সেভ করুন'}</button>
            {editing&&<button className="secondary" type="button" onClick={()=>{setEditing(null);setDraft(emptyCustomer());}}>বাতিল</button>}</div>
        </form>
        {owner&&detail&&<div className="panel customer-statement">
          <div className="customer-detail-title"><h2>{detail.customer.name}</h2>
            <button type="button" className="secondary" onClick={()=>setDetail(null)}>বন্ধ</button></div>
          <p>{detail.customer.phone}{detail.customer.address?' · '+detail.customer.address:''}</p>
          <p className="customer-last-order">শেষ কেনাকাটা: {detail.invoices.length?new Date(Math.max(...detail.invoices.map(i=>new Date(i.issuedAt).getTime()))).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'}):'এখনো কোনো বিল নেই'}</p>
          <div className="customer-summary">
            <span>মোট ইস্যু (বাতিল ছাড়া)<strong>{formatBDT(detail.summary.grossIssuedMinor)}</strong></span>
            <span>চলতি বিক্রি (পূর্ণ ফেরত বাদে)<strong>{formatBDT(detail.summary.adjustedActiveSalesMinor)}</strong></span>
            <span>মোট টাকা আদায়ের রেকর্ড<strong>{formatBDT(detail.summary.collectedEventMinor)}</strong></span>
            <span>রিফান্ডের রেকর্ড<strong>{formatBDT(detail.summary.refundedRecordedMinor)}</strong></span>
            <span>বর্তমান বাকি<strong>{formatBDT(detail.summary.dueMinor)}</strong></span>
            <span>ক্রেডিট সমন্বয় (নগদ নয়)<strong>{formatBDT(detail.summary.creditAdjustmentMinor)}</strong></span>
          </div>
          <small>আদায় − রিফান্ডের রেকর্ড: {formatBDT(detail.summary.recordedNetFlowMinor)}। ব্যাংক/মোবাইলের প্রকৃত সেটেলমেন্ট নিশ্চিত নয়।</small>
          <h3>বিলের ইতিহাস ({detail.summary.invoiceCount})</h3>
          {detail.invoices.map(i=><div key={i.id} className="customer-history-row">
            <span>#{i.number} <small>{new Date(i.issuedAt).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'})}</small>{i.trackedOrder&&<small> · বাকি/ডেলিভারি মেমো</small>}</span>
            <span>{formatBDT(i.totalMinor)}
              <small>{i.status==='VOIDED'?'বাতিল · বাকি নেই':
                i.status==='REFUNDED'?'ফেরত/সমন্বয় · বাকি নেই':'বাকি '+formatBDT(i.dueMinor)}</small>
              {i.refundedMinor>0&&<small>ফেরতের রেকর্ড {formatBDT(i.refundedMinor)}</small>}
              {i.creditAdjustedMinor>0&&<small>ক্রেডিট সমন্বয় {formatBDT(i.creditAdjustedMinor)}</small>}
            </span>
          </div>)}
          {!detail.invoices.length&&<p>এখনো কোনো যুক্ত বিল নেই।</p>}
          <h3>টাকা আদায়, রিফান্ড ও ক্রেডিটের ইতিহাস</h3>
          {(detail.events??[]).map(e=><div key={e.kind+e.id} className="customer-history-row">
            <span><b>#{e.invoiceNumber}</b><small>{e.day} · {e.kind==='COLLECTION'?'টাকা আদায়':e.kind==='REFUND_RECORDED'?'রিফান্ড রেকর্ড':'ক্রেডিট সমন্বয় (নগদ নয়)'}</small></span>
            <span>{formatBDT(e.amountMinor)}<small>{e.method??(e.nonCash?'বকেয়া সমন্বয়':'—')}{e.recordedOnly?' · স্বয়ংক্রিয় ব্যাংক ফেরত নয়':''}</small>{e.reason&&<small title={e.reason}>{e.reason}</small>}</span>
          </div>)}
          {!(detail.events??[]).length&&<p>এখনো কোনো টাকা আদায়, রিফান্ড বা ক্রেডিট ইভেন্ট নেই।</p>}
          {detail.eventsTruncated&&<small>সর্বশেষ ১০০টি ইভেন্ট দেখানো হয়েছে।</small>}
          {detail.invoices.length===detail.historyLimit&&<small>সাম্প্রতিক ১০০টি বিল দেখানো হয়েছে।</small>}
          <MarketingConsentPanel key={shopId+'-'+detail.customer.id} shopId={shopId}
            customerId={detail.customer.id} owner={owner} transport={marketingConsentTransport}/>
          {detail.customer.active&&onStartBill&&<button className="primary customer-start-bill" type="button" onClick={()=>onStartBill(detail.customer)}>এই গ্রাহকের নতুন বিল</button>}
          {detail.customer.active?<button className="secondary customer-archive" type="button"
            onClick={()=>void archive(detail.customer)}>গ্রাহক নিষ্ক্রিয় করুন</button>:
            <button className="secondary customer-archive" type="button"
              onClick={()=>void restore(detail.customer)}>আবার সক্রিয় করুন</button>}
        </div>}
      </div>
    </div>
    {owner&&<CustomerIntelligencePanel shopId={shopId} owner={owner} revision={revision}/>}
  </section>;
}
