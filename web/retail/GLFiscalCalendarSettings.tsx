import React,{useEffect,useState} from 'react';
import {fiscalPeriodPreview} from '../../shared/gl-fiscal-calendar-preview.js';
import {GLAccountingPeriods} from './GLAccountingPeriods.js';
import {GLJournalReports} from './GLJournalReports.js';
import {GLCogsSourceCheck} from './GLCogsSourceCheck.js';
import {GLCogsJournalReconciliation} from './GLCogsJournalReconciliation.js';
import {GLInventoryAssetParity} from './GLInventoryAssetParity.js';
import {GLReturnCogsSourceReview} from './GLReturnCogsSourceReview.js';
import './gl-fiscal-calendar.css';

type Policy={
  fiscalYearStartMonth:number;timezone:'Asia/Dhaka';
  cadence:'MONTHLY';revision:string;
};
type ReadResponse={
  mode:'FISCAL_CONFIG_ONLY';configured:boolean;policy:Policy|null;
  todayDhaka:string;canOpenPeriod:false;canClosePeriod:false;
  canPostJournal:false;financeReportsChanged:false;
};
const months=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই',
  'আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
async function api<T>(shopId:string,method:'GET'|'PUT',body?:unknown):Promise<T>{
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/fiscal-calendar',{
    method,credentials:'same-origin',headers:{'Content-Type':'application/json','x-ozzyl-client':'1'},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  if(!response.ok)throw Error(response.status===409?
    'অন্য পরিবর্তন আগে সেভ হয়েছে। Refresh দিয়ে নতুন version লোড করুন।':
    response.status===403?'Owner-এর অনুমতি বা subscription সক্রিয় নেই।':
    response.status===422?'সঠিক হিসাববছরের শুরুর মাস নির্বাচন করুন।':
    'Fiscal Calendar পাওয়া যাচ্ছে না (HTTP '+response.status+')');
  return response.json() as Promise<T>;
}
function validGuard(value:ReadResponse){
  return value.mode==='FISCAL_CONFIG_ONLY'&&
    value.canOpenPeriod===false&&value.canClosePeriod===false&&
    value.canPostJournal===false&&value.financeReportsChanged===false&&
    typeof value.todayDhaka==='string'&&
    (value.policy===null||(value.policy.timezone==='Asia/Dhaka'&&
      value.policy.cadence==='MONTHLY'&&/^[1-9]\d*$/.test(value.policy.revision)&&
      Number.isInteger(value.policy.fiscalYearStartMonth)&&
      value.policy.fiscalYearStartMonth>=1&&value.policy.fiscalYearStartMonth<=12));
}
export function GLFiscalCalendarSettings({shopId}:{shopId:string}){
  const [policy,setPolicy]=useState<Policy|null>(null);
  const [selected,setSelected]=useState(1);
  const [referenceDay,setReferenceDay]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  useEffect(()=>{
    let alive=true;
    setLoading(true);setError('');setSuccess('');
    setPolicy(null);setReferenceDay('');setSelected(1);
    void api<ReadResponse>(shopId,'GET').then(value=>{
      if(!alive)return;
      if(!validGuard(value)||value.configured!==Boolean(value.policy))
        throw Error('UNSAFE_FISCAL_SOURCE');
      setPolicy(value.policy);setSelected(value.policy?.fiscalYearStartMonth??1);
      setReferenceDay(value.todayDhaka);setLoading(false);
    }).catch(()=>{if(alive){
      setError('Fiscal policy লোড বা যাচাই করা যায়নি; সেভ বন্ধ আছে।');
      setReferenceDay('');setLoading(false);
    }});
    return()=>{alive=false;};
  },[shopId,refresh]);
  const preview=referenceDay?(()=>{
    try{return fiscalPeriodPreview(referenceDay,selected);}
    catch{return null;}
  })():null;
  const changed=selected!==policy?.fiscalYearStartMonth;
  async function save(){
    if(loading||busy||!preview||!Number.isInteger(selected)||selected<1||selected>12)
      return;
    setBusy(true);setError('');setSuccess('');
    try{
      const before=Number(policy?.revision??'0');
      if(!Number.isSafeInteger(before))throw Error('UNSAFE_FISCAL_VERSION');
      const result=await api<{
        mode:'FISCAL_CONFIG_ONLY';policy:Policy;configured:true;
        canOpenPeriod:false;canClosePeriod:false;
        canPostJournal:false;financeReportsChanged:false;
      }>(shopId,'PUT',{fiscalYearStartMonth:selected,expectedRevision:before});
      // HTTP 200 alone is never enough to say Saved. Prove canonical version.
      if(result.mode!=='FISCAL_CONFIG_ONLY'||result.configured!==true||
        result.canOpenPeriod!==false||result.canClosePeriod!==false||
        result.canPostJournal!==false||result.financeReportsChanged!==false||
        result.policy?.fiscalYearStartMonth!==selected||
        result.policy?.timezone!=='Asia/Dhaka'||result.policy?.cadence!=='MONTHLY'||
        result.policy?.revision!==String(before+1))
        throw Error('Canonical version proof অনুপস্থিত; Refresh দিয়ে যাচাই করুন।');
      setPolicy(result.policy);
      setSuccess('Fiscal calendar configuration সেভ হয়েছে; কোনো period খোলা বা বন্ধ হয়নি।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="g17-fiscal-settings" aria-label="Owner fiscal calendar configuration">
    <details>
      <summary>Accounting Period Settings — শুধু Calendar Setup (Owner)</summary>
      <p className="g17-fiscal-note">মাসভিত্তিক হিসাববছর কোন মাসে শুরু হবে তা নির্ধারণ করুন।
        এই ক্যালেন্ডার শুধু ভবিষ্যৎ হিসাবরক্ষণ প্রস্তুতির জন্য। বর্তমান Finance report-এর
        তারিখ, বিল, পেমেন্ট বা কোনো ledger posting এতে পরিবর্তিত হবে না।</p>
      {error&&<p role="alert">{error}</p>}
      {success&&<p role="status">{success}</p>}
      {loading?<p role="status">Fiscal Calendar লোড হচ্ছে…</p>:<>
        <p className="g17-fiscal-note">
          {policy?'Configured · Revision '+policy.revision:'এখনো কনফিগার করা হয়নি। প্রাথমিক নির্বাচিত মাস কোনো Saved setting নয়।'}
          {' '} · Timezone: Asia/Dhaka · Period: Monthly
        </p>
        <div className="g17-fiscal-controls">
          <label>হিসাববছর শুরুর মাস
            <select aria-label="Fiscal year start month" value={selected}
              disabled={busy||!referenceDay}
              onChange={e=>{setSelected(Number(e.target.value));setSuccess('');setError('');}}>
              {months.map((name,i)=><option key={name} value={i+1}>{name}</option>)}
            </select>
          </label>
          <div className="g17-fiscal-actions">
            <button type="button" disabled={busy||!preview||!changed&&!!policy}
              onClick={()=>void save()}>{busy?'সেভ হচ্ছে…':'Save Calendar Setting'}</button>
            <button type="button" className="secondary" disabled={busy}
              onClick={()=>setRefresh(x=>x+1)}>Refresh</button>
          </div>
        </div>
        {preview&&<div className="g17-fiscal-preview" aria-label="Advisory fiscal date preview">
          <strong>তারিখের নমুনা (কোনো Accounting Period নয়)</strong>
          <p>হিসাববছর: {preview.fiscalYearStart} — {preview.fiscalYearEnd}</p>
          <p>বর্তমান মাস: {preview.currentMonthStart} — {preview.currentMonthEnd}</p>
          <p>বর্তমান তারিখ (Dhaka): {referenceDay}</p>
        </div>}
        <GLAccountingPeriods key={shopId} shopId={shopId} configured={!!policy}/>
        {referenceDay&&<GLJournalReports shopId={shopId} todayDhaka={referenceDay}/> }
        <GLCogsSourceCheck key={'cogs-'+shopId} shopId={shopId}/>
        <GLCogsJournalReconciliation key={'cogs-journal-'+shopId} shopId={shopId}/>
        <GLInventoryAssetParity key={'inventory-parity-'+shopId} shopId={shopId}/>
        <GLReturnCogsSourceReview key={'return-cogs-'+shopId} shopId={shopId}/>
        <p className="g17-fiscal-note">Journal Posting: এখনও সংযুক্ত নয়। Period state আর Calendar Setting আলাদা; Calendar পরিবর্তনে কোনো পুরোনো Journal বদলাবে না।</p>
      </>}
    </details>
  </section>;
}
