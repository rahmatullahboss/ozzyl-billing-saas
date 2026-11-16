import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,Printer,RefreshCw,Search,Wallet} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import type {OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {getSavedOrderPaper,getTrackedOrder,dhakaDate,newOrderKey,
  OrderRequestError,type TrackedOrderDetailResponse} from './order-delivery-api.js';
import {TrackedOrderPrint} from './TrackedOrderPrint.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import {fetchEmiDetail,fetchInvoiceEmi,fetchEmiHistory,fetchEmiList,fetchEmiReport,collectEmi,rescheduleEmi,validateEmiTerms,
  validateCollectionMinor,type EmiDetail,type EmiHistory,type EmiReport,type EmiTerms} from './showroom-emi-api.js';
import {ShowroomEmiTermsFields} from './ShowroomEmiSetup.js';
import {TransactionalSmsPanel} from './TransactionalSmsPanel.js';
import {useLanguage} from './i18n.js';
import './showroom-emi.css';

type OrderName={name:string;phone:string;number:string};
type Filter='ALL'|'TODAY'|'UPCOMING'|'OVERDUE';
type Attempt={kind:'COLLECT'|'RESCHEDULE';planId:string;key:string;body:unknown};
type Receipt={detail:TrackedOrderDetailResponse;paymentId:string};
const PAGE_SIZE=25;

