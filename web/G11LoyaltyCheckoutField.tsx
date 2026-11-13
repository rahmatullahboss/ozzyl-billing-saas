import React,{useEffect,useState} from 'react';
import {useLanguage} from './i18n.js';
import {formatBDT} from '../src/money.js';
import './g11-loyalty.css';
type Mode='STANDARD'|'TIER'|'WHOLESALE'|'POINTS';
type Status={schemaPresent:boolean;managementEnabled:boolean;postingEnabled:boolean};
type Benefits={membership:{tier:string;customerGroup:string}|null;policy:{
  enabled:boolean;redeemMinorPerPoint:string
};availablePoints:string;debtPoints:string};
type PriceLine={productId:string;listUnitPriceMinor:string;appliedUnitPriceMinor:string;
  pricingMode:'TIER'|'WHOLESALE';tier:string;customerGroup:string};
async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const r=await fetch(url,{...options,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(options.headers??{})}});
  const value=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(value.message||value.code||'Loyalty request failed');
  return value as T;
}
export function G11LoyaltyCheckoutField(props:{
  shopId:string;customerId:string|null;
  productIds:string[];subtotalMinor:number|null;
  mode:Mode;points:string;referralCode:string;
  locked:boolean;manualDiscountActive:boolean;couponActive:boolean;taxEnabled:boolean;
  onMode:(mode:Mode)=>void;onPoints:(points:string)=>void;
  onPointsQuote:(minor:number|null)=>void;
  onReferralCode:(code:string)=>void;
  onApplyPrices:(lines:PriceLine[])=>void;
}){
  const {language}=useLanguage();const bn=language==='bn';
  const [status,setStatus]=useState<Status|null>(null),[benefits,setBenefits]=useState<Benefits|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const base='/api/shops/'+encodeURIComponent(props.shopId)+'/g11/loyalty';
  useEffect(()=>{
    let active=true;
    void request<Status>(base+'/status').then(x=>{if(active)setStatus(x);})
      .catch(()=>{if(active)setStatus(null);});
    return()=>{active=false;};
  },[base]);
  useEffect(()=>{
    let active=true;
    setBenefits(null);
    if(!props.customerId||!status?.schemaPresent)return;
    void request<Benefits>(base+'/benefits/'+props.customerId)
      .then(x=>{if(active)setBenefits(x);})
      .catch(()=>{if(active)setBenefits(null);});
    return()=>{active=false;};
  },[base,props.customerId,status?.schemaPresent]);
  const parsedPoints=/^[1-9][0-9]{0,11}$/.test(props.points)?BigInt(props.points):null;
  const discount=props.mode==='POINTS'&&parsedPoints!==null
    ?parsedPoints*BigInt(benefits?.policy.redeemMinorPerPoint??'0'):0n;
  const validPoints=props.mode!=='POINTS'||(parsedPoints!==null&&
    parsedPoints<=BigInt(benefits?.availablePoints??'0')&&
    props.subtotalMinor!==null&&discount<=BigInt(props.subtotalMinor)&&
    discount<=BigInt(Number.MAX_SAFE_INTEGER));
  const cannotStack=props.manualDiscountActive||props.couponActive;
  useEffect(()=>{
    const discountSafe=props.mode==='POINTS'&&validPoints&&
      discount<=BigInt(Number.MAX_SAFE_INTEGER)?Number(discount):null;
    props.onPointsQuote(discountSafe);
  },[props.mode,props.points,props.subtotalMinor,benefits?.availablePoints,
    benefits?.policy.redeemMinorPerPoint,props.onPointsQuote]);
  const blocked=props.locked||cannotStack||props.taxEnabled;
  const chooseMode=(value:Mode)=>{
    if(blocked&&value!=='STANDARD')return;
    props.onMode(value);setError('');
    if(value!=='POINTS')props.onPoints('');
  };
  async function applyPrices(){
    if(blocked||!['TIER','WHOLESALE'].includes(props.mode)||busy)return;
    if(props.productIds.length===0){setError('Select catalog products');return;}
    setBusy(true);setError('');
    try{
      const result=await request<{lines:PriceLine[]}>(base+'/prices/quote',{
        method:'POST',body:JSON.stringify({
          customerId:props.customerId,mode:props.mode,productIds:[...new Set(props.productIds)]
        })});
      props.onApplyPrices(result.lines);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  if(!status?.postingEnabled||!props.customerId||!benefits?.policy.enabled||
    !benefits.membership)return null;
  return <div className="g11-loyalty-checkout" data-testid="g11-loyalty-checkout">
    <label>{bn?'গ্রাহক Loyalty / পাইকারি মূল্য':'Loyalty / wholesale price'}
      <select aria-label="Loyalty pricing mode" disabled={props.locked||cannotStack||props.taxEnabled}
        value={props.mode} onChange={e=>chooseMode(e.target.value as Mode)}>
        <option value="STANDARD">{bn?'সাধারণ মূল্য':'Standard price'}</option>
        {benefits.membership.customerGroup==='RETAIL'&&<option value="TIER">
          {benefits.membership.tier} {bn?'সদস্য মূল্য':'tier pricing'}</option>}
        {benefits.membership.customerGroup==='WHOLESALE'&&<option value="WHOLESALE">
          {bn?'পাইকারি মূল্য':'Wholesale pricing'}</option>}
        <option value="POINTS">{bn?'পয়েন্ট ব্যবহার':'Redeem points'}</option>
      </select>
    </label>
    {props.mode==='POINTS'&&<label>{bn?'পয়েন্ট':'Points'} ({benefits.availablePoints} {bn?'পাওয়া যাচ্ছে':'available'})
      <input aria-label="Redeem loyalty points" type="number" min="1"
        inputMode="numeric" value={props.points} disabled={blocked}
        onChange={e=>props.onPoints(e.target.value)}/></label>}
    {props.mode==='POINTS'&&<small>{bn?'ছাড়':'Discount'}: {discount<=BigInt(Number.MAX_SAFE_INTEGER)?formatBDT(Number(discount)):'—'}
      {!validPoints&&(bn?' — অপর্যাপ্ত পয়েন্ট বা বিলের বেশি ছাড়':' — invalid points / exceeds subtotal')}</small>}
    {(props.mode==='TIER'||props.mode==='WHOLESALE')&&<button className="secondary" type="button"
      disabled={blocked||busy||!props.productIds.length}
      onClick={()=>void applyPrices()}>
      {bn?'বর্তমান সদস্য মূল্য বসান':'Apply verified product prices'}</button>}
    {props.mode==='STANDARD'&&<label>{bn?'প্রথম কেনাকাটার রেফারেল কোড (ঐচ্ছিক)':'First-purchase referral code (optional)'}
      <input aria-label="Referral code" value={props.referralCode}
        maxLength={18} disabled={blocked} placeholder="REFERRAL CODE"
        onChange={e=>props.onReferralCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g,''))}/></label>}
    {error&&<small role="alert">{error}</small>}
    <small>{bn?'কুপন/দর-কষাকষি/পাইকারি মূল্য/পয়েন্ট একসঙ্গে ব্যবহার করা যায় না।':
      'Coupons, manual discounts, group pricing and point redemption cannot stack.'}</small>
  </div>;
}
