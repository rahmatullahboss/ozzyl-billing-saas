import {HrFinancePeriodReport} from './HrFinancePeriodReport.js';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {
  ArrowDownLeft,ArrowRight,CalendarDays,Check,ChevronLeft,ChevronRight,
  CircleAlert,Clock3,Download,FilePenLine,Filter,FolderPlus,History,
  LoaderCircle,MoreHorizontal,Plus,Printer,ReceiptText,RefreshCw,
  Search,ShieldCheck,Trash2,Wallet,X
} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import {reportPeriodWindowAtInstant,type ReportPeriodPreset} from '../src/retail/report-period-presets.js';
import type {
  CreateExpenseInput,ExpenseCategoryDto,ExpenseDetailResponse,ExpenseDto,
  ExpenseListResponse,ExpensePaymentMethod,ExpensePaymentStatus,ExpenseLifecycle,
  ExpenseReportResponse,UpdateExpenseMetadataInput
} from '../shared/expense-contract.js';
import {expenseApi,ExpenseHttpError,newExpenseIdempotencyKey} from './expense-api.js';
import {ExpenseVoucher} from './ExpenseVoucher.js';
import {DocumentScanAssist} from './DocumentScanAssist.js';
import './expense-management.css';
import {useLanguage,translate,getStoredLanguage} from './i18n.js';

type Section='overview'|'history'|'categories';
type PaymentChoice='full'|'partial'|'later';
type DetailAction='pay'|'correct'|'void'|null;

const METHOD_OPTIONS:{value:ExpensePaymentMethod;label:string}[]=[
  {value:'CASH',label:'নগদ টাকা'},
  {value:'MANUAL_MOBILE',label:'মোবাইল ব্যাংকিং (ম্যানুয়াল)'},
  {value:'MANUAL_BANK',label:'ব্যাংক ট্রান্সফার (ম্যানুয়াল)'}
];
const PAYMENT_NAMES:Record<ExpensePaymentMethod,string>={
  CASH:'নগদ',MANUAL_MOBILE:'মোবাইল ব্যাংকিং',MANUAL_BANK:'ব্যাংক'
};
const PAYMENT_STATUS:Record<ExpensePaymentStatus,string>={
  UNPAID:'বাকি',PARTIAL:'আংশিক পরিশোধ',PAID:'পরিশোধিত'
};

function localToday(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const value=(name:string)=>parts.find(p=>p.type===name)?.value||'';
  return value('year')+'-'+value('month')+'-'+value('day');
}
function shiftDate(date:string,days:number){
  const d=new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function validRange(from:string,to:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))return false;
  const a=new Date(from+'T00:00:00Z'),b=new Date(to+'T00:00:00Z');
  return !Number.isNaN(a.getTime())&&!Number.isNaN(b.getTime())
    &&a.toISOString().slice(0,10)===from&&b.toISOString().slice(0,10)===to
    &&b.getTime()>=a.getTime()&&b.getTime()-a.getTime()<366*86400000;
}
function dayLabel(iso:string){
  return iso?new Date(iso+'T00:00:00Z').toLocaleDateString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}):'—';
}
function asMoney(text:string){
  const minor=takaToMinor(text);
  if(minor<=0)throw Error('শূন্যের বেশি সঠিক টাকার পরিমাণ লিখুন।');
  return minor;
}
function getError(e:unknown){return e instanceof Error?e.message:'অনুরোধ সম্পন্ন করা যায়নি।';}

function StatusPill({expense}:{expense:ExpenseDto}){
  const {t}=useLanguage();
  if((expense as ExpenseDto&{payrollReversed?:boolean}).payrollReversed)return <span className="expense-status-pill void">Payroll reversed</span>;
  return <span className={'expense-status-pill '+(expense.status==='VOIDED'?'void':expense.paymentStatus.toLowerCase())}>
    <span aria-hidden="true"/>{t(expense.status==='VOIDED'?'expense.void':expense.paymentStatus==='PAID'?'expense.statusPaid':expense.paymentStatus==='PARTIAL'?'expense.statusPartial':'expense.unpaid')}
  </span>;
}
function MoneyField({label,value,onChange,disabled,placeholder,help}:{
  label:string;value:string;onChange:(s:string)=>void;disabled?:boolean;placeholder?:string;help?:string
}){
  return <label className="expense-field"><span>{label}</span>
    <div className="expense-money-input"><strong aria-hidden="true">৳</strong>
      <input inputMode="decimal" aria-label={label} autoComplete="off" placeholder={placeholder||'0.00'}
        value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}/>
    </div>{help&&<small>{help}</small>}
  </label>;
}
function Metric({title,amount,caption,tone,icon}:{
  title:string;amount:number|null;caption:string;tone:string;icon:React.ReactNode
}){
  return <div className={'expense-metric '+tone}><div className="expense-metric-top"><span>{title}</span><span className="expense-metric-icon">{icon}</span></div>
    <strong>{amount===null?'—':formatBDT(amount)}</strong><small>{caption}</small>
  </div>;
}

export type ExpenseManagementProps={shopId:string;active:boolean;shopName?:string};