export function ShowroomEmiDashboard({shopId,shopName,owner,active,focusInvoiceId}:{
  shopId:string;shopName:string;owner:boolean;active:boolean;focusInvoiceId?:string|null
}){
  const {language}=useLanguage();
  const tr=(bn:string,en:string)=>language==='bn'?bn:en;
  const statusLabel=(status:string)=>{
    if(language==='en')return status.replaceAll('_',' ');
    return ({PAID:'পরিশোধিত',PARTIAL:'আংশিক',UNPAID:'অপরিশোধিত',
      OVERDUE:'মেয়াদোত্তীর্ণ',DUE_TODAY:'আজ দিতে হবে',UPCOMING:'আসন্ন',
      CREDIT_ADJUSTED:'রিটার্ন ক্রেডিট সমন্বয়'} as Record<string,string>)[status]||status;
  };
  const [items,setItems]=useState<EmiDetail[]>([]);
  const [offset,setOffset]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [report,setReport]=useState<EmiReport|null>(null);
  const [names,setNames]=useState<Record<string,OrderName>>({});
  const [selected,setSelected]=useState<EmiDetail|null>(null);
  const [order,setOrder]=useState<TrackedOrderDetailResponse|null>(null);
  const [paper,setPaper]=useState<PrintPaper>('POS80');
  const [filter,setFilter]=useState<Filter>('ALL');
  const [search,setSearch]=useState(''),[appliedQuery,setAppliedQuery]=useState('');
  const [history,setHistory]=useState<EmiHistory|null>(null);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
  const [amount,setAmount]=useState(''),[method,setMethod]=useState<OrderPaymentMethod>('CASH');
  const [reference,setReference]=useState('');
  const [reason,setReason]=useState('');
  const [reschedule,setReschedule]=useState<EmiTerms|null>(null);
  const [receipt,setReceipt]=useState<Receipt|null>(null);
  const [statement,setStatement]=useState(false);
  const attempt=useRef<Attempt|null>(null);
  const shopEpoch=useRef(0);

  async function loadPage(nextOffset=offset,query=appliedQuery){
    if(!owner)return;
    const epoch=shopEpoch.current;
    setLoading(true);setError('');
    try{
      const [list,summary]=await Promise.all([fetchEmiList(shopId,nextOffset,PAGE_SIZE,query),fetchEmiReport(shopId)]);
      if(epoch!==shopEpoch.current)return;
      setItems(list.items);setHasMore(list.hasNext);setOffset(nextOffset);setReport(summary);
      setAppliedQuery(query);
      setNames(previous=>({...previous,...Object.fromEntries(list.items.filter(i=>i.customer)
        .map(i=>[i.invoiceId,{name:i.customer!.name,phone:i.customer!.phone,
          number:i.customer!.invoiceNumber}]))}));
    }catch(e){if(epoch===shopEpoch.current)setError((e as Error).message);}
    finally{if(epoch===shopEpoch.current)setLoading(false);}
  }
  useEffect(()=>{
    shopEpoch.current++;
    setItems([]);setOffset(0);setReport(null);setNames({});setSelected(null);setOrder(null);
    setError('');setNotice('');setSearch('');setAppliedQuery('');setFilter('ALL');attempt.current=null;
    if(!owner)return;
    void loadPage(0);
    void getSavedOrderPaper(shopId).then(setPaper).catch(()=>{});
  },[shopId,owner]);
  async function openPlan(plan:EmiDetail){
    if(busy)return;
    if(attempt.current){
      setError(tr('পূর্বের অনুরোধের ফল যাচাই না করে অন্য বিল খুলবেন না।',
        'Resolve the previous payment outcome before opening another invoice.'));
      return;
    }
    setError('');setNotice('');setSelected(null);setOrder(null);
    setReceipt(null);setReschedule(null);setHistory(null);setAmount('');setReference('');
    try{
      const [detail,hist]=await Promise.all([fetchEmiDetail(shopId,plan.planId),
        fetchEmiHistory(shopId,plan.planId)]);
      setSelected(detail);setHistory(hist);
      const d=await getTrackedOrder(shopId,detail.invoiceId);
      setOrder(d);setNames(old=>({...old,[detail.invoiceId]:{
        name:d.order.customerName,phone:d.order.customerPhone,number:d.order.invoiceNumber}}));
    }catch(e){setError((e as Error).message);}
  }
  useEffect(()=>{
    if(!focusInvoiceId||selected?.invoiceId===focusInvoiceId||!owner)return;
    let active=true;
    void fetchInvoiceEmi(shopId,focusInvoiceId).then(data=>{
      if(!active)return;
      if(data.items.length)void openPlan(data.items[0]);
      else setNotice(tr('এই বিলের সঙ্গে কোনো EMI পরিকল্পনা নেই।',
        'No EMI agreement exists for this invoice.'));
    }).catch(e=>{if(active)setError((e as Error).message);});
    return ()=>{active=false;};
  },[shopId,focusInvoiceId,owner]);
  async function searchOrders(e:React.FormEvent){
    e.preventDefault();
    void loadPage(0,search.trim());
  }
  async function reloadCurrent(){
    if(!selected)return;
    const fresh=await fetchEmiDetail(shopId,selected.planId);
    setSelected(fresh);
    return fresh;
  }
  async function performCollection(e:React.FormEvent){
    e.preventDefault();
    if(!selected||busy||!owner||!active)return;
    let minor:number;
    try{minor=takaToMinor(amount);}
    catch{setError(tr('টাকার পরিমাণ সঠিক নয়।','Enter a valid amount.'));return;}
    if(!validateCollectionMinor(minor,selected.finances.remainingDueMinor)){
      setError(tr('অবশিষ্ট বকেয়ার মধ্যে টাকা লিখুন।','Amount must be within the remaining balance.'));return;
    }
    if(attempt.current&&attempt.current.kind!=='COLLECT'){
      setError(tr('আগের অনুরোধটি আগে নিষ্পত্তি করুন।','Resolve the previous request first.'));return;
    }
    const isRetry=Boolean(attempt.current);
    if(!attempt.current)attempt.current={
      kind:'COLLECT',planId:selected.planId,key:newOrderKey(),
      body:{amountMinor:minor,method,receivedOn:dhakaDate(),...(reference.trim()?{reference:reference.trim()}:{})}
    };
    setBusy(true);setError('');setNotice('');
    const pending=attempt.current;
    try{
      if(!pending)return;
      // A new request must see a fresh server balance; the backend independently locks
      // and validates again at commit time against concurrent cashier activity.
      if(!isRetry){
        const latest=await fetchEmiDetail(shopId,pending.planId);
        if(latest.revisionNo!==selected.revisionNo||
          latest.finances.remainingDueMinor!==selected.finances.remainingDueMinor){
          setSelected(latest);attempt.current=null;
          throw Error(tr('অন্য কাউন্টার থেকে হিসাব পরিবর্তিত হয়েছে। নতুন বকেয়া দেখে আবার চেষ্টা করুন।',
            'Balance changed at another counter. Review the updated balance before retrying.'));
        }
      }
      const result=await collectEmi(shopId,pending.planId,
        pending.body as {amountMinor:number;method:OrderPaymentMethod;receivedOn:string;reference?:string},pending.key);
      attempt.current=null;setSelected(result.emi);setAmount('');setReference('');
      setNotice(tr('টাকা সার্ভারে রেকর্ড হয়েছে।','Payment recorded on the server.'));
      try{
        const d=await getTrackedOrder(shopId,result.invoiceId);
        setOrder(d);
        if(d.payments.some(x=>x.id===result.paymentId)){
          setReceipt({detail:d,paymentId:result.paymentId});
        }else setError(tr('রসিদের তথ্য এখনো পাওয়া যায়নি। রিফ্রেশ করুন।','Receipt evidence is not available yet. Refresh.'));
      }catch{setError(tr('পেমেন্ট সেভ হয়েছে; রসিদ আনতে রিফ্রেশ করুন।','Payment saved, but receipt could not be loaded. Refresh.'));}
      void loadPage();
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500)attempt.current=null;
      if(!attempt.current)void reloadCurrent().catch(()=>{});
      setError((e as Error).message+(attempt.current?tr(' নিরাপদে একই অনুরোধ আবার চেষ্টা করুন।',
        ' Retry the same request safely.'):''));
    }finally{setBusy(false);}
  }
  async function performReschedule(e:React.FormEvent){
    e.preventDefault();
    if(!selected||!reschedule||busy||!owner||!active)return;
    if(validateEmiTerms(reschedule)||reason.trim().length<8||reason.trim().length>300){
      setError(tr('শিডিউল ও কমপক্ষে ৮ অক্ষরের কারণ দিন।','Provide valid terms and an 8-character reason.'));return;
    }
    if(attempt.current&&attempt.current.kind!=='RESCHEDULE'){
      setError(tr('আগের পেমেন্ট অনুরোধটি শেষ করুন।','Resolve the pending payment first.'));return;
    }
    if(!attempt.current)attempt.current={kind:'RESCHEDULE',planId:selected.planId,key:newOrderKey(),
      body:{terms:reschedule,reason:reason.trim()}};
    const pending=attempt.current;setBusy(true);setError('');setNotice('');
    try{
      const b=pending.body as {terms:EmiTerms;reason:string};
      const result=await rescheduleEmi(shopId,pending.planId,b.terms,b.reason,pending.key);
      attempt.current=null;setSelected(result);setReschedule(null);setReason('');
      setNotice(tr('সার্ভারে নতুন শিডিউল সেভ হয়েছে, পুরোনো শর্ত সংরক্ষিত।',
        'New server schedule saved; original terms remain preserved.'));
      void loadPage();
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500)attempt.current=null;
      void reloadCurrent().catch(()=>{});
      setError((e as Error).message+(attempt.current?tr(' একই অনুরোধ পুনরায় চেষ্টা করুন।',' Retry the same request.'):''));
    }finally{setBusy(false);}
  }
  function printStatement(){
    if(!selected||!order)return;
    setStatement(true);setReceipt(null);
    window.requestAnimationFrame(()=>window.print());
  }
  function printReceipt(detail:TrackedOrderDetailResponse,paymentId:string){
    setStatement(false);setReceipt({detail,paymentId});
    window.requestAnimationFrame(()=>window.print());
  }
  const visible=items.filter(p=>{
    if(filter==='ALL')return true;
    return p.installments.some(i=>i.remainingMinor>0&&
      (filter==='TODAY'?i.status==='DUE_TODAY':filter==='OVERDUE'?i.status==='OVERDUE':i.status==='UPCOMING'));
  });
  if(!owner)return null;
  return <section className="emi-page">
    <header className="emi-page-head"><div><small>{tr('দোকানের কিস্তি বিক্রয়','SHOP INSTALLMENTS')}</small>
      <h1>{tr('কিস্তি ব্যবস্থাপনা','Installment management')}</h1>
      <p>{tr('সার্ভারের বকেয়া ও কিস্তির তথ্য।','Server-authoritative balances and schedule.')}</p></div>
      <button type="button" className="secondary" disabled={loading||busy} onClick={()=>void loadPage(0)}>
        <RefreshCw size={16}/>{tr('রিফ্রেশ','Refresh')}</button></header>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    {commerceDeploymentEnabled('TRANSACTIONAL_SMS','web',import.meta.env)&&
      <details className="emi-sms-drawer">
        <summary>{tr('লেনদেনের SMS সেটিংস ও ইতিহাস','Transactional SMS settings and history')}</summary>
        <TransactionalSmsPanel shopId={shopId} active={active} planId={selected?.planId}/>
      </details>}
    <div className="emi-kpis">
      {([
        [tr('আজ বাকি','Due today'),report?.dueTodayMinor],
        [tr('আগামী ৩০ দিন','Next 30 days'),report?.upcoming30Minor],
        [tr('মেয়াদোত্তীর্ণ','Overdue'),report?.overdueMinor],
        [tr('মোট বকেয়া','Outstanding'),report?.receivableMinor]
      ] as const).map(([title,amount])=><div key={title}><small>{title}</small><strong>
        {amount===undefined?'—':formatBDT(amount)}</strong></div>)}
    </div>
    {report?.partial&&<p className="emi-warning" role="status">{tr(
      'এই মোট পরিসংখ্যান কেবল প্রথম ১০০টি পরিকল্পনার। সম্পূর্ণ দোকানের হিসাব নয়।',
      'These totals cover only the first 100 plans, not the full shop.')}</p>}
    <div className="emi-toolbar">
      <form onSubmit={searchOrders}><Search size={17}/>
        <input aria-label={tr('গ্রাহক, ফোন অথবা বিল খুঁজুন','Find customer, phone or invoice')}
          placeholder={tr('গ্রাহক, মোবাইল বা বিল নম্বর','Name, phone or invoice')}
          value={search} onChange={e=>setSearch(e.target.value)}/>
        <button type="submit" disabled={loading}>{tr('খুঁজুন','Search')}</button>
      </form>
      <div className="emi-tabs" role="group" aria-label={tr('ফিল্টার','Filters')}>
        {(['ALL','TODAY','UPCOMING','OVERDUE'] as const).map(key=><button key={key} type="button"
          aria-pressed={filter===key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>
          {({ALL:tr('সব','All'),TODAY:tr('আজ','Today'),UPCOMING:tr('আসন্ন','Upcoming'),
            OVERDUE:tr('বাকি','Overdue')} as const)[key]}</button>)}
      </div>
    </div>
    {appliedQuery&&<p className="emi-muted">{tr('সার্ভারে খোঁজা হয়েছে: ','Server search: ')}{appliedQuery}</p>}
    <div className="emi-layout">
      <div className="emi-list">
        {filter!=='ALL'&&<small className="emi-muted">{tr(
          'ফিল্টারটি বর্তমান সার্ভার পৃষ্ঠার কিস্তি দেখায়; সম্পূর্ণ দোকানের ফিল্টার নয়।',
          'This filter applies to the current server page, not all shop plans.')}</small>}
        {loading&&!items.length&&<p>{tr('লোড হচ্ছে…','Loading…')}</p>}
        {!loading&&!visible.length&&<p className="emi-empty">{tr('কোনো কিস্তি পাওয়া যায়নি।','No installments found.')}</p>}
        {visible.map(item=><button key={item.planId} type="button"
          className={'emi-list-item'+(selected?.planId===item.planId?' selected':'')} disabled={busy}
          onClick={()=>void openPlan(item)}>
          <span><b>{names[item.invoiceId]?.name||'#'+item.invoiceId.slice(0,8)}</b>
            <small>{names[item.invoiceId]?.phone||item.invoiceId.slice(0,8)}</small></span>
          <span><small>#{names[item.invoiceId]?.number||item.invoiceId.slice(0,8)}</small>
            <strong>{formatBDT(item.finances.remainingDueMinor)}</strong></span>
        </button>)}
        <div className="emi-pages">
          <button type="button" disabled={loading||busy||offset===0} onClick={()=>void loadPage(Math.max(0,offset-PAGE_SIZE))}>
            {tr('আগের','Previous')}</button>
          <span>{Math.floor(offset/PAGE_SIZE)+1}</span>
          <button type="button" disabled={loading||busy||!hasMore} onClick={()=>void loadPage(offset+PAGE_SIZE)}>
            {tr('পরের','Next')}</button>
        </div>
      </div>
      <div className="emi-detail">
        {!selected?<div className="emi-empty">{tr('কিস্তি তালিকা থেকে একটি বিল খুলুন।',
          'Select an invoice to view its schedule and collect payment.')}</div>:<>
          <header><div><small>{tr('ইনভয়েস','Invoice')} #{order?.order.invoiceNumber||selected.invoiceId.slice(0,8)}</small>
            <h2>{order?.order.customerName||tr('গ্রাহকের তথ্য লোড হচ্ছে','Loading customer')}</h2>
            <p>{order?.order.customerPhone}</p></div>
            <button type="button" className="secondary" disabled={busy}
              onClick={()=>void openPlan(selected)}><RefreshCw size={16}/></button></header>
          <div className="emi-totals"><span>{tr('মূল বিল','Original invoice')} <b>{formatBDT(selected.original.invoiceTotalMinor)}</b></span>
            <span>{tr('আদায় (নেট)','Net received')} <b>{formatBDT(selected.finances.netPaidMinor)}</b></span>
            <span>{tr('বর্তমান বকেয়া','Current due')} <b>{formatBDT(selected.finances.remainingDueMinor)}</b></span>
            <span>{tr('পরবর্তী কিস্তি','Next installment')} <b>{
              selected.installments.find(x=>x.remainingMinor>0)?.dueOn||'—'}</b></span></div>
          <small className="emi-muted">{tr('অবস্থা','Status')}: {selected.effectiveStatus} · {tr('সংশোধন','Revision')} {selected.revisionNo}</small>
          {selected.effectiveStatus!=='ACTIVE'&&selected.effectiveStatus!=='SETTLED'&&
            <p className="emi-warning" role="status">{tr(
              'এই EMI চুক্তি আর সক্রিয় নয়। মূল কিস্তি ও আদায়ের ইতিহাস সংরক্ষিত; নতুন আদায় এখানে সম্ভব নয়।',
              'This agreement is inactive. Original terms and recorded payments remain visible; no further collection is allowed here.')}</p>}
          <h3><CalendarDays size={17}/>{tr('শিডিউল','Schedule')}</h3>
          <div className="emi-table-wrap"><table className="emi-table" data-testid="emi-active-schedule"><thead><tr>
            <th>#</th><th>{tr('তারিখ','Due')}</th><th>{tr('পরিমাণ','Amount')}</th>
            <th>{tr('বাকি','Remaining')}</th><th>{tr('অবস্থা','Status')}</th></tr></thead>
            <tbody>{selected.installments.map(p=><tr key={p.installmentNo}>
              <td>{p.installmentNo}</td><td>{p.dueOn}</td><td>{formatBDT(p.dueMinor)}</td>
              <td>{formatBDT(p.remainingMinor)}</td><td>{statusLabel(p.status)}</td>
            </tr>)}</tbody></table></div>
          {history&&<details className="emi-revisions">
            <summary>{tr('মূল চুক্তি ও সংশোধনের পূর্ণ ইতিহাস','Original agreement and revision history')} ({history.revisions.length})</summary>
            {history.revisions.map(rev=><section key={rev.revisionNo} className="emi-revision">
              <h4>{tr('সংস্করণ','Revision')} {rev.revisionNo} {rev.revisionNo===1?'· '+tr('মূল','Original'):''}</h4>
              <p>{rev.createdAt.slice(0,10)} · {rev.frequency} · {rev.firstDueOn}
                · {rev.installmentCount} {tr('কিস্তি','installments')}</p>
              <p>{tr('মূল টাকা','Principal')}: <b>{formatBDT(rev.principalMinor)}</b>
                {' · '}{tr('আদায়ের ভিত্তি','Paid baseline')}: <b>{formatBDT(rev.paidBaselineMinor)}</b></p>
              <p>{tr('কারণ','Reason')}: {rev.reason}</p>
              <div className="emi-table-wrap"><table className="emi-table"><thead><tr>
                <th>#</th><th>{tr('নির্ধারিত তারিখ','Scheduled due')}</th><th>{tr('মূল পরিমাণ','Original amount')}</th>
              </tr></thead><tbody>{rev.installments.map(x=><tr key={x.installmentNo}>
                <td>{x.installmentNo}</td><td>{x.dueOn}</td><td>{formatBDT(x.dueMinor)}</td></tr>)}
              </tbody></table></div>
            </section>)}
            <h4>{tr('পরিবর্তন লগ','Agreement event history')}</h4>
            {history.events.map((event,i)=><p key={i}>{event.createdAt.slice(0,10)} · {event.action} · {event.reason}</p>)}
          </details>}
          {order&&<><h3>{tr('পেমেন্ট টাইমলাইন','Payment timeline')}</h3>
            <div className="emi-history">{order.payments.map(p=><div key={p.id}>
              <span>{p.receivedOn} · {p.method}<small>{p.id.slice(0,12)}</small></span>
              <strong>{formatBDT(p.amountMinor)}</strong>
              <button type="button" className="secondary" onClick={()=>printReceipt(order,p.id)}>
                <Printer size={14}/>{tr('রসিদ','Receipt')}</button></div>)}
              {!order.payments.length&&<p>{tr('এখনো কোনো পেমেন্ট নেই।','No payments recorded yet.')}</p>}</div>
          </>}
          {active&&selected.effectiveStatus==='ACTIVE'&&selected.finances.remainingDueMinor>0&&
            <form className="emi-collect" onSubmit={performCollection}>
              <h3><Wallet size={17}/>{tr('কিস্তি আদায়','Collect installment')}</h3>
              <div className="emi-terms">
                <label>{tr('টাকা','Amount (BDT)')}<input required type="number" inputMode="decimal"
                  min=".01" step=".01" disabled={busy||!!attempt.current} value={amount}
                  onChange={e=>setAmount(e.target.value)}/></label>
                <label>{tr('মাধ্যম','Method')}<select value={method} disabled={busy||!!attempt.current}
                  onChange={e=>setMethod(e.target.value as OrderPaymentMethod)}>
                  <option value="CASH">{tr('নগদ','Cash')}</option>
                  <option value="MANUAL_MOBILE">{tr('মোবাইল ব্যাংকিং (ম্যানুয়াল)','Mobile (manual)')}</option>
                  <option value="MANUAL_BANK">{tr('ব্যাংক (ম্যানুয়াল)','Bank (manual)')}</option>
                </select></label>
                <label>{tr('রেফারেন্স (ঐচ্ছিক)','Reference (optional)')}<input maxLength={160}
                  value={reference} disabled={busy||!!attempt.current}
                  onChange={e=>setReference(e.target.value)}/></label>
              </div>
              <button type="submit" className="primary" disabled={busy}>
                {tr('পেমেন্ট রেকর্ড করুন','Record payment')}</button>
              {attempt.current?.kind==='COLLECT'&&<p className="emi-muted" role="status">
                {tr('সংযোগ সমস্যায় একই অনুরোধ আবার পাঠাতে পেমেন্ট বাটন চাপুন।',
                  'Press Record payment again to retry the same request safely.')}
              </p>}
            </form>}
          {active&&selected.effectiveStatus==='ACTIVE'&&<div className="emi-reschedule">
            {!reschedule?<button type="button" className="secondary" disabled={busy}
              onClick={()=>setReschedule({...selected.current.terms})}>
              {tr('মালিকের অনুমতিতে পুনঃনির্ধারণ','Owner-approved reschedule')}</button>:<form onSubmit={performReschedule}>
              <h3>{tr('নতুন শিডিউল','New schedule')}</h3>
              <ShowroomEmiTermsFields value={reschedule} onChange={setReschedule} disabled={busy||!!attempt.current}/>
              <label>{tr('পরিবর্তনের কারণ','Reason for change')}<textarea required minLength={8} maxLength={300}
                value={reason} disabled={busy||!!attempt.current} onChange={e=>setReason(e.target.value)}/></label>
              <p className="emi-muted">{tr(
                'সার্ভারেই নতুন কিস্তির হিসাব হবে; মূল চুক্তি অপরিবর্তিত থাকবে।',
                'The server creates the new schedule and keeps the original agreement unchanged.')}</p>
              <button className="primary" disabled={busy}>{tr('পরিবর্তন নিশ্চিত করুন','Confirm reschedule')}</button>
              <button className="secondary" type="button" disabled={busy} onClick={()=>{setReschedule(null);setReason('');}}>
                {tr('বাতিল','Cancel')}</button></form>}
          </div>}
          <div className="emi-actions"><button type="button" className="secondary" disabled={!order}
            onClick={printStatement}><Printer size={15}/>{tr('বিবরণী প্রিন্ট / PDF','Print / Save PDF statement')}</button></div>
          {!commerceDeploymentEnabled('TRANSACTIONAL_SMS','web',import.meta.env)&&
            <p className="emi-muted">{tr('এই ইনস্টলেশনে SMS রিমাইন্ডার চালু নেই।',
              'SMS reminders are not enabled for this installation.')}</p>}
        </>}
      </div>
    </div>
    {receipt&&!statement&&<TrackedOrderPrint detail={receipt.detail} mode="payment" eventId={receipt.paymentId}
      shopName={shopName} paper={paper}/>}
    {statement&&selected&&order&&<div className="print-only emi-statement-print">
      <h2>{shopName}</h2><h3>{tr('গ্রাহকের কিস্তির বিবরণী','Customer installment statement')}</h3>
      <p>{order.order.customerName} · {order.order.customerPhone}</p>
      <p>#{order.order.invoiceNumber} · {tr('শর্ত','Revision')} {selected.revisionNo}</p>
      <p>{tr('মূল বিল','Original invoice')}: {formatBDT(selected.original.invoiceTotalMinor)}</p>
      <p>{tr('নেট আদায়','Net collected')}: {formatBDT(selected.finances.netPaidMinor)}</p>
      <p>{tr('বকেয়া','Remaining')}: {formatBDT(selected.finances.remainingDueMinor)}</p>
      <table><thead><tr><th>#</th><th>{tr('তারিখ','Due date')}</th>
        <th>{tr('কিস্তি','Installment')}</th><th>{tr('পরিশোধিত','Paid')}</th>
        <th>{tr('বাকি','Remaining')}</th></tr></thead><tbody>
        {selected.installments.map(x=><tr key={x.installmentNo}><td>{x.installmentNo}</td>
          <td>{x.dueOn}</td><td>{formatBDT(x.dueMinor)}</td><td>{formatBDT(x.paidMinor)}</td>
          <td>{formatBDT(x.remainingMinor)}</td></tr>)}</tbody></table>
      <h3>{tr('আদায়ের ইতিহাস','Payment history')}</h3>
      <ul>{order.payments.map(p=><li key={p.id}>{p.receivedOn} · {p.method} · {formatBDT(p.amountMinor)}</li>)}</ul>
      <small>{tr('সার্ভার-যাচাইকৃত রেকর্ড; SMS পাঠানোর প্রমাণ নয়।',
        'Server-recorded payments; not evidence of SMS delivery.')}</small>
    </div>}
  </section>;
}
