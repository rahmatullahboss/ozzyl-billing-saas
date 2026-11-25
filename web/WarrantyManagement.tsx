import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ClipboardList,PackageCheck,RefreshCw,ShieldCheck} from 'lucide-react';
import {useLanguage} from './i18n.js';
import type {
  WarrantyClaim,WarrantyClaimEvent,WarrantyClaimStatus,WarrantyCoverage,WarrantyPolicy
} from '../src/warranty-contract.js';
import {mayTransitionWarrantyClaim} from '../src/warranty-contract.js';
import './warranty-management.css';
import {ElectronicsSerialPanel} from './ElectronicsSerialPanel.js';
import {WarrantyExchangePanel} from './WarrantyExchangePanel.js';

type Tab='policies'|'coverages'|'claims'|'serials';
type CoverageRow=WarrantyCoverage&{invoiceStatus:string};
const allStatuses:WarrantyClaimStatus[]=['OPEN','IN_REPAIR','REPLACEMENT_APPROVED','RESOLVED','REJECTED'];
const words={
  bn:{
    title:'ওয়ারেন্টি ব্যবস্থাপনা',hint:'বিক্রির রসিদ থেকে ওয়ারেন্টি, সার্ভিস ও ক্লেইমের পূর্ণ ইতিহাস',
    policies:'পণ্যের ওয়ারেন্টি',coverages:'বিক্রিত পণ্যের ওয়ারেন্টি',claims:'সার্ভিস ক্লেইম',
    productSearch:'নাম বা SKU দিয়ে পণ্য খুঁজুন',
    choose:'পণ্য নির্বাচন করুন',duration:'ওয়ারেন্টির মেয়াদ (মাস)',zero:'০ = ওয়ারেন্টি নেই',
    provider:'যিনি ওয়ারেন্টি দেবেন',shop:'দোকান',brand:'ব্র্যান্ড / কোম্পানি',
    terms:'শর্তাবলি (ঐচ্ছিক)',save:'সেভ করুন',saving:'সেভ হচ্ছে…',search:'রসিদ নম্বর, নাম বা ফোন দিয়ে খুঁজুন',
    find:'খুঁজুন',refresh:'রিফ্রেশ',empty:'এখনো কোনো তথ্য নেই',
    expires:'মেয়াদ শেষ',active:'চালু',pending:'হস্তান্তর বাকি',cancelled:'বিল বাতিল / রিফান্ড',
    validUntil:'শেষ তারিখ',started:'শুরুর তারিখ',invoice:'বিল',quantity:'পরিমাণ',
    openClaim:'ক্লেইম খুলুন',complaint:'সমস্যার বিবরণ',serial:'সিরিয়াল / IMEI (ঐচ্ছিক)',
    record:'ক্লেইম রেকর্ড করুন',status:'অবস্থা',update:'অবস্থা পরিবর্তন করুন',
    note:'সার্ভিস নোট / সিদ্ধান্তের কারণ',history:'ইতিহাস দেখুন',
    OPEN:'ক্লেইম গ্রহণ',IN_REPAIR:'মেরামত চলছে',REPLACEMENT_APPROVED:'রিপ্লেসমেন্ট অনুমোদিত',
    RESOLVED:'সমাধান হয়েছে',REJECTED:'ক্লেইম বাতিল',
    noFinancial:'রিপ্লেসমেন্ট অনুমোদন স্টক বা টাকা স্বয়ংক্রিয়ভাবে বদলায় না।',
    saveDone:'ওয়ারেন্টির নিয়ম সেভ হয়েছে।',claimDone:'ক্লেইম রেকর্ড হয়েছে।',
    statusDone:'ক্লেইমের অবস্থা আপডেট হয়েছে।',selectStatus:'পরের অবস্থা নির্বাচন করুন',
    noMore:'এই ক্লেইমের আর কোনো পরিবর্তন করা যাবে না।'
  },
  en:{
    title:'Warranty management',hint:'Track warranty, service and claims against original sales invoices',
    policies:'Product policies',coverages:'Covered sales',claims:'Service claims',
    productSearch:'Search product name or SKU',
    choose:'Select product',duration:'Warranty duration (months)',zero:'0 = no warranty',
    provider:'Warranty provider',shop:'Shop',brand:'Brand / manufacturer',
    terms:'Terms (optional)',save:'Save',saving:'Saving…',search:'Search invoice, customer or phone',
    find:'Search',refresh:'Refresh',empty:'No records yet',
    expires:'Expired',active:'Active',pending:'Awaiting handover',cancelled:'Voided / refunded',
    validUntil:'Expires',started:'Starts',invoice:'Invoice',quantity:'Quantity',
    openClaim:'Open claim',complaint:'Describe the problem',serial:'Serial / IMEI (optional)',
    record:'Record claim',status:'Status',update:'Update status',
    note:'Service note / reason for decision',history:'Show history',
    OPEN:'Open',IN_REPAIR:'Under repair',REPLACEMENT_APPROVED:'Replacement approved',
    RESOLVED:'Resolved',REJECTED:'Rejected',
    noFinancial:'Approving a replacement does not automatically change stock or cash.',
    saveDone:'Warranty policy saved.',claimDone:'Claim recorded.',
    statusDone:'Claim status updated.',selectStatus:'Choose next status',
    noMore:'This claim cannot be changed further.'
  }
} as const;