export function ExpenseManagement({shopId,active,shopName}:ExpenseManagementProps){
  const {t,language,number}=useLanguage();
  const today=useMemo(localToday,[]);
  const [section,setSection]=useState<Section>('overview');
  const [from,setFrom]=useState(()=>shiftDate(localToday(),-29));
  const [periodPreset,setPeriodPreset]=useState<ReportPeriodPreset|null>(null);
  const [to,setTo]=useState(today);
  const choosePeriod=(preset:ReportPeriodPreset)=>{
    const period=reportPeriodWindowAtInstant(preset,new Date());
    setFrom(period.from);setTo(period.to);setPage(1);setPeriodPreset(preset);
  };
  const [categoryId,setCategoryId]=useState('');
  const [paymentFilter,setPaymentFilter]=useState<ExpensePaymentStatus|''>('');
  const [lifecycle,setLifecycle]=useState<ExpenseLifecycle|''>('ACTIVE');
  const [queryText,setQueryText]=useState('');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [categories,setCategories]=useState<ExpenseCategoryDto[]>([]);
  const [list,setList]=useState<ExpenseListResponse|null>(null);
  const [report,setReport]=useState<ExpenseReportResponse|null>(null);
  const [loadingList,setLoadingList]=useState(true),[loadingReport,setLoadingReport]=useState(true);
  const [refreshTick,setRefreshTick]=useState(0);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef<{label:string;run:()=>Promise<void>}|null>(null);
  const [pendingLabel,setPendingLabel]=useState('');
  const [showAdd,setShowAdd]=useState(false),[detail,setDetail]=useState<ExpenseDetailResponse|null>(null);
  const [detailLoading,setDetailLoading]=useState(false);
  const [detailAction,setDetailAction]=useState<DetailAction>(null),[showVoucher,setShowVoucher]=useState(false);

  // Expense form.
  const [category,setCategory]=useState(''),[title,setTitle]=useState(''),[payee,setPayee]=useState('');
  const [spentOn,setSpentOn]=useState(today),[amount,setAmount]=useState(''),[note,setNote]=useState('');
  const [choice,setChoice]=useState<PaymentChoice>('full'),[partial,setPartial]=useState('');
  const [method,setMethod]=useState<ExpensePaymentMethod>('CASH'),[paidOn,setPaidOn]=useState(today);
  const [reference,setReference]=useState('');
  // Detail action forms.
  const [dueAmount,setDueAmount]=useState(''),[dueMethod,setDueMethod]=useState<ExpensePaymentMethod>('CASH');
  const [dueDate,setDueDate]=useState(today),[dueReference,setDueReference]=useState('');
  const [editTitle,setEditTitle]=useState(''),[editPayee,setEditPayee]=useState(''),[editNote,setEditNote]=useState('');
  const [editCategory,setEditCategory]=useState(''),[reason,setReason]=useState('');
  // Category actions.
  const [newCategory,setNewCategory]=useState(''),[editingCategory,setEditingCategory]=useState<string|null>(null);
  const [renamedCategory,setRenamedCategory]=useState('');

  const dateOk=validRange(from,to);
  const canWrite=active&&!busy&&!pendingLabel;
  const categoryChoices=categories.filter(item=>item.active);

  const refresh=()=>setRefreshTick(n=>n+1);
  const loadCategories=useCallback(async()=>{
    const data=await expenseApi.categories(shopId);
    setCategories(data.categories);
  },[shopId]);
  useEffect(()=>{let live=true;setCategories([]);
    void expenseApi.categories(shopId).then(data=>{if(live)setCategories(data.categories);}).catch(e=>{if(live)setError(getError(e));});
    return ()=>{live=false;};
  },[shopId,refreshTick]);
  useEffect(()=>{
    let live=true;setList(null);setLoadingList(true);
    if(!dateOk){setLoadingList(false);return;}
    void expenseApi.list(shopId,{from,to,q:query,categoryId,paymentStatus:paymentFilter,status:lifecycle,page,limit:25})
      .then(data=>{if(live)setList(data);})
      .catch(e=>{if(live)setError(getError(e));})
      .finally(()=>{if(live)setLoadingList(false);});
    return ()=>{live=false;};
  },[shopId,from,to,query,categoryId,paymentFilter,lifecycle,page,refreshTick,dateOk]);
  useEffect(()=>{
    let live=true;setReport(null);setLoadingReport(true);
    if(!dateOk){setLoadingReport(false);return;}
    void expenseApi.report(shopId,from,to).then(data=>{if(live)setReport(data);})
      .catch(e=>{if(live)setError(getError(e));}).finally(()=>{if(live)setLoadingReport(false);});
    return ()=>{live=false;};
  },[shopId,from,to,refreshTick,dateOk]);
  useEffect(()=>{setDetail(null);setShowVoucher(false);setShowAdd(false);},[shopId]);
  useEffect(()=>{
    if(!showAdd&&!detail&&!detailLoading&&!showVoucher)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{document.body.style.overflow=previous;};
  },[showAdd,detail,detailLoading,showVoucher]);

  function mutation(label:string,action:(key:string)=>Promise<unknown>,after:(result:any)=>Promise<void>|void){
    if(pending.current||busy)return;
    setError('');setNotice('');
    const key=newExpenseIdempotencyKey();
    const run=async()=>{
      setBusy(true);
      try{
        const result=await action(key);
        pending.current=null;setPendingLabel('');
        await after(result);
        refresh();
      }catch(e){
        // Validation/permission failures cannot have committed. Uncertain network/5xx writes retain the same key.
        if(e instanceof ExpenseHttpError && e.status>=400 && e.status<500){
          pending.current=null;setPendingLabel('');
        }
        setError(getError(e)+(pending.current?' আগের একই অনুরোধটি আবার পাঠান; নতুন করে তৈরি করবেন না।':''));
      }finally{setBusy(false);}
    };
    pending.current={label,run};
    setPendingLabel(label);
    void run();
  }
  function resetForm(){
    setCategory('');setTitle('');setPayee('');setAmount('');setNote('');
    setSpentOn(localToday());setPaidOn(localToday());setReference('');setPartial('');
    setChoice('full');setMethod('CASH');
  }
  function submitExpense(e:React.FormEvent){
    e.preventDefault();
    if(!active){setError('মেয়াদ শেষ হলে নতুন খরচ সেভ করা যাবে না।');return;}
    try{
      if(!categoryChoices.some(c=>c.id===category))throw Error('একটি সক্রিয় ক্যাটাগরি বাছুন।');
      if(!title.trim()||title.trim().length>160)throw Error('খরচের নাম ১–১৬০ অক্ষরের মধ্যে লিখুন।');
      if(payee.trim().length>160||note.trim().length>500)throw Error('প্রাপক বা নোট অনুমোদিত সীমার বেশি।');
      const amountMinor=asMoney(amount);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(spentOn))throw Error('সঠিক খরচের তারিখ দিন।');
      let initialPayment:CreateExpenseInput['initialPayment']=null;
      if(choice!=='later'){
        const paid=choice==='full'?amountMinor:asMoney(partial);
        if(paid>amountMinor)throw Error('পরিশোধিত টাকা মোট খরচের চেয়ে বেশি হতে পারবে না।');
        if(choice==='partial'&&paid===amountMinor)throw Error('পুরো টাকা দিলে “সম্পূর্ণ পরিশোধ” বাছুন।');
        initialPayment={amountMinor:paid,method,paidOn,reference:reference.trim()||null};
      }
      const payload:CreateExpenseInput={
        categoryId:category,title:title.trim(),paidTo:payee.trim()||null,
        note:note.trim()||null,amountMinor,spentOn,initialPayment
      };
      mutation('নতুন খরচ',key=>expenseApi.create(shopId,payload,key),async(result)=>{
        setShowAdd(false);resetForm();
        const created=result as ExpenseDetailResponse;
        setDetail(created);setDetailAction(null);
        setNotice('খরচটি নিরাপদে সংরক্ষিত হয়েছে।');
      });
    }catch(e){setError(getError(e));}
  }
  async function openDetail(id:string){
    setDetailLoading(true);setDetail(null);setDetailAction(null);setError('');
    try{setDetail(await expenseApi.detail(shopId,id));}
    catch(e){setError(getError(e));}
    finally{setDetailLoading(false);}
  }
  function selectAction(action:DetailAction){
    if(!detail)return;
    setDetailAction(action);setReason('');
    setDueAmount((detail.expense.dueMinor/100).toFixed(2));
    setDueDate(today);setDueMethod('CASH');setDueReference('');
    setEditTitle(detail.expense.title);setEditPayee(detail.expense.paidTo||'');
    setEditNote(detail.expense.note||'');setEditCategory(detail.expense.categoryId);
  }
  function submitPayment(e:React.FormEvent){
    e.preventDefault();if(!detail||!active)return;
    try{
      const n=asMoney(dueAmount);
      if(n>detail.expense.dueMinor)throw Error('বকেয়ার বেশি টাকা পরিশোধ করা যাবে না।');
      const id=detail.expense.id;
      const input={amountMinor:n,method:dueMethod,paidOn:dueDate,reference:dueReference.trim()||null};
      mutation('বকেয়া পরিশোধ',key=>expenseApi.pay(shopId,id,input,key),result=>{
        setDetail(result as ExpenseDetailResponse);setDetailAction(null);
        setNotice('পেমেন্ট সফলভাবে রেকর্ড হয়েছে।');
      });
    }catch(e){setError(getError(e));}
  }
  function submitCorrection(e:React.FormEvent){
    e.preventDefault();if(!detail||!active)return;
    if(!editTitle.trim()||editTitle.trim().length>160||editPayee.trim().length>160||editNote.trim().length>500){setError('নাম, প্রাপক বা নোটের দৈর্ঘ্য সঠিক নয়।');return;}
    if(reason.trim().length<8||reason.trim().length>300){setError('সংশোধনের কারণ ৮–৩০০ অক্ষর লিখুন।');return;}
    const id=detail.expense.id;
    const payload:UpdateExpenseMetadataInput={
      title:editTitle.trim(),paidTo:editPayee.trim()||null,note:editNote.trim()||null,
      categoryId:editCategory,reason:reason.trim()
    };
    mutation('তথ্য সংশোধন',key=>expenseApi.correct(shopId,id,payload,key),result=>{
      setDetail(result as ExpenseDetailResponse);setDetailAction(null);
      setNotice('তথ্য সংশোধন অডিটসহ সংরক্ষিত হয়েছে।');
    });
  }
  function submitVoid(e:React.FormEvent){
    e.preventDefault();if(!detail||detail.expense.status!=='ACTIVE'||detail.expense.paidMinor!==0||!active)return;
    if(reason.trim().length<8||reason.trim().length>300){setError('বাতিলের কারণ ৮–৩০০ অক্ষর লিখুন।');return;}
    const id=detail.expense.id;
    mutation('খরচ বাতিল',key=>expenseApi.void(shopId,id,{reason:reason.trim()},key),result=>{
      setDetail(result as ExpenseDetailResponse);setDetailAction(null);
      setNotice('অপরিশোধিত খরচটি বাতিল করা হয়েছে; অডিট সংরক্ষিত আছে।');
    });
  }
  function saveCategory(e:React.FormEvent){
    e.preventDefault();if(!active)return;
    const name=newCategory.trim();
    if(!name||name.length>80){setError('ক্যাটাগরির নাম ১–৮০ অক্ষর লিখুন।');return;}
    mutation('ক্যাটাগরি তৈরি',key=>expenseApi.createCategory(shopId,name,key),async()=>{
      setNewCategory('');await loadCategories();setNotice('নতুন ক্যাটাগরি তৈরি হয়েছে।');
    });
  }
  function updateCategory(item:ExpenseCategoryDto,activeValue:boolean,name:string){
    if(!active)return;
    const next=name.trim();
    if(!next||next.length>80){setError('ক্যাটাগরির নাম ১–৮০ অক্ষর লিখুন।');return;}
    mutation('ক্যাটাগরি আপডেট',key=>expenseApi.updateCategory(shopId,item.id,{name:next,active:activeValue},key),async()=>{
      setEditingCategory(null);await loadCategories();setNotice('ক্যাটাগরি আপডেট হয়েছে।');
    });
  }
  const listItems=list?.items||[];
  const featured=listItems.slice(0,5);
  const totalPages=list?Math.max(1,Math.ceil(list.total/list.limit)):1;
  const categoriesByName=useMemo(()=>{
    return [...categories].sort((a,b)=>a.name.localeCompare(b.name,language==='bn'?'bn':'en'));
  },[categories]);

  return <section className="expense-management" aria-label={t('expense.title')}>
    <header className="expense-header">
      <div className="expense-header-copy"><span className="expense-overline"><span/> OZZYL · FINANCE WORKSPACE</span>
        <h1>{t('expense.title')}</h1>
        <p>{t('expense.intro')}</p>
      </div>
      <div className="expense-header-actions"><span className="expense-owner-tag"><ShieldCheck size={15}/> {t('common.owner')}</span>
        <button className="expense-primary" type="button" onClick={()=>{setError('');setShowAdd(true);}} disabled={!canWrite}><Plus size={18}/> {t('expense.new')}</button>
      </div>
    </header>

    {!active&&<div className="expense-banner"><CircleAlert size={18}/> {t('expense.inactive')}</div>}
    {error&&<div className="expense-message error" role="alert"><CircleAlert size={17}/><span>{error}</span><button type="button" aria-label={t('common.close')} onClick={()=>setError('')}><X size={16}/></button></div>}
    {notice&&<div className="expense-message success" role="status"><Check size={17}/><span>{notice}</span><button type="button" aria-label={t('common.close')} onClick={()=>setNotice('')}><X size={16}/></button></div>}
    {pendingLabel&&!busy&&<div className="expense-retry" role="status"><Clock3 size={18}/><span>“{pendingLabel}” {t('expense.retryState')}</span>
      <button type="button" onClick={()=>void pending.current?.run()}>{t('expense.retry')}</button></div>}

    <div className="expense-sectionbar">
      <nav className="expense-tabs" aria-label={t('expense.title')}>
        <button className={section==='overview'?'active':''} type="button" aria-current={section==='overview'?'page':undefined} onClick={()=>setSection('overview')}><Wallet size={17}/> {t('expense.overview')}</button>
        <button className={section==='history'?'active':''} type="button" aria-current={section==='history'?'page':undefined} onClick={()=>setSection('history')}><History size={17}/> {t('expense.history')}</button>
        <button className={section==='categories'?'active':''} type="button" aria-current={section==='categories'?'page':undefined} onClick={()=>setSection('categories')}><FolderPlus size={17}/> {t('expense.categories')}</button>
      </nav>
      <button className="expense-icon-button" type="button" onClick={refresh} aria-label={t('expense.refresh')} title={t('expense.refreshShort')}><RefreshCw size={18}/></button>
    </div>

    {section!=='categories'&&<section className="expense-datebar" aria-label={t('expense.period')}>
      <div className="expense-period-title"><CalendarDays size={18}/><div><strong>{t('expense.period')}</strong><small>{t('expense.dateNote')}</small></div></div>
      <div className="expense-dates">
        <label>{t('expense.from')} <input aria-label={t('expense.fromDate')} type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);setPeriodPreset(null);}}/></label>
        <span aria-hidden="true">—</span>
        <label>{t('expense.to')} <input aria-label={t('expense.toDate')} type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);setPeriodPreset(null);}}/></label>
        <button type="button" onClick={()=>{setFrom(shiftDate(localToday(),-29));setTo(localToday());setPage(1);setPeriodPreset(null);}}>{t('expense.last30')}</button>
        <div className="expense-period-presets" role="group" aria-label={language==='bn'?'খরচের রিপোর্টের সময়কাল':'Expense report periods'}>
          {([
            ['TODAY',language==='bn'?'আজ':'Today'],
            ['THIS_WEEK',language==='bn'?'এই সপ্তাহ':'This week'],
            ['THIS_MONTH',language==='bn'?'এই মাস':'This month'],
            ['THIS_YEAR',language==='bn'?'এই বছর':'This year']
          ] as const).map(([id,label])=><button type="button" key={id} aria-pressed={periodPreset===id}
            onClick={()=>choosePeriod(id)}>{label}</button>)}
        </div>
      </div>
      {!dateOk&&<p className="expense-date-error" role="alert">{t('expense.invalidPeriod')}</p>}
    </section>}

    {section==='overview'&&<>
      <HrFinancePeriodReport key={shopId+from+to+refreshTick} shopId={shopId} from={from} to={to}/>
      <p>মূল Expense ledger-এর ঐতিহাসিক অঙ্ক ও বকেয়া নিচে দেখানো হয়েছে। Payroll-সহ সমন্বিত ব্যয় ও cashflow উপরে। Expense CSV মূল ledger-এর historical export; সমন্বিত cashflow পেতে Reports-এর financial event CSV ব্যবহার করুন।</p>
      <div className="expense-metric-grid">
        <Metric title={t('expense.incurred')} amount={report?.incurredMinor??null} caption={t('expense.incurredCaption')} tone="incurred" icon={<ReceiptText size={20}/>}/>
        <Metric title={t('expense.paid')} amount={report?.paidMinor??null} caption={t('expense.paidCaption')} tone="paid" icon={<ArrowDownLeft size={20}/>}/>
        <Metric title={t('expense.outstanding')} amount={report?.outstandingOnPeriodExpensesMinor??null} caption={t('expense.outstandingCaption')} tone="due" icon={<Clock3 size={20}/>}/>
      </div>
      {loadingReport&&<p className="expense-loading" role="status"><LoaderCircle size={16}/> {t('expense.reportLoading')}</p>}
      <div className="expense-overview-grid">
        <section className="expense-card expense-breakdown">
          <div className="expense-card-heading"><div><span className="expense-overline">CATEGORY BREAKDOWN</span><h2>{t('expense.byCategory')}</h2><p>{t('expense.byDate')}</p></div><span className="expense-round-icon"><Filter size={18}/></span></div>
          {report&&report.byCategory.length>0?<div className="expense-breakdown-rows">
            {report.byCategory.slice(0,7).map(row=>{
              const rate=report.incurredMinor>0?Math.max(0,Math.min(100,row.incurredMinor/report.incurredMinor*100)):0;
              return <div className="expense-breakdown-row" key={row.key}>
                <div className="expense-breakdown-label"><strong>{row.key}</strong><span>{formatBDT(row.incurredMinor)}</span></div>
                <div className="expense-progress-track"><div style={{width:rate+'%'}}/></div>
                <small>{number(row.count)} {t('expense.expenseCount')}</small>
              </div>;
            })}
          </div>:!loadingReport&&<p className="expense-empty-inline">{t('expense.emptyPeriod')}</p>}
        </section>
        <section className="expense-card expense-snapshot">
          <span className="expense-overline">AT A GLANCE</span><h2>{t('expense.snapshot')}</h2>
          <div className="expense-snapshot-number"><span>{t('expense.totalDue')}</span><strong>{report?formatBDT(report.outstandingAllTimeMinor):'—'}</strong></div>
          <p>{t('expense.snapshotNote')}</p>
          <div className="expense-snapshot-separator"/>
          <div className="expense-snapshot-line"><span>{t('expense.periodCount')}</span><strong>{report?.expenseCount??'—'}</strong></div>
          <div className="expense-snapshot-line"><span>{t('expense.generatedAt')}</span><strong>{report?new Date(report.generatedAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}):'—'}</strong></div>
          <div className="expense-snapshot-actions">
            <button type="button" onClick={()=>setSection('history')}>{t('expense.viewAll')} <ArrowRight size={16}/></button>
            <button type="button" onClick={()=>{void expenseApi.exportCsv(shopId,from,to).catch(e=>setError(getError(e)));}} disabled={!dateOk}><Download size={16}/> CSV</button>
          </div>
        </section>
      </div>
      <section className="expense-card expense-recent">
        <div className="expense-card-heading"><div><span className="expense-overline">RECENT RECORDS</span><h2>{t('expense.recent')}</h2><p>{t('expense.recentDesc')}</p></div>
          <button className="expense-text-button" type="button" onClick={()=>setSection('history')}>{t('expense.showAll')} <ArrowRight size={16}/></button>
        </div>
        <ExpenseRows rows={featured} loading={loadingList} onOpen={id=>void openDetail(id)}/>
      </section>
    </>}

    {section==='history'&&<section className="expense-card expense-history">
      <div className="expense-card-heading"><div><span className="expense-overline">EXPENSE LEDGER</span><h2>{t('expense.history')}</h2><p>{t('expense.ledgerDesc')}</p></div>
        <span className="expense-total-records">{number(list?.total??0)} {t('expense.records')}</span>
      </div>
      <div className="expense-filters">
        <form className="expense-search" onSubmit={e=>{e.preventDefault();setQuery(queryText.trim().slice(0,100));setPage(1);}}><Search size={17}/>
          <input aria-label={t('expense.search')} placeholder={t('expense.searchPlaceholder')} maxLength={100} value={queryText} onChange={e=>setQueryText(e.target.value)}/>
          <button type="submit">{t('expense.searchAction')}</button>
        </form>
        <select aria-label={t('expense.categoryFilter')} value={categoryId} onChange={e=>{setCategoryId(e.target.value);setPage(1);}}><option value="">{t('expense.allCategories')}</option>{categoriesByName.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label={t('expense.paymentFilter')} value={paymentFilter} onChange={e=>{setPaymentFilter(e.target.value as ExpensePaymentStatus|'');setPage(1);}}>
          <option value="">{t('expense.allPayments')}</option><option value="PAID">{t('expense.statusPaid')}</option><option value="PARTIAL">{t('expense.partial')}</option><option value="UNPAID">{t('expense.unpaid')}</option>
        </select>
        <select aria-label={t('expense.lifecycleFilter')} value={lifecycle} onChange={e=>{setLifecycle(e.target.value as ExpenseLifecycle|'');setPage(1);}}>
          <option value="ACTIVE">{t('expense.active')}</option><option value="VOIDED">{t('expense.void')}</option><option value="">{t('expense.allRecords')}</option>
        </select>
      </div>
      <ExpenseRows rows={listItems} loading={loadingList} onOpen={id=>void openDetail(id)}/>
      <div className="expense-pagination"><span>{list?.total??0}টির মধ্যে {list?.total?((page-1)*25+1):0}–{Math.min(page*25,list?.total??0)}</span>
        <div><button type="button" aria-label={t('expense.previousPage')} disabled={page<=1||loadingList} onClick={()=>setPage(n=>Math.max(1,n-1))}><ChevronLeft size={18}/></button>
          <strong>{page} / {totalPages}</strong>
          <button type="button" aria-label={t('expense.nextPage')} disabled={loadingList||!list?.hasNext} onClick={()=>setPage(n=>n+1)}><ChevronRight size={18}/></button>
        </div>
      </div>
    </section>}

    {section==='categories'&&<section className="expense-card expense-categories">
      <div className="expense-card-heading"><div><span className="expense-overline">SHOP CATEGORIES</span><h2>{t('expense.categoryTitle')}</h2><p>{t('expense.categoryDesc')}</p></div></div>
      <form className="expense-category-form" onSubmit={saveCategory}>
        <label>{t('expense.categoryName')} <input maxLength={80} aria-label={t('expense.newCategory')} value={newCategory} disabled={!canWrite} onChange={e=>setNewCategory(e.target.value)} placeholder={t('expense.categoryExample')}/></label>
        <button className="expense-primary" type="submit" disabled={!canWrite||!newCategory.trim()}><Plus size={17}/> {t('expense.addCategory')}</button>
      </form>
      {categories.length===0?<div className="expense-empty-categories"><FolderPlus size={25}/><strong>{t('expense.noCategories')}</strong><p>{t('expense.noCategoriesDesc')}</p>
        <button type="button" className="expense-outline" disabled={!canWrite} onClick={()=>mutation('ডিফল্ট ক্যাটাগরি',key=>expenseApi.initializeCategories(shopId,key),async()=>{await loadCategories();setNotice('ডিফল্ট ক্যাটাগরি তৈরি হয়েছে।');})}>ডিফল্ট ক্যাটাগরি তৈরি করুন</button>
      </div>:<div className="expense-category-list">
        {categoriesByName.map(c=><div className="expense-category-item" key={c.id}>
          <span className="expense-category-avatar"><FolderPlus size={18}/></span>
          {editingCategory===c.id?<form className="expense-rename" onSubmit={e=>{e.preventDefault();updateCategory(c,c.active,renamedCategory);}}>
            <input aria-label={t('expense.renameCategory')} maxLength={80} value={renamedCategory} onChange={e=>setRenamedCategory(e.target.value)}/>
            <button type="submit" disabled={!canWrite}>{t('expense.save')}</button><button type="button" onClick={()=>setEditingCategory(null)}>{t('expense.dismiss')}</button>
          </form>:<>
            <div className="expense-category-name"><strong>{c.name}</strong><small>{t(c.active?'expense.activeCategory':'expense.archivedCategory')}</small></div>
            <span className={'expense-category-state '+(c.active?'live':'archived')}>{t(c.active?'expense.active':'expense.archive')}</span>
            <button className="expense-outline" type="button" disabled={!canWrite} onClick={()=>{setEditingCategory(c.id);setRenamedCategory(c.name);}}>{t('expense.rename')}</button>
            <button className="expense-quiet" type="button" disabled={!canWrite} onClick={()=>updateCategory(c,!c.active,c.name)}>{t(c.active?'expense.archive':'expense.restore')}</button>
          </>}
        </div>)}
      </div>}
    </section>}

    <p className="expense-disclaimer"><ShieldCheck size={16}/> {t('expense.disclaimer')}</p>

    {showAdd&&<div className="expense-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy&&!pendingLabel)setShowAdd(false);}}>
      <section className="expense-modal expense-add-modal" role="dialog" aria-modal="true" aria-labelledby="expense-add-title" onKeyDown={e=>{if(e.key==='Escape'&&!busy&&!pendingLabel)setShowAdd(false);}}>
        <div className="expense-modal-heading"><div><span className="expense-overline">NEW EXPENSE</span><h2 id="expense-add-title">{t('expense.newTitle')}</h2><p>{t('expense.newDesc')}</p></div>
          <button type="button" className="expense-close" aria-label={t('expense.closeAdd')} disabled={busy||!!pendingLabel} onClick={()=>setShowAdd(false)}><X size={20}/></button>
        </div>
        <form onSubmit={submitExpense} className="expense-add-form">
          <DocumentScanAssist shopId={shopId} disabled={!canWrite}
            fields={[
              {key:'description',label:'ব্যয়ের বিবরণ'},
              {key:'payee',label:'প্রাপকের নাম'},
              {key:'amount',label:'ব্যয়ের পরিমাণ (BDT)'},
              {key:'reference',label:'রেফারেন্স'},
              {key:'date',label:'ব্যয়ের তারিখ'}
            ]}
            onApply={draft=>{
              if(draft.description)setTitle(draft.description);
              if(draft.payee)setPayee(draft.payee);
              if(draft.amount)setAmount(draft.amount);
              if(draft.reference)setReference(draft.reference);
              if(draft.date&&/^\d{4}-\d{2}-\d{2}$/.test(draft.date))setSpentOn(draft.date);
            }}/>

          {categoryChoices.length===0&&<div className="expense-banner" role="status">{t('expense.needsCategories')} <button type="button" className="expense-outline" onClick={()=>{setShowAdd(false);setSection('categories');}}>{t('expense.setCategories')}</button></div>}
          <div className="expense-form-grid">
            <label className="expense-field"><span>{t('expense.category')} *</span><select aria-label={t('expense.categoryTitle')} autoFocus required value={category} disabled={busy||!!pendingLabel} onChange={e=>setCategory(e.target.value)}>
              <option value="">{t('expense.selectCat')}</option>{categoryChoices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
            <label className="expense-field"><span>{t('expense.expenseDate')} *</span><input type="date" aria-label={t('expense.expenseDate')} required value={spentOn} disabled={busy||!!pendingLabel} onChange={e=>setSpentOn(e.target.value)}/></label>
            <label className="expense-field expense-span-two"><span>{t('expense.description')} *</span><input maxLength={160} aria-label={t('expense.expenseName')} placeholder={t('expense.exampleExpense')} required value={title} disabled={busy||!!pendingLabel} onChange={e=>setTitle(e.target.value)}/></label>
            <label className="expense-field"><span>{t('expense.payee')}</span><input maxLength={160} aria-label={t('expense.payeeInput')} placeholder={t('expense.payeePlaceholder')} value={payee} disabled={busy||!!pendingLabel} onChange={e=>setPayee(e.target.value)}/></label>
            <MoneyField label={t('expense.amount')+' *'} value={amount} onChange={setAmount} disabled={busy||!!pendingLabel}/>
            <label className="expense-field expense-span-two"><span>{t('expense.optionalNote')}</span><textarea maxLength={500} aria-label={t('expense.noteInput')} rows={2} placeholder={t('expense.notePlaceholder')} value={note} disabled={busy||!!pendingLabel} onChange={e=>setNote(e.target.value)}/></label>
          </div>
          <fieldset className="expense-payment-choice" disabled={busy||!!pendingLabel}>
            <legend>{t('expense.whenPay')}</legend>
            <div className="expense-choice-grid">
              <label className={choice==='full'?'selected':''}><input type="radio" name="expense-payment-choice" value="full" checked={choice==='full'} onChange={()=>setChoice('full')}/><span className="expense-choice-icon"><Check size={18}/></span><strong>{t('expense.payNow')}</strong><small>{t('expense.fullDesc')}</small></label>
              <label className={choice==='partial'?'selected':''}><input type="radio" name="expense-payment-choice" value="partial" checked={choice==='partial'} onChange={()=>setChoice('partial')}/><span className="expense-choice-icon"><Wallet size={18}/></span><strong>{t('expense.partialNow')}</strong><small>{t('expense.partialDesc')}</small></label>
              <label className={choice==='later'?'selected':''}><input type="radio" name="expense-payment-choice" value="later" checked={choice==='later'} onChange={()=>setChoice('later')}/><span className="expense-choice-icon"><Clock3 size={18}/></span><strong>{t('expense.laterNow')}</strong><small>{t('expense.laterDesc')}</small></label>
            </div>
          </fieldset>
          {choice!=='later'&&<div className="expense-form-grid expense-payment-fields">
            {choice==='partial'&&<MoneyField label={t('expense.partialAmount')+' *'} value={partial} onChange={setPartial} disabled={busy||!!pendingLabel}/>}
            <label className="expense-field"><span>{t('expense.method')}</span><select aria-label={t('expense.methodNew')} value={method} disabled={busy||!!pendingLabel} onChange={e=>setMethod(e.target.value as ExpensePaymentMethod)}>
              {METHOD_OPTIONS.map(o=><option key={o.value} value={o.value}>{t(o.value==='CASH'?'expense.cash':o.value==='MANUAL_MOBILE'?'expense.mobile':'expense.bank')}</option>)}
            </select></label>
            <label className="expense-field"><span>{t('expense.datePaid')}</span><input aria-label={t('expense.dateOfPayment')} type="date" value={paidOn} disabled={busy||!!pendingLabel} onChange={e=>setPaidOn(e.target.value)}/></label>
            <label className="expense-field"><span>{t('expense.reference')}</span><input aria-label={t('expense.reference')} placeholder={t('expense.optional')} maxLength={160} value={reference} disabled={busy||!!pendingLabel} onChange={e=>setReference(e.target.value)}/></label>
            {method!=='CASH'&&<p className="expense-manual-hint expense-span-two"><CircleAlert size={15}/> {t('expense.manualNote')}</p>}
          </div>}
          <div className="expense-form-footer"><span><ShieldCheck size={16}/> {t('expense.noDuplicate')}</span>
            <div><button className="expense-outline" type="button" disabled={busy||!!pendingLabel} onClick={()=>setShowAdd(false)}>{t('common.cancel')}</button>
              <button className="expense-primary" type="submit" disabled={!canWrite||categoryChoices.length===0}><ReceiptText size={17}/>{t(busy?'expense.saving':'expense.saveExpense')}</button>
            </div>
          </div>
          {pendingLabel&&!busy&&<button className="expense-outline" type="button" onClick={()=>void pending.current?.run()}>{t('expense.retrySame')}</button>}
        </form>
      </section>
    </div>}

    {detailLoading&&<div className="expense-drawer-backdrop"><div className="expense-drawer-loading" role="status"><LoaderCircle size={23}/> {t('expense.detailLoading')}</div></div>}
    {detail&&!showVoucher&&<div className="expense-drawer-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy&&!pendingLabel)setDetail(null);}}>
      <aside className="expense-drawer" role="dialog" aria-modal="true" aria-labelledby="expense-detail-title" onKeyDown={e=>{if(e.key==='Escape'&&!busy&&!pendingLabel)setDetail(null);}}>
        <div className="expense-drawer-top"><div><span className="expense-overline">EXPENSE DETAILS</span><h2 id="expense-detail-title">{detail.expense.title}</h2><p>#{detail.expense.id.slice(0,8).toUpperCase()} · {dayLabel(detail.expense.spentOn)}</p></div>
          <button type="button" autoFocus className="expense-close" aria-label={t('expense.closeDetail')} disabled={busy||!!pendingLabel} onClick={()=>setDetail(null)}><X size={20}/></button>
        </div>
        <div className="expense-drawer-body">
          <div className="expense-detail-state"><StatusPill expense={detail.expense}/><span>{detail.expense.categoryName}</span></div>
          <div className="expense-detail-total"><span>{t('expense.amount')}</span><strong>{formatBDT(detail.expense.amountMinor)}</strong>
            <div><span>{t('expense.paidShort')} <b>{formatBDT(detail.expense.paidMinor)}</b></span><span>{t('expense.dueShort')} <b>{formatBDT(detail.expense.dueMinor)}</b></span></div>
          </div>
          <div className="expense-detail-actions">
            <button type="button" disabled={!canWrite||(detail.expense as ExpenseDto&{payrollReversed?:boolean}).payrollReversed===true||detail.expense.status==='VOIDED'||detail.expense.dueMinor<=0} onClick={()=>selectAction('pay')}><Wallet size={16}/> {t('expense.payDue')}</button>
            <button type="button" disabled={!canWrite||detail.expense.status==='VOIDED'} onClick={()=>selectAction('correct')}><FilePenLine size={16}/> {t('expense.correct')}</button>
            <button type="button" onClick={()=>setShowVoucher(true)}><Printer size={16}/> {t('expense.voucher')}</button>
          </div>
          {detailAction==='pay'&&<form className="expense-detail-form" onSubmit={submitPayment}>
            <DocumentScanAssist shopId={shopId} disabled={!canWrite}
              fields={[{key:'amount',label:'পরিশোধের পরিমাণ (BDT)'},{key:'reference',label:'ব্যাংক / রসিদের রেফারেন্স'}]}
              onApply={draft=>{
                if(draft.amount)setDueAmount(draft.amount);
                if(draft.reference)setDueReference(draft.reference);
              }}/>
<h3>{t('expense.payDue')}</h3>
            <MoneyField label={t('expense.payAmount')} value={dueAmount} disabled={busy||!!pendingLabel} onChange={setDueAmount}/>
            <label className="expense-field"><span>{t('voucher.method')}</span><select aria-label={t('expense.correctPayment')} value={dueMethod} disabled={busy||!!pendingLabel} onChange={e=>setDueMethod(e.target.value as ExpensePaymentMethod)}>{METHOD_OPTIONS.map(o=><option key={o.value} value={o.value}>{t(o.value==='CASH'?'expense.cash':o.value==='MANUAL_MOBILE'?'expense.mobile':'expense.bank')}</option>)}</select></label>
            <label className="expense-field"><span>{t('expense.datePaid')}</span><input aria-label={t('expense.correctPaymentDate')} type="date" value={dueDate} disabled={busy||!!pendingLabel} onChange={e=>setDueDate(e.target.value)}/></label>
            <label className="expense-field"><span>{t('voucher.reference')}</span><input aria-label={t('expense.correctReference')} maxLength={160} value={dueReference} disabled={busy||!!pendingLabel} onChange={e=>setDueReference(e.target.value)}/></label>
            {dueMethod!=='CASH'&&<small>{t('expense.noAutoVerify')}</small>}
            <div className="expense-detail-form-buttons"><button type="button" onClick={()=>setDetailAction(null)} disabled={busy||!!pendingLabel}>{t('expense.dismiss')}</button><button type="submit" className="expense-primary" disabled={!canWrite}>{t('expense.savePayment')}</button></div>
          </form>}
          {detailAction==='correct'&&<form className="expense-detail-form" onSubmit={submitCorrection}><h3>{t('expense.correction')}</h3>
            <p>{t('expense.noFinancialEdit')}</p>
            <label className="expense-field"><span>{t('expense.expenseName')}</span><input aria-label={t('expense.correctedName')} maxLength={160} value={editTitle} disabled={busy||!!pendingLabel} onChange={e=>setEditTitle(e.target.value)}/></label>
            <label className="expense-field"><span>{t('expense.category')}</span><select aria-label={t('expense.correctedCategory')} value={editCategory} disabled={busy||!!pendingLabel} onChange={e=>setEditCategory(e.target.value)}>{categories.filter(c=>c.active||c.id===detail.expense.categoryId).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
            <label className="expense-field"><span>{t('expense.payeeShort')}</span><input aria-label={t('expense.correctedPayee')} maxLength={160} value={editPayee} disabled={busy||!!pendingLabel} onChange={e=>setEditPayee(e.target.value)}/></label>
            <label className="expense-field"><span>{t('expense.note')}</span><textarea aria-label={t('expense.correctedNote')} maxLength={500} value={editNote} disabled={busy||!!pendingLabel} onChange={e=>setEditNote(e.target.value)}/></label>
            <label className="expense-field"><span>{t('expense.correctionReason')}</span><textarea required minLength={8} maxLength={300} aria-label={t('expense.correctionReasonShort')} value={reason} disabled={busy||!!pendingLabel} onChange={e=>setReason(e.target.value)}/></label>
            <div className="expense-detail-form-buttons"><button type="button" onClick={()=>setDetailAction(null)} disabled={busy||!!pendingLabel}>{t('expense.dismiss')}</button><button className="expense-primary" type="submit" disabled={!canWrite}>{t('expense.saveCorrection')}</button></div>
          </form>}
          <section className="expense-detail-section"><h3>{t('expense.details')}</h3><dl>
            <div><dt>{t('expense.payeeShort')}</dt><dd>{detail.expense.paidTo||'—'}</dd></div>
            <div><dt>{t('expense.note')}</dt><dd>{detail.expense.note||'—'}</dd></div>
            <div><dt>{t('expense.createdBy')}</dt><dd>{detail.expense.createdByName}</dd></div>
          </dl></section>
          <section className="expense-detail-section"><h3>{t('expense.paymentHistory')} <span>{detail.payments.length}</span></h3>
            {detail.payments.length?detail.payments.map(p=><div className="expense-payment-row" key={p.id}><span className="expense-payment-icon"><Check size={17}/></span><div><strong>{t(p.method==='CASH'?'expense.payMethodCash':p.method==='MANUAL_MOBILE'?'expense.payMethodMobile':'expense.payMethodBank')}</strong><small>{dayLabel(p.paidOn)} · {p.recordedByName}</small>{p.reference&&<small>{t('voucher.reference')}: {p.reference}</small>}</div><b>{formatBDT(p.amountMinor)}</b></div>):<p className="expense-empty-inline">{t('expense.noPayment')}</p>}
          </section>
          <section className="expense-detail-section"><h3>{t('expense.auditHistory')} <span>{detail.audit.length}</span></h3>
            {detail.audit.map(item=><div className="expense-audit-item" key={item.id}><MoreHorizontal size={16}/><div><strong>{item.action}</strong><small>{new Date(item.createdAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</small>{item.reason&&<p>{item.reason}</p>}</div></div>)}
            {!detail.audit.length&&<p className="expense-empty-inline">{t('expense.noAudit')}</p>}
          </section>
          {detail.expense.status==='ACTIVE'&&detail.expense.paidMinor===0&&<>
            <button className="expense-void-trigger" type="button" disabled={!canWrite} onClick={()=>selectAction('void')}><Trash2 size={16}/> {t('expense.cancelExpense')}</button>
            {detailAction==='void'&&<form className="expense-detail-form expense-void-form" onSubmit={submitVoid}>
              <p>{t('expense.cancelNote')}</p>
              <label className="expense-field"><span>{t('expense.voidReason')}</span><textarea aria-label={t('expense.voidReasonShort')} required minLength={8} maxLength={300} disabled={busy||!!pendingLabel} value={reason} onChange={e=>setReason(e.target.value)}/></label>
              <div className="expense-detail-form-buttons"><button type="button" onClick={()=>setDetailAction(null)} disabled={busy||!!pendingLabel}>{t('expense.dismiss')}</button><button type="submit" disabled={!canWrite}>{t('expense.confirmVoid')}</button></div>
            </form>}
          </>}
          {pendingLabel&&!busy&&<button type="button" className="expense-outline" onClick={()=>void pending.current?.run()}>{t('expense.retrySame')}</button>}
        </div>
      </aside>
    </div>}
    {showVoucher&&detail&&<ExpenseVoucher detail={detail} shopName={shopName} onClose={()=>setShowVoucher(false)}/>}
  </section>;
}

function ExpenseRows({rows,loading,onOpen}:{rows:ExpenseDto[];loading:boolean;onOpen:(id:string)=>void}){
  const {t}=useLanguage();
  return <div className="expense-table-scroller">
    <table className="expense-table"><thead><tr><th>{t("expense.description")}</th><th>{t("app.date")}</th><th>{t("expense.amount")}</th><th>{t("expense.paidShort")}</th><th>{t("expense.dueShort")}</th><th>{t("app.status")}</th><th aria-label={t("expense.detailsLabel")}/></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
        <td data-label={t('expense.description')}><strong>{row.title}</strong><small>{row.categoryName}{row.paidTo?' · '+row.paidTo:''}</small></td>
        <td data-label={t('app.date')}>{dayLabel(row.spentOn)}</td>
        <td data-label={t('expense.amount')} className="expense-amount">{formatBDT(row.amountMinor)}</td>
        <td data-label={t('expense.paidShort')} className="expense-amount">{formatBDT(row.paidMinor)}</td>
        <td data-label={t('expense.dueShort')} className="expense-amount">{(row as ExpenseDto&{payrollReversed?:boolean}).payrollReversed?'—':formatBDT(row.dueMinor)}</td>
        <td data-label={t('app.status')}><StatusPill expense={row}/></td>
        <td className="expense-row-action"><button type="button" aria-label={row.title+' '+t('expense.openDetail')} onClick={()=>onOpen(row.id)}><ChevronRight size={19}/></button></td>
      </tr>)}
        {!rows.length&&<tr><td colSpan={7}><div className="expense-table-empty">{loading?<><LoaderCircle size={22}/> {t('expense.noExpensesLoading')}</>:<><ReceiptText size={25}/><strong>{t('expense.empty')}</strong><span>{t('expense.emptyHelp')}</span></>}</div></td></tr>}
      </tbody>
    </table>
  </div>;
}
