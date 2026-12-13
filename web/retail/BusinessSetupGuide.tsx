import React,{useEffect,useRef,useState} from 'react';
import {businessFocusSchema,type BusinessFocus} from '../../shared/business-focus-contract.js';
import {businessFocuses,businessSetupSteps,type BusinessSetupTarget} from './business-setup-guidance.js';
import {useLanguage} from '../i18n.js';
import './business-setup-guide.css';

const names:Record<BusinessFocus,[string,string]>={
  GENERAL:['সাধারণ দোকান','Retail'],GROCERY:['মুদি / গ্রোসারি','Grocery'],
  WHOLESALE:['পাইকারি','Wholesale'],PHARMACY:['ফার্মেসি','Pharmacy'],
  ELECTRONICS:['ইলেকট্রনিক্স','Electronics'],ONLINE:['অনলাইন স্টোর','Online store'],RESTAURANT:['রেস্টুরেন্ট / ক্যাফে','Restaurant / Cafe'],FASHION:['পোশাক / ফ্যাশন','Fashion & clothing']
};
type Saved={focus:BusinessFocus;version:number;advisoryOnly:true};
const endpoint=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/onboarding/business-focus';
function validate(value:unknown):Saved{
  if(!value||typeof value!=='object')throw new Error('INVALID_FOCUS_RESPONSE');
  const data=value as Partial<Saved>;
  const parsed=businessFocusSchema.safeParse(data.focus);
  if(!parsed.success||typeof data.version!=='number'||!Number.isSafeInteger(data.version)||data.version<0||data.version>=2147483647||data.advisoryOnly!==true)
    throw new Error('INVALID_FOCUS_RESPONSE');
  return {focus:parsed.data,version:data.version!,advisoryOnly:true};
}
export function BusinessSetupGuide({shopId,openTarget,onFocusSaved}:{
  shopId:string;openTarget:(target:BusinessSetupTarget)=>void;onFocusSaved?:(focus:BusinessFocus,version:number)=>void
}){
  const {language}=useLanguage(),bn=language==='bn';
  const [saved,setSaved]=useState<Saved|null>(null);
  const [selected,setSelected]=useState<BusinessFocus>('GENERAL');
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const activeShop=useRef(shopId);
  activeShop.current=shopId;
  async function fetchState(id:string,signal?:AbortSignal){
    const response=await fetch(endpoint(id),{credentials:'same-origin',cache:'no-store',signal});
    if(!response.ok)throw new Error('BUSINESS_FOCUS_READ_FAILED_'+response.status);
    return validate(await response.json());
  }
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    setSaved(null);setSelected('GENERAL');setLoading(true);setSaving(false);setError('');setNotice('');
    void fetchState(shopId,controller.signal).then(value=>{
      if(active){setSaved(value);setSelected(value.focus);}
    }).catch(e=>{
      if(active)setError(String((e as Error).message??e));
    }).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;controller.abort();};
  },[shopId]);
  async function reload(){
    if(saving)return;
    setLoading(true);setError('');setNotice('');
    const id=shopId;
    try{
      const value=await fetchState(id);
      if(activeShop.current===id){setSaved(value);setSelected(value.focus);}
    }catch(e){if(activeShop.current===id){setSaved(null);setError(String((e as Error).message??e));}}
    finally{if(activeShop.current===id)setLoading(false);}
  }
  async function save(){
    if(!saved||loading||saving||selected===saved.focus)return;
    const id=shopId;
    const focus=selected,expectedVersion=saved.version;
    setSaving(true);setError('');setNotice('');
    try{
      const response=await fetch(endpoint(id),{
        method:'PUT',credentials:'same-origin',cache:'no-store',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},
        body:JSON.stringify({focus,expectedVersion})
      });
      if(!response.ok){
        if(response.status===409)throw new Error('BUSINESS_FOCUS_STALE_RELOAD');
        throw new Error('BUSINESS_FOCUS_SAVE_FAILED_'+response.status);
      }
      const result=validate(await response.json());
      if(result.focus!==focus)throw new Error('BUSINESS_FOCUS_RESPONSE_MISMATCH');
      if(activeShop.current===id){setSaved(result);setSelected(result.focus);onFocusSaved?.(result.focus,result.version);setNotice(
        bn?'দোকানের ধরন সব ডিভাইসের জন্য সংরক্ষিত হয়েছে।':'Business focus saved for this shop across devices.');}
    }catch(e){if(activeShop.current===id)setError(String((e as Error).message??e));}
    finally{if(activeShop.current===id)setSaving(false);}
  }
  const busy=loading||saving;
  return <section className="panel account-business-guide" aria-label={bn?'ব্যবসার ধরনভিত্তিক সেটআপ গাইড':'Business setup guide'}>
    <h2>{bn?'আমার ব্যবসার জন্য সেটআপ গাইড':'Setup guide for my business'}</h2>
    <p>{bn?'ব্যবসার ধরন বেছে নিন। সংরক্ষণ করলে সব ডিভাইসে একই গাইড থাকবে।':'Choose your business focus; save it for every device in this shop.'}</p>
    {loading&&<p role="status">{bn?'সেটিংস যাচাই হচ্ছে…':'Loading shop settings…'}</p>}
    {error&&<p role="alert">{error==='BUSINESS_FOCUS_STALE_RELOAD'?(bn?'অন্য ডিভাইস থেকে সেটিংস পরিবর্তিত হয়েছে। বর্তমান অবস্থা আবার লোড করুন।':'Another device updated this setting. Reload the latest value.'):error} <button type="button" onClick={()=>void reload()} disabled={busy}>
      {bn?'আবার লোড করুন':'Reload'}</button></p>}
    {notice&&<p role="status">{notice}</p>}
    <div role="group" aria-label={bn?'ব্যবসার ধরন নির্বাচন':'Choose business focus'} className="business-focus-options">
      {businessFocuses.map(focus=><button key={focus} type="button"
        aria-pressed={selected===focus} disabled={busy||!saved}
        className={selected===focus?'business-focus-active':''}
        onClick={()=>{setSelected(focus);setNotice('');}}>{names[focus][bn?0:1]}</button>)}
    </div>
    <div className="business-focus-save">
      <button type="button" className="secondary" disabled={busy||!saved||selected===saved.focus}
        onClick={()=>void save()}>{saving?(bn?'সংরক্ষণ হচ্ছে…':'Saving…'):(bn?'দোকানের ধরন সংরক্ষণ':'Save business focus')}</button>
      {saved&&selected!==saved.focus&&<span role="status">{bn?'পরিবর্তন এখনো সংরক্ষিত নয়':'Unsaved change'}</span>}
      {saved&&<small>v{saved.version}</small>}
      <button type="button" className="secondary" disabled={busy} onClick={()=>void reload()}>
        {bn?'রিফ্রেশ':'Refresh'}</button>
    </div>
    {saved&&<div className="business-focus-actions">
      {businessSetupSteps(selected).map(step=><div key={step.target} className="business-focus-action">
        <div><strong>{bn?step.titleBn:step.titleEn}</strong><small>{bn?step.detailBn:step.detailEn}</small></div>
        <button type="button" className="secondary" onClick={()=>openTarget(step.target)} disabled={busy}>
          {bn?'খুলুন':'Open'}
        </button>
      </div>)}
    </div>}
    <p className="business-focus-note">{bn?
      'সংরক্ষিত ব্যবসার ধরন অনুযায়ী প্রধান কাজের মেনু ও ড্যাশবোর্ড বদলাবে। অনুমতি, লাইসেন্স, VAT, স্টক ও আর্থিক নিয়ন্ত্রণ অপরিবর্তিত থাকবে।':
      'The saved business type personalizes the workspace and dashboard. Permissions, licensing, tax, stock and financial controls remain unchanged.'}</p>
  </section>;
}
