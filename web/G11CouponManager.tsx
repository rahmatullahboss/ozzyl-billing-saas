import React,{useEffect,useState} from 'react';
import {formatBDT,takaToMinor} from '../src/money.js';
import {useLanguage} from './i18n.js';
import './g11-coupon-manager.css';
import {G11CouponScopeEditor} from './G11CouponScopeEditor.js';

type Offer=Readonly<{
 id:string;code:string;active:boolean;ever_activated:boolean;
 discountMode:'FIXED_MINOR'|'PERCENT_BPS';discountValue:string;
 minimumSubtotalMinor:string;maximumCouponDiscountMinor:string|null;
 startsAt:string;endsAt:string;campaignUseLimit:string;
 customerUseLimit:string;claims:number;
}>;
type Capability={managementEnabled:boolean;postingEnabled:boolean;
  eligibilitySchemaPresent?:boolean};
const path=(shop:string)=>'/api/shops/'+encodeURIComponent(shop)+'/g11/coupons';
const localTime=(ms:number)=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const r=await fetch(url,{...options,credentials:'same-origin',cache:'no-store',
    headers:{'accept':'application/json','content-type':'application/json',
      'x-ozzyl-client':'1',...(options.headers??{})}});
  const json=await r.json().catch(()=>null) as T&{message?:string};
  if(!r.ok)throw Error(json?.message??'Coupon request failed');
  return json;
}
export function G11CouponManager({shopId,owner}:{shopId:string;owner:boolean}){
  const {language}=useLanguage(),bn=language==='bn';
  const [available,setAvailable]=useState(false);
  const [posting,setPosting]=useState(false);
  const [scopeAvailable,setScopeAvailable]=useState(false);
  const [offers,setOffers]=useState<Offer[]>([]);
  const [open,setOpen]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [code,setCode]=useState('');
  const [mode,setMode]=useState<'FIXED_MINOR'|'PERCENT_BPS'>('FIXED_MINOR');
  const [value,setValue]=useState('');
  const [minSpend,setMinSpend]=useState('0');
  const [maxDiscount,setMaxDiscount]=useState('');
  const [limit,setLimit]=useState('100');
  const [perCustomer,setPerCustomer]=useState('1');
  const [starts,setStarts]=useState(()=>localTime(Date.now()+3600_000));
  const [ends,setEnds]=useState(()=>localTime(Date.now()+8*86400_000));
  const refresh=async()=>{const r=await request<{available:boolean;offers:Offer[]}>(path(shopId));
    setOffers(r.offers);};
  useEffect(()=>{
    setAvailable(false);setPosting(false);setScopeAvailable(false);setOffers([]);setOpen(false);setError('');
    if(!owner)return;
    const controller=new AbortController();
    void request<Capability>(path(shopId)+'/status',{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted){
        setAvailable(data.managementEnabled);setPosting(data.postingEnabled);
        setScopeAvailable(data.eligibilitySchemaPresent===true);
      }}).catch(()=>{if(!controller.signal.aborted)setAvailable(false)});
    return()=>controller.abort();
  },[shopId,owner]);
  useEffect(()=>{if(!available||!open||!owner)return;let alive=true;
    void refresh().catch(e=>{if(alive)setError((e as Error).message)});
    return()=>{alive=false;};
  },[available,open,shopId,owner]);
  if(!owner||!available)return null;
  async function create(event:React.FormEvent){
    event.preventDefault();if(loading)return;
    setLoading(true);setError('');setNotice('');
    try{
      const pct=Number(value),bps=Math.round(pct*100);
      if(mode==='PERCENT_BPS'&&(!Number.isFinite(pct)||bps<=0||bps>10000||
        Math.abs(pct*100-bps)>1e-6))throw Error('Percent must have at most 2 decimals');
      const discountValue=mode==='FIXED_MINOR'?String(takaToMinor(value)):String(bps);
      const body={
        code:code.trim().toUpperCase(),discountMode:mode,discountValue,
        minimumSubtotalMinor:String(takaToMinor(minSpend||'0')),
        maximumCouponDiscountMinor:maxDiscount?String(takaToMinor(maxDiscount)):null,
        startsAt:new Date(starts).toISOString(),endsAt:new Date(ends).toISOString(),
        campaignUseLimit:limit,customerUseLimit:perCustomer
      };
      await request(path(shopId),{method:'POST',body:JSON.stringify(body)});
      setCode('');setValue('');
      await refresh();
      setNotice(bn?'কুপন Draft সংরক্ষিত। চালু করতে আলাদা অনুমোদন দিন।':
        'Coupon draft saved. Activation requires a separate action.');
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  async function change(offer:Offer,action:'activate'|'close'){
    if(loading)return;
    if(!window.confirm(action==='activate'
      ?(bn?'এই কুপন চালু করবেন? একবার বন্ধ করলে আবার চালু করা যাবে না।':
        'Activate this coupon? A closed coupon cannot be reopened.')
      :(bn?'এই কুপন স্থায়ীভাবে বন্ধ করবেন?':'Permanently close this coupon?')))return;
    setLoading(true);setError('');setNotice('');
    try{
      await request(path(shopId)+'/'+offer.id+'/'+action,{method:'POST',body:'{}'});
      await refresh();
      setNotice(action==='activate'?(bn?'কুপন সক্রিয় হয়েছে।':'Coupon activated.'):
        (bn?'কুপন বন্ধ হয়েছে।':'Coupon closed.'));
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  return <details className="g11-owner-coupons" open={open}
      onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{bn?'কুপন ব্যবস্থাপনা — Owner Only':'Coupon management — Owner Only'}</summary>
    {open&&<div className="g11-owner-coupon-body">
      {!posting&&<p role="status">{bn?
        'কুপনের খসড়া প্রস্তুত করা যাবে, কিন্তু নতুন বিলের কুপন ব্যবহার এখনো বন্ধ।':
        'You can prepare coupon drafts, but coupon checkout posting is still OFF.'}</p>}
      {error&&<p role="alert" className="g11-owner-coupon-error">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      <form onSubmit={e=>void create(e)} className="g11-owner-coupon-form">
        <label>{bn?'কুপন কোড':'Coupon code'}
          <input required value={code} maxLength={32} minLength={4}
            placeholder="SHOP2026" pattern="[A-Za-z0-9][A-Za-z0-9_-]{3,31}"
            onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
        <label>{bn?'ডিসকাউন্টের ধরন':'Discount type'}
          <select value={mode} onChange={e=>setMode(e.target.value as typeof mode)}>
            <option value="FIXED_MINOR">{bn?'টাকা':'Amount (Tk)'}</option>
            <option value="PERCENT_BPS">{bn?'শতকরা':'Percent'}</option>
          </select></label>
        <label>{mode==='FIXED_MINOR'?(bn?'ডিসকাউন্ট (টাকা)':'Discount (Tk)'):
          (bn?'ডিসকাউন্ট (%)':'Discount (%)')}
          <input required inputMode="decimal" value={value} placeholder="10"
            onChange={e=>setValue(e.target.value)}/></label>
        <label>{bn?'ন্যূনতম বিল (টাকা)':'Minimum bill (Tk)'}
          <input inputMode="decimal" value={minSpend}
            onChange={e=>setMinSpend(e.target.value)}/></label>
        <label>{bn?'সর্বোচ্চ ছাড় (টাকা, ঐচ্ছিক)':'Max discount (Tk, optional)'}
          <input inputMode="decimal" value={maxDiscount}
            onChange={e=>setMaxDiscount(e.target.value)}/></label>
        <label>{bn?'মোট ব্যবহার সীমা':'Total usage limit'}
          <input required type="number" min="1" max="1000000000" value={limit}
            onChange={e=>setLimit(e.target.value)}/></label>
        <label>{bn?'গ্রাহকপ্রতি সীমা':'Per-customer limit'}
          <input required type="number" min="1" max="1000000000" value={perCustomer}
            onChange={e=>setPerCustomer(e.target.value)}/></label>
        <label>{bn?'শুরুর সময়':'Starts'}
          <input required type="datetime-local" value={starts}
            onChange={e=>setStarts(e.target.value)}/></label>
        <label>{bn?'শেষের সময়':'Ends'}
          <input required type="datetime-local" value={ends}
            onChange={e=>setEnds(e.target.value)}/></label>
        <button className="primary" disabled={loading} type="submit">{bn?'Draft সংরক্ষণ':'Save draft'}</button>
      </form>
      <div className="g11-owner-coupon-list">
        {offers.map(o=><div key={o.id} className="g11-owner-coupon-row">
          <div><strong>{o.code}</strong><small>
            {o.active?(bn?'সক্রিয়':'Active'):o.ever_activated?(bn?'বন্ধ':'Closed'):(bn?'Draft':'Draft')}
            {' · '}{o.discountMode==='FIXED_MINOR'?formatBDT(Number(o.discountValue)):
              Number(o.discountValue)/100+'%'}
            {' · '}{bn?'ব্যবহৃত ':'Used '}{o.claims}
          </small></div>
          {!o.ever_activated&&scopeAvailable&&<G11CouponScopeEditor
            shopId={shopId} offerId={o.id}/>}
          {!o.ever_activated&&<button type="button" className="secondary"
            disabled={loading} onClick={()=>void change(o,'activate')}>{bn?'সক্রিয় করুন':'Activate'}</button>}
          {o.active&&<button type="button" className="secondary"
            disabled={loading} onClick={()=>void change(o,'close')}>{bn?'বন্ধ করুন':'Close'}</button>}
        </div>)}
        {!offers.length&&<p>{bn?'এখনো কোনো কুপন নেই।':'No coupons yet.'}</p>}
      </div>
    </div>}
  </details>;
}