class WarrantyRequestError extends Error{constructor(readonly status:number,message:string){super(message);}}
async function warrantyApi<T>(shopId:string,path:string,method='GET',body?:unknown,key?:string):Promise<T>{
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/warranty/'+path,{
    method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'Network error'}));
  if(!response.ok)throw new WarrantyRequestError(response.status,data.message||'Warranty request failed');
  return data as T;
}

export function WarrantyManagement({shopId}:{shopId:string}){
  const {language}=useLanguage(),w=words[language];
  const [tab,setTab]=useState<Tab>('policies'),[policies,setPolicies]=useState<WarrantyPolicy[]>([]);
  const [serialEnabled,setSerialEnabled]=useState(false);
  const [coverages,setCoverages]=useState<CoverageRow[]>([]),[claims,setClaims]=useState<WarrantyClaim[]>([]);
  const [search,setSearch]=useState(''),[policySearch,setPolicySearch]=useState(''),[selectedId,setSelectedId]=useState('');
  const [duration,setDuration]=useState('12'),[provider,setProvider]=useState<'SHOP'|'BRAND'>('SHOP');
  const [terms,setTerms]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [claimFor,setClaimFor]=useState<CoverageRow|null>(null),[complaint,setComplaint]=useState('');
  const [serial,setSerial]=useState(''),[workingClaim,setWorkingClaim]=useState<string|null>(null);
  const [statusTo,setStatusTo]=useState<WarrantyClaimStatus>('IN_REPAIR'),[statusNote,setStatusNote]=useState('');
  const [historyId,setHistoryId]=useState<string|null>(null),[events,setEvents]=useState<WarrantyClaimEvent[]>([]);
  const [exchangeClaim,setExchangeClaim]=useState<string|null>(null);
  const [repairLocations,setRepairLocations]=useState<{id:string;name:string;kind:string;active:boolean}[]>([]);
  const [repairSerial,setRepairSerial]=useState(''),[repairLocation,setRepairLocation]=useState(''),[repairConfirmed,setRepairConfirmed]=useState(false);
  const repairAttempt=useRef<{shop:string;claim:string;key:string;body:string}|null>(null);
  const claimAttempt=useRef<{shop:string;body:string;key:string}|null>(null);
  const openingPointerKey='ozzyl:warranty-opening:'+shopId;
  const [pendingOpening,setPendingOpening]=useState<{shop:string;key:string}|null>(null);
  const [openingBusy,setOpeningBusy]=useState(false);
  const openingInFlight=useRef(false),openingShop=useRef(shopId);openingShop.current=shopId;
  useEffect(()=>{claimAttempt.current=null;setPendingOpening(null);
    try{const key=localStorage.getItem(openingPointerKey);if(key&&/^[A-Za-z0-9_-]{16,100}$/.test(key))setPendingOpening({shop:shopId,key});}catch{/* no persistence */}
  },[openingPointerKey,shopId]);
  function forgetOpening(key:string){
    try{if(localStorage.getItem(openingPointerKey)===key)localStorage.removeItem(openingPointerKey);}catch{/* no persistence */}
    setPendingOpening(p=>p?.shop===shopId&&p.key===key?null:p);
    if(claimAttempt.current?.shop===shopId&&claimAttempt.current.key===key)claimAttempt.current=null;
  }
  async function postClaimOpening(path:'claims'|'serial-claims',body:object){
    if(openingInFlight.current)throw Error(language==='bn'?'আগের ক্লেইমের ফল যাচাই হচ্ছে।':'A claim opening or receipt check is in progress.');
    const encoded=JSON.stringify({path,body});
    let stored:string|null=null;try{stored=localStorage.getItem(openingPointerKey);}catch{/* use in-memory state */}
    const previous=stored??(pendingOpening?.shop===shopId?pendingOpening.key:null);
    if(previous&&(claimAttempt.current?.shop!==shopId||claimAttempt.current.key!==previous||claimAttempt.current.body!==encoded))
      throw Error(language==='bn'?'আগের ক্লেইমের রসিদ আগে যাচাই করুন।':'Check the previous claim opening receipt first.');
    if(claimAttempt.current?.shop!==shopId||claimAttempt.current.body!==encoded)claimAttempt.current={shop:shopId,body:encoded,key:crypto.randomUUID()};
    const key=claimAttempt.current.key;
    setPendingOpening({shop:shopId,key});try{localStorage.setItem(openingPointerKey,key);}catch{/* in-memory only */}
    openingInFlight.current=true;setOpeningBusy(true);
    try{await warrantyApi(shopId,path,'POST',body,key);forgetOpening(key);}
    catch(e){if(!previous&&e instanceof WarrantyRequestError&&[400,401,403,404,422].includes(e.status))forgetOpening(key);throw e;}
    finally{openingInFlight.current=false;setOpeningBusy(false);}
  }
  async function checkOpening(){
    if(pendingOpening?.shop!==shopId||openingInFlight.current)return;
    const key=pendingOpening.key;openingInFlight.current=true;setOpeningBusy(true);setError('');setNotice('');
    try{const r=await warrantyApi<{committed:boolean;id?:string;eventId?:string;serialUnitId?:string}>(shopId,'claim-opening-receipt','GET',undefined,key);
      if(openingShop.current!==shopId)return;
      if(r.committed&&r.id&&r.eventId){forgetOpening(key);setClaimFor(null);setTab('claims');await load('claims');setNotice(language==='bn'?'ক্লেইম খোলার সংরক্ষিত রসিদ যাচাই হয়েছে।':'Committed claim opening receipt verified.');}
      else setError(language==='bn'?'সংরক্ষিত রসিদ পাওয়া যায়নি; ক্লেইম ইতিহাস যাচাই করুন।':'No committed opening receipt found; review claim history.');
    }catch(e){if(openingShop.current===shopId)setError((e as Error).message);}finally{openingInFlight.current=false;setOpeningBusy(false);}
  }
  const pointerKey='ozzyl:warranty-receipt:'+shopId;
  // Only opaque IDs are stored. Never persist complaint, note, serial or physical evidence.
  const [pendingReceipt,setPendingReceipt]=useState<{claim:string;key:string}|null>(null);
  const [checkingReceipt,setCheckingReceipt]=useState(false);
  useEffect(()=>{setPendingReceipt(null);try{const raw=localStorage.getItem(pointerKey);if(raw){
    const o=JSON.parse(raw);if(typeof o.claim==='string'&&typeof o.key==='string'&&/^[0-9a-f-]{36}$/i.test(o.claim)&&/^[A-Za-z0-9_-]{16,100}$/.test(o.key))setPendingReceipt({claim:o.claim,key:o.key});
  }}catch{/* unavailable storage does not authorize replay */}},[pointerKey]);
  function forgetReceipt(){try{localStorage.removeItem(pointerKey);}catch{/* no persistence */}setPendingReceipt(null);}
  async function checkReceipt(){
   if(!pendingReceipt||checkingReceipt)return;setCheckingReceipt(true);setError('');setNotice('');
   const attempt=pendingReceipt;
   try{
    const r=await warrantyApi<{committed:boolean;id?:string;eventId?:string;status?:WarrantyClaimStatus}>(shopId,'claims/'+attempt.claim+'/receipt','GET',undefined,attempt.key);
    if(r.committed&&r.id===attempt.claim&&typeof r.eventId==='string'){
     forgetReceipt();repairAttempt.current=null;setWorkingClaim(null);setStatusNote('');await load('claims');setNotice(language==='bn'?'সার্ভারের সংরক্ষিত রসিদ যাচাই হয়েছে।':'Committed service receipt verified.');
    }else setError(language==='bn'?'সংরক্ষিত রসিদ পাওয়া যায়নি। একই অনুরোধের ফল অনিশ্চিত; ইতিহাস যাচাই করুন।':'No committed receipt found yet. Outcome remains uncertain; check claim history.');
   }catch(e){setError((e as Error).message);}finally{setCheckingReceipt(false);}
  }
  const requestSerial=useRef(0);
  const selected=policies.find(x=>x.productId===selectedId);
  const date=(value:string|null)=>value?
    new Date(value).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric'}):'—';
  const eligible=(c:CoverageRow)=>c.invoiceStatus==='POSTED'&&!!c.startedAt&&!!c.expiresAt&&
    Date.parse(c.startedAt)<=Date.now()&&Date.parse(c.expiresAt)>Date.now();
  const coverageState=(c:CoverageRow)=>{
    if(c.invoiceStatus!=='POSTED')return w.cancelled;
    if(!c.startedAt)return w.pending;
    return eligible(c)?w.active:w.expires;
  };
  const selectedNext=useMemo(()=>claims.find(c=>c.id===workingClaim),[claims,workingClaim]);
  const nextStatuses=selectedNext?allStatuses.filter(s=>mayTransitionWarrantyClaim(selectedNext.status,s)&&!((selectedNext.physicalRepairRequired||selectedNext.serialReplacementRequired)&&selectedNext.status==='REPLACEMENT_APPROVED'&&s==='RESOLVED')):[];
  const physicalRequired=!!selectedNext?.physicalRepairRequired&&(statusTo==='IN_REPAIR'||(!!selectedNext.physicalReceiptLocationId&&['RESOLVED','REJECTED'].includes(statusTo)));
  useEffect(()=>{let current=true;setRepairLocations([]);setRepairSerial('');setRepairConfirmed(false);setRepairLocation(selectedNext?.physicalReceiptLocationId??'');
    if(selectedNext?.physicalRepairRequired)void fetch('/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations',{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}}).then(async r=>{if(!r.ok)throw Error('Service location unavailable');return await r.json();}).then(x=>{if(current)setRepairLocations(x.locations.filter((l:{kind:string;active:boolean})=>l.active&&['WAREHOUSE','QUARANTINE'].includes(l.kind)));}).catch(e=>{if(current)setError(e.message);});
    return()=>{current=false;};},[shopId,workingClaim]);

  async function load(kind:Tab,filter=''){
    const serialNumber=++requestSerial.current;
    setLoading(true);setError('');
    try{
      if(kind==='policies'){
        const r=await warrantyApi<{policies:WarrantyPolicy[]}>(shopId,'policies?search='+encodeURIComponent(filter));
        if(serialNumber===requestSerial.current)setPolicies(r.policies);
      }else if(kind==='coverages'){
        const r=await warrantyApi<{coverages:CoverageRow[]}>(shopId,'coverages?search='+encodeURIComponent(filter));
        if(serialNumber===requestSerial.current)setCoverages(r.coverages);
      }else if(kind==='claims'){
        const r=await warrantyApi<{claims:WarrantyClaim[]}>(shopId,'claims');
        if(serialNumber===requestSerial.current)setClaims(r.claims);
      }
    }catch(e){if(serialNumber===requestSerial.current)setError((e as Error).message);}
    finally{if(serialNumber===requestSerial.current)setLoading(false);}
  }
  useEffect(()=>{
    let current=true;
    setSerialEnabled(false);
    void warrantyApi<{enabled:boolean}>(shopId,'serial-capability')
      .then(x=>{if(current)setSerialEnabled(x.enabled);}).catch(()=>undefined);
    ++requestSerial.current;
    setPolicies([]);setCoverages([]);setClaims([]);setSelectedId('');setClaimFor(null);
    setWorkingClaim(null);setHistoryId(null);setExchangeClaim(null);setError('');setNotice('');
    void load(tab);
    return ()=>{current=false;++requestSerial.current;};
  },[shopId]);
  useEffect(()=>{if(tab!=='serials')void load(tab,tab==='coverages'?search:'');},[tab]);

  function selectProduct(id:string){
    setSelectedId(id);
    const p=policies.find(x=>x.productId===id);
    setDuration(String(p?.durationMonths??12));setProvider(p?.provider??'SHOP');setTerms(p?.terms??'');
  }
  async function savePolicy(e:React.FormEvent){
    e.preventDefault();if(!selectedId||busy)return;
    const months=Number(duration);
    if(!Number.isInteger(months)||months<0||months>120){setError('0–120 months only');return;}
    setBusy(true);setError('');setNotice('');
    try{
      await warrantyApi(shopId,'policies/'+encodeURIComponent(selectedId),'PUT',{
        durationMonths:months,provider,terms
      });
      await load('policies',policySearch);setNotice(w.saveDone);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function createClaim(e:React.FormEvent){
    e.preventDefault();if(!claimFor||busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const body={coverageId:claimFor.id,serialNumber:serial.trim()||null,complaint:complaint.trim()};
      await postClaimOpening('claims',body);
      setClaimFor(null);setSerial('');setComplaint('');setTab('claims');setNotice(w.claimDone);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function changeStatus(e:React.FormEvent){
    e.preventDefault();if(!workingClaim||busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const body={status:statusTo,note:statusNote.trim(),...(physicalRequired?{physicalEvidence:{serialNumber:repairSerial.trim(),locationId:repairLocation,confirmed:repairConfirmed}}:{})};
      if(physicalRequired&&(!repairConfirmed||repairSerial.trim().toUpperCase()!==selectedNext?.serialNumber?.trim().toUpperCase()||!repairLocation||statusNote.trim().length<12))throw Error(language==='bn'?'প্রকৃত সিরিয়াল, সার্ভিস লোকেশন ও গ্রহণ/ফেরত নিশ্চিত করুন।':'Confirm the actual serial, service location and physical receipt/handover.');
      const encoded=JSON.stringify(body);if(pendingReceipt&&(pendingReceipt.claim!==workingClaim||repairAttempt.current?.key!==pendingReceipt.key||repairAttempt.current.body!==encoded))throw Error(language==='bn'?'আগের অনুরোধের রসিদ আগে যাচাই করুন।':'Check the previous request receipt before posting a different action.');
      if(repairAttempt.current?.shop!==shopId||repairAttempt.current.claim!==workingClaim||repairAttempt.current.body!==encoded)repairAttempt.current={shop:shopId,claim:workingClaim,key:crypto.randomUUID(),body:encoded};
      const ptr={claim:workingClaim,key:repairAttempt.current.key};setPendingReceipt(ptr);
      try{localStorage.setItem(pointerKey,JSON.stringify(ptr));}catch{/* in-memory only */}
      try{
       await warrantyApi(shopId,'claims/'+workingClaim+'/status','POST',body,repairAttempt.current.key);repairAttempt.current=null;forgetReceipt();
      }catch(e){
       if(e instanceof WarrantyRequestError&&e.status>=400&&e.status<500&&![408,409,429].includes(e.status)){forgetReceipt();repairAttempt.current=null;}
       throw e;
      }
      setWorkingClaim(null);setStatusNote('');await load('claims');setNotice(w.statusDone);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function showHistory(id:string){
    if(historyId===id){setHistoryId(null);return;}
    try{
      const result=await warrantyApi<{events:WarrantyClaimEvent[]}>(shopId,'claims/'+id+'/events');
      setHistoryId(id);setEvents(result.events);setError('');
    }catch(e){setError((e as Error).message);}
  }

  return <section className="warranty-workspace">
    <div className="heading">
      <div><div className="eyebrow">WARRANTY & SERVICE</div><h1>{w.title}</h1><p>{w.hint}</p></div>
      <ShieldCheck size={32} aria-hidden="true"/>
    </div>
    <nav className="warranty-tabs" aria-label={w.title}>
      {([...(['policies','coverages','claims'] as const),...(serialEnabled?(['serials'] as const):[])] as Tab[]).map((item,i)=>
        <button type="button" className={tab===item?'primary':'secondary'} aria-current={tab===item?'page':undefined}
          onClick={()=>{setTab(item);setClaimFor(null);setWorkingClaim(null);setNotice('');}} key={item}>
          {i===0?<PackageCheck size={17}/>:i===1?<ShieldCheck size={17}/>:<ClipboardList size={17}/>}
          {item==='serials'?(language==='bn'?'সিরিয়াল / IMEI':'Serial / IMEI'):w[item]}
        </button>)}
    </nav>
    {pendingOpening?.shop===shopId&&<aside className="panel" role="status">
      <p>{language==='bn'?'আগের ক্লেইম খোলার ফল যাচাই করুন। স্বয়ংক্রিয়ভাবে আবার পাঠানো হবে না।':'Verify the previous claim opening. Nothing will be replayed automatically.'}</p>
      <button type="button" className="secondary" disabled={openingBusy||busy} onClick={()=>void checkOpening()}>{language==='bn'?'ক্লেইম খোলার রসিদ যাচাই':'Check claim opening receipt'}</button>
      <button type="button" className="secondary" disabled={openingBusy||busy} onClick={()=>{setTab('claims');void load('claims');}}>{w.history}</button>
      <button type="button" className="secondary" disabled={openingBusy||busy} onClick={()=>{if(window.confirm(language==='bn'?'সার্ভারের ইতিহাস যাচাই করে স্থানীয় রেফারেন্স বাদ দিতে চান?':'Discard local opening reference after reviewing server history?'))forgetOpening(pendingOpening.key);}}>{language==='bn'?'যাচাই শেষে রেফারেন্স বাদ দিন':'Discard opening reference after review'}</button>
    </aside>}
    {tab==='serials'&&serialEnabled&&<ElectronicsSerialPanel shopId={shopId} postClaimOpening={postClaimOpening}/>}

    {error&&<div className="alert error" role="alert">{error}<button type="button" onClick={()=>setError('')}>×</button></div>}
    {notice&&<div className="alert success" role="status">{notice}</div>}
    {loading&&<p role="status">{language==='bn'?'লোড হচ্ছে…':'Loading…'}</p>}
    {tab==='policies'&&<section className="panel warranty-card">
      <h2>{w.policies}</h2>
      <form className="warranty-search" onSubmit={e=>{e.preventDefault();void load('policies',policySearch);}}>
        <input maxLength={100} aria-label={w.productSearch} placeholder={w.productSearch}
          value={policySearch} onChange={e=>setPolicySearch(e.target.value)}/>
        <button className="secondary" type="submit">{w.find}</button>
      </form>
      <form className="warranty-form" onSubmit={e=>{void savePolicy(e);}}>
        <label>{w.choose}<select required value={selectedId} onChange={e=>selectProduct(e.target.value)}>
          <option value="">{w.choose}</option>
          {policies.filter(p=>p.active).map(p=><option key={p.productId} value={p.productId}>{p.productName}{p.sku?' · '+p.sku:''}{p.durationMonths?' · '+p.durationMonths+'m':''}</option>)}
        </select></label>
        <label>{w.duration}<input type="number" min={0} max={120} step={1} required value={duration} onChange={e=>setDuration(e.target.value)}/><small>{w.zero}</small></label>
        <label>{w.provider}<select value={provider} onChange={e=>setProvider(e.target.value as 'SHOP'|'BRAND')}>
          <option value="SHOP">{w.shop}</option><option value="BRAND">{w.brand}</option>
        </select></label>
        <label className="warranty-wide">{w.terms}<textarea maxLength={500} rows={3} value={terms} onChange={e=>setTerms(e.target.value)}/></label>
        <button className="primary" type="submit" disabled={!selected||busy}>{busy?w.saving:w.save}</button>
      </form>
    </section>}
    {tab==='coverages'&&<>
      <form className="warranty-search" onSubmit={e=>{e.preventDefault();void load('coverages',search);}}>
        <input aria-label={w.search} maxLength={100} placeholder={w.search} value={search} onChange={e=>setSearch(e.target.value)}/>
        <button className="primary" type="submit">{w.find}</button>
        <button className="secondary" type="button" onClick={()=>void load('coverages',search)}><RefreshCw size={16}/> {w.refresh}</button>
      </form>
      <div className="warranty-cards">
        {coverages.map(c=><article className="panel warranty-card" key={c.id}>
          <div className="warranty-card-head"><strong>{c.productName}</strong><span>{coverageState(c)}</span></div>
          <p>#{c.invoiceNumber} · {c.customerName||'Walk-in'} {c.customerPhone||''}</p>
          <p>{w.quantity}: {c.quantity} · {w.started}: {date(c.startedAt)} · {w.validUntil}: {date(c.expiresAt)}</p>
          <p>{c.provider==='BRAND'?w.brand:w.shop} · {c.durationMonths}m</p>
          {c.terms&&<p className="warranty-muted">{c.terms}</p>}
          <button className="secondary" type="button" disabled={!eligible(c)}
            onClick={()=>{setClaimFor(c);setComplaint('');setSerial('');}}>{w.openClaim}</button>
        </article>)}
      </div>
      {!loading&&coverages.length===0&&<p className="warranty-muted">{w.empty}</p>}
      {claimFor&&<form className="panel warranty-card warranty-claim-form" onSubmit={e=>{void createClaim(e);}}>
        <h2>{w.openClaim} · {claimFor.productName} #{claimFor.invoiceNumber}</h2>
        <label>{w.serial}<input maxLength={120} value={serial} onChange={e=>setSerial(e.target.value)}/></label>
        <label>{w.complaint}<textarea required minLength={5} maxLength={800} rows={3} value={complaint} onChange={e=>setComplaint(e.target.value)}/></label>
        <div className="warranty-actions"><button className="primary" type="submit" disabled={busy}>{w.record}</button>
          <button className="secondary" type="button" onClick={()=>setClaimFor(null)}>✕</button></div>
      </form>}
    </>}
    {tab==='claims'&&<>
      {pendingReceipt&&<aside role="status" className="panel">
        <p>{language==='bn'?'আগের সার্ভিস অনুরোধের ফল যাচাই করুন। কোনো লেনদেন স্বয়ংক্রিয়ভাবে পুনরায় পাঠানো হবে না।':'Verify the previous service request. Nothing will be replayed automatically.'}</p>
        <button type="button" className="secondary" disabled={checkingReceipt||busy} onClick={()=>void checkReceipt()}>{language==='bn'?'সংরক্ষিত রসিদ যাচাই':'Check committed receipt'}</button>
        <button type="button" className="secondary" disabled={checkingReceipt||busy} onClick={()=>void showHistory(pendingReceipt.claim)}>{w.history}</button>
        <button type="button" className="secondary" disabled={checkingReceipt||busy} onClick={()=>{if(window.confirm(language==='bn'?'সার্ভারের ইতিহাস দেখে প্রকৃত অবস্থা যাচাই করেছেন এবং এই স্থানীয় রেফারেন্স বাদ দিতে চান?':'Have you checked the server history and physical outcome? Discard this local reference?')){forgetReceipt();repairAttempt.current=null;}}}>{language==='bn'?'যাচাই শেষে স্থানীয় রেফারেন্স বাদ দিন':'Discard local reference after review'}</button>
      </aside>}
      <div className="warranty-actions"><button type="button" className="secondary" onClick={()=>void load('claims')}><RefreshCw size={16}/> {w.refresh}</button></div>
      <div className="warranty-cards">
        {claims.map(c=><article className="panel warranty-card" key={c.id}>
          <div className="warranty-card-head"><strong>{c.productName} · #{c.invoiceNumber}</strong><span>{w[c.status]}</span></div>
          <p>{c.customerName||'Walk-in'} {c.customerPhone||''} {c.serialNumber?' · '+c.serialNumber:''}</p>
          <p>{c.complaint}</p><p className="warranty-muted">{w.started}: {date(c.createdAt)}</p>
          <div className="warranty-actions">
            <button className="secondary" type="button" onClick={()=>void showHistory(c.id)}>{w.history}</button>
            {c.status==='REPLACEMENT_APPROVED'&&c.serialReplacementRequired&&
              <button className="primary" type="button" onClick={()=>{setExchangeClaim(c.id);setWorkingClaim(null);}}>
                {language==='bn'?'এক্সচেঞ্জ সম্পন্ন করুন':'Complete exchange'}
              </button>}
            {allStatuses.some(s=>mayTransitionWarrantyClaim(c.status,s))&&
              <button className="primary" type="button" onClick={()=>{
                setWorkingClaim(c.id);setStatusTo(allStatuses.find(s=>mayTransitionWarrantyClaim(c.status,s)&&!((c.physicalRepairRequired||c.serialReplacementRequired)&&c.status==='REPLACEMENT_APPROVED'&&s==='RESOLVED'))!);
                setStatusNote('');
              }}>{w.update}</button>}
          </div>
          {historyId===c.id&&<ol className="warranty-history">{events.map(e=><li key={e.id}><strong>{w[e.status]}</strong> · {date(e.recordedAt)}<p>{e.note}</p>{e.originalReturnId&&<p><small>{language==='bn'?'অরিজিনাল রিটার্ন':'Original return'}: {e.originalReturnId}</small></p>}
               {e.replacementInvoiceId&&<p><small>{language==='bn'?'রিপ্লেসমেন্ট মেমো':'Replacement invoice'}: {e.replacementInvoiceId}</small></p>}
               {e.replacementSerialUnitId&&<p><small>{language==='bn'?'নতুন সিরিয়াল ইউনিট':'Replacement serial unit'}: {e.replacementSerialUnitId}</small></p>}
               {e.physicalAction&&<small>{e.physicalAction==='RECEIVE'?'Physical receipt':'Physical handback'} · {date(e.recordedAt)}</small>}</li>)}</ol>}
          {workingClaim===c.id&&<form className="warranty-form warranty-inline" onSubmit={e=>{void changeStatus(e);}}>
            {nextStatuses.length>0?<><label>{w.selectStatus}<select value={statusTo} onChange={e=>{setStatusTo(e.target.value as WarrantyClaimStatus);setRepairConfirmed(false);}}>
              {nextStatuses.map(s=><option value={s} key={s}>{w[s]}</option>)}</select></label>
              <label>{w.note}<textarea required minLength={3} maxLength={800} rows={3} value={statusNote} onChange={e=>setStatusNote(e.target.value)}/></label>
              {physicalRequired&&<fieldset disabled={busy}><legend>{statusTo==='IN_REPAIR'?(language==='bn'?'মেরামতের জন্য প্রকৃত পণ্য গ্রহণ':'Physical repair intake'):(language==='bn'?'গ্রাহকের কাছে প্রকৃত পণ্য ফেরত':'Physical customer handback')}</legend>
                <label>{w.serial}<input required autoComplete="off" value={repairSerial} onChange={e=>{setRepairSerial(e.target.value);setRepairConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>
                <label>{language==='bn'?'সার্ভিস লোকেশন':'Service location'}<select required value={repairLocation} disabled={!!selectedNext?.physicalReceiptLocationId} onChange={e=>{setRepairLocation(e.target.value);setRepairConfirmed(false);}}>
                 <option value="">—</option>{repairLocations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
                </select></label>
                <label><input type="checkbox" checked={repairConfirmed} onChange={e=>setRepairConfirmed(e.target.checked)}/>{language==='bn'?'প্রকৃত সিরিয়াল ও পণ্য হাতে যাচাই করেছি':'I physically verified the exact serial and item'}</label>
              </fieldset>}
              {(selectedNext?.physicalRepairRequired||selectedNext?.serialReplacementRequired)&&selectedNext.status==='REPLACEMENT_APPROVED'&&<p role="status">{language==='bn'?'Replacement হস্তান্তর আলাদা অনুমোদিত stock/exchange workflow ছাড়া সম্পন্ন করা যাবে না।':'Replacement handover requires the separate governed stock/exchange workflow.'}</p>}
              <p className="warranty-muted">{w.noFinancial}</p>
              <div className="warranty-actions"><button className="primary" disabled={busy}>{w.save}</button>
                <button type="button" className="secondary" onClick={()=>setWorkingClaim(null)}>✕</button></div></>:<p>{w.noMore}</p>}
          </form>}
        </article>)}
      </div>
      {exchangeClaim&&claims.find(c=>c.id===exchangeClaim)&&
        <WarrantyExchangePanel shopId={shopId} claim={claims.find(c=>c.id===exchangeClaim)!}
          api={warrantyApi} language={language} onClose={()=>setExchangeClaim(null)}
          onComplete={()=>void load('claims')}/>}
      {!loading&&claims.length===0&&<p className="warranty-muted">{w.empty}</p>}
    </>}
  </section>;
}
export default WarrantyManagement;
