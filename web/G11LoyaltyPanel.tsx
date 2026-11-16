import React,{useEffect,useState} from 'react';
import {useLanguage} from './i18n.js';
import './g11-loyalty.css';
type Tier='SILVER'|'GOLD'|'VIP';
type CustomerGroup='RETAIL'|'WHOLESALE';
type Policy={enabled:boolean;earnUnitMinor:string;redeemMinorPerPoint:string;
  referralBonusPoints:string;referralMinInvoiceMinor:string;expiryDays:number};
type Member={customerId:string;tier:Tier;customerGroup:CustomerGroup;
  pointsMultiplierBps:number;tierDiscountBps:number};
type Overview={membership:Member|null;policy:Policy;balance:{
  availablePoints:string;debtPoints:string;expiredUnpostedPoints:string
};history:Array<{kind:string;pointsDelta:string;invoiceId:string|null;
  recordedAt:string;expiresAt:string|null}>;referralCode:string|null};
type Status={schemaPresent:boolean;managementEnabled:boolean;postingEnabled:boolean};
type OwnerDashboard={members:{customers:string;silver:string;gold:string;vip:string;wholesale:string};
  points:{available:string;debt:string;expiredPending:string;earned:string;
    referralEarned:string;redeemed:string;expired:string};referrals:string};
type PriceRule={productId:string;productName:string;ruleKind:'TIER'|'WHOLESALE';
  segment:string;unitPriceMinor:string;active:boolean};
type Product={id:string;name:string;unitPriceMinor:number;active:boolean};
const emptyMembership:Omit<Member,'customerId'>={
  tier:'SILVER',customerGroup:'RETAIL',pointsMultiplierBps:10000,tierDiscountBps:0
};
const endpoint=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/g11/loyalty';
async function api<T>(url:string,options:RequestInit={}):Promise<T>{
  const response=await fetch(url,{...options,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(options.headers??{})}});
  const data=await response.json().catch(()=>({message:'Service unavailable'}));
  if(!response.ok)throw new Error(data.message||data.code||'Request failed');
  return data as T;
}
const money=(minor:string|number)=>(Number(minor)/100).toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:2});
export function G11LoyaltyPanel({shopId,customerId,owner}:{shopId:string;customerId:string;owner:boolean}){
  const {language}=useLanguage();
  const bn=language==='bn';
  const [status,setStatus]=useState<Status|null>(null),[detail,setDetail]=useState<Overview|null>(null);
  const [form,setForm]=useState(emptyMembership),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const base=endpoint(shopId);
  async function refresh(){
    const next=await api<Status>(base+'/status');
    setStatus(next);
    if(!next.schemaPresent){setDetail(null);return;}
    const data=await api<Overview>(base+'/customers/'+customerId);
    setDetail(data);
    setForm(data.membership?{tier:data.membership.tier,customerGroup:data.membership.customerGroup,
      pointsMultiplierBps:data.membership.pointsMultiplierBps,
      tierDiscountBps:data.membership.tierDiscountBps}:emptyMembership);
  }
  useEffect(()=>{
    let active=true;
    void (async()=>{
      const s=await api<Status>(base+'/status');
      if(!active)return;
      setStatus(s);
      if(!s.schemaPresent)return;
      const d=await api<Overview>(base+'/customers/'+customerId);
      if(active){setDetail(d);setForm(d.membership?{
        tier:d.membership.tier,customerGroup:d.membership.customerGroup,
        pointsMultiplierBps:d.membership.pointsMultiplierBps,
        tierDiscountBps:d.membership.tierDiscountBps}:emptyMembership);}
    })().catch(e=>{if(active)setError((e as Error).message);});
    return()=>{active=false;};
  },[base,customerId]);
  async function mutation(url:string,body?:unknown,method:'PUT'|'POST'='PUT'){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      await api(url,{method,body:JSON.stringify(body??{})});
      await refresh();
      setNotice(bn?'সংরক্ষণ হয়েছে':'Saved');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  if(!owner)return null;
  return <section className="g11-loyalty panel" data-testid="g11-loyalty-panel">
    <h3>{bn?'গ্রাহক লয়্যালটি ও সদস্যপদ':'Customer loyalty & membership'}</h3>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    {!status?.schemaPresent&&<p>{bn?'মাইগ্রেশন ও সক্রিয়করণ শেষে এই সুবিধা পাওয়া যাবে। সাধারণ বিলিং চালু আছে।':
      'Available after migration and activation; ordinary billing is unaffected.'}</p>}
    {detail&&<><p>{bn?'সক্রিয় পয়েন্ট':'Available points'}: <b data-testid="g11-points-balance">{detail.balance.availablePoints}</b>
      {' · '}{bn?'পূর্বের রিডিমজনিত সমন্বয়':'Adjustment debt'}: {detail.balance.debtPoints}</p>
      <p>{bn?'মেয়াদ পেরোনো (সমন্বয় বাকি)':'Expired (pending ledger event)'}: {detail.balance.expiredUnpostedPoints}</p>
      <form onSubmit={event=>{event.preventDefault();void mutation(base+'/customers/'+customerId,form);}}>
        <div className="g11-loyalty-fields">
          <label>{bn?'সদস্য স্তর':'Tier'}<select value={form.tier}
            onChange={e=>setForm(x=>({...x,tier:e.target.value as Tier}))}>
            <option>SILVER</option><option>GOLD</option><option>VIP</option>
          </select></label>
          <label>{bn?'গ্রাহক গ্রুপ':'Customer group'}<select value={form.customerGroup}
            onChange={e=>setForm(x=>({...x,customerGroup:e.target.value as CustomerGroup}))}>
            <option value="RETAIL">{bn?'সাধারণ':'Retail'}</option>
            <option value="WHOLESALE">{bn?'পাইকারি':'Wholesale'}</option>
          </select></label>
          <label>{bn?'আয়ের গুণক (bps)':'Earn multiplier (bps)'}<input type="number" min="0" max="30000"
            value={form.pointsMultiplierBps} onChange={e=>setForm(x=>({...x,pointsMultiplierBps:Number(e.target.value)}))}/></label>
          <label>{bn?'সদস্য ছাড় (bps) — মূল্যসূত্রের জন্য':'Tier discount (bps) — pricing configuration'}<input type="number"
            min="0" max="3000" value={form.tierDiscountBps}
            onChange={e=>setForm(x=>({...x,tierDiscountBps:Number(e.target.value)}))}/></label>
        </div>
        <button type="submit" disabled={busy||!status?.managementEnabled} className="primary">
          {detail.membership?(bn?'সদস্যপদ আপডেট':'Update membership'):(bn?'সদস্য করুন':'Enroll customer')}</button>
      </form>
      <div className="g11-loyalty-referral">
        <strong>{bn?'রেফারেল কোড':'Referral code'}: {detail.referralCode??'—'}</strong>
        {!detail.referralCode&&<button className="secondary" type="button" disabled={busy||!status?.managementEnabled}
          onClick={()=>void mutation(base+'/customers/'+customerId+'/referral-code',undefined,'POST')}>
          {bn?'কোড তৈরি':'Create code'}</button>}
      </div>
      <details><summary>{bn?'অপরিবর্তনীয় পয়েন্ট হিস্ট্রি':'Immutable points history'}</summary>
        <div className="g11-loyalty-history">
          {detail.history.map((h,index)=><div key={index}><span>{h.kind}</span>
            <strong>{h.pointsDelta}</strong><small>{new Date(h.recordedAt).toLocaleDateString()}</small></div>)}
          {!detail.history.length&&<p>{bn?'এখনো পয়েন্ট লেনদেন নেই':'No points events yet'}</p>}
        </div>
      </details>
      <small>{bn?'এটি দোকানের গ্রাহক সদস্যপদ; Ozzyl Billing-এর দোকান সাবস্ক্রিপশন নয়।':'This is customer membership, not the shop SaaS subscription.'}</small>
    </>}
  </section>;
}
export function G11LoyaltyPricingManager({shopId,owner}:{shopId:string;owner:boolean}){
  const {language}=useLanguage();const bn=language==='bn';
  const [status,setStatus]=useState<Status|null>(null),[policy,setPolicy]=useState<Policy|null>(null);
  const [rules,setRules]=useState<PriceRule[]>([]),[products,setProducts]=useState<Product[]>([]);
  const [dashboard,setDashboard]=useState<OwnerDashboard|null>(null);
  const [productId,setProductId]=useState(''),[ruleKind,setRuleKind]=useState<'TIER'|'WHOLESALE'>('WHOLESALE');
  const [segment,setSegment]=useState('WHOLESALE'),[price,setPrice]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const base=endpoint(shopId);
  async function refresh(){
    const s=await api<Status>(base+'/status');setStatus(s);
    if(!s.schemaPresent)return;
    const [p,r,d]=await Promise.all([
      api<{policy:Policy}>(base+'/policy'),api<{rules:PriceRule[]}>(base+'/prices'),
      api<OwnerDashboard>(base+'/dashboard')]);
    setPolicy(p.policy);setRules(r.rules);setDashboard(d);
  }
  useEffect(()=>{
    if(!owner)return;
    void refresh().catch(e=>setError((e as Error).message));
    void api<{products:Product[]}>('/api/shops/'+shopId+'/products?limit=100&offset=0')
      .then(r=>setProducts(r.products.filter(p=>p.active)))
      .catch(()=>setProducts([]));
  },[shopId,owner]);
  async function save(url:string,body:unknown){
    setBusy(true);setError('');setNotice('');
    try{
      await api(url,{method:'PUT',body:JSON.stringify(body)});await refresh();
      setNotice(bn?'সংরক্ষণ হয়েছে':'Saved');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  if(!owner)return null;
  return <section className="g11-loyalty panel" data-testid="g11-loyalty-prices">
    <h2>{bn?'লয়্যালটি ও পাইকারি মূল্যের নিয়ম':'Loyalty & wholesale price rules'}</h2>
    {error&&<p className="alert error" role="alert">{error}</p>}
    {notice&&<p className="alert success" role="status">{notice}</p>}
    {!status?.schemaPresent&&<p>{bn?'মাইগ্রেশন রিজার্ভ ও অনুমোদন সাপেক্ষে সক্রিয় হবে।':'Pending schema migration and activation.'}</p>}
    {dashboard&&<section aria-label="Loyalty owner dashboard" data-testid="g11-owner-dashboard">
      <h3>{bn?'লয়্যালটি সারাংশ':'Loyalty overview'}</h3>
      <p>{bn?'মোট সদস্য':'Members'}: {dashboard.members.customers}
        {' · '}Silver: {dashboard.members.silver}
        {' · '}Gold: {dashboard.members.gold}
        {' · '}VIP: {dashboard.members.vip}
        {' · '}{bn?'পাইকারি':'Wholesale'}: {dashboard.members.wholesale}</p>
      <p>{bn?'ব্যবহারযোগ্য পয়েন্ট':'Redeemable points'}: {dashboard.points.available}
        {' · '}{bn?'পয়েন্টের সমন্বয়':'Adjustment debt'}: {dashboard.points.debt}
        {' · '}{bn?'মেয়াদোত্তীর্ণ (পোস্ট বাকি)':'Expired (pending)'}: {dashboard.points.expiredPending}</p>
      <p>{bn?'মোট অর্জিত':'Earned'}: {dashboard.points.earned}
        {' · '}{bn?'ব্যবহৃত':'Redeemed'}: {dashboard.points.redeemed}
        {' · '}{bn?'রেফারেল বোনাস':'Referral points'}: {dashboard.points.referralEarned}
        {' · '}{bn?'যোগ্য রেফারেল':'Qualified referrals'}: {dashboard.referrals}</p>
      <small>{bn?'পয়েন্ট নগদ টাকা, বিক্রয় বা বকেয়া নয়।':'Points are not cash, revenue or receivables.'}</small>
    </section>}
    {policy&&<><label className="g11-loyalty-enable">
      <input type="checkbox" disabled={busy||!status?.managementEnabled} checked={policy.enabled}
        onChange={e=>void save(base+'/policy',{...policy,enabled:e.target.checked})}/>
      {bn?'এই দোকানে গ্রাহক Loyalty চালু করুন':'Enable customer loyalty for this shop'}
    </label>
      <div className="g11-loyalty-fields">
        <label>{bn?'প্রতি কত পয়সায় পয়েন্ট (১০০০০=৳১০০)':'Poisha per point (10000=৳100)'}
          <input value={policy.earnUnitMinor} inputMode="numeric"
            onChange={e=>setPolicy(x=>x&&({...x,earnUnitMinor:e.target.value}))}/></label>
        <label>{bn?'এক পয়েন্টে ছাড় (পয়সা)':'Discount per point (poisha)'}
          <input value={policy.redeemMinorPerPoint} inputMode="numeric"
            onChange={e=>setPolicy(x=>x&&({...x,redeemMinorPerPoint:e.target.value}))}/></label>
        <label>{bn?'পয়েন্টের মেয়াদ (দিন)':'Points expiry (days)'}
          <input type="number" min="1" max="3650" value={policy.expiryDays}
            onChange={e=>setPolicy(x=>x&&({...x,expiryDays:Number(e.target.value)}))}/></label>
      </div>
      <button className="secondary" type="button" disabled={busy||!status?.managementEnabled}
        onClick={()=>void save(base+'/policy',policy)}>
        {bn?'পয়েন্ট নীতি সংরক্ষণ':'Save points policy'}</button>
      <h3>{bn?'নির্ধারিত সদস্য/পাইকারি মূল্য':'Tier/wholesale product prices'}</h3>
      <form onSubmit={e=>{
        e.preventDefault();
        const minor=Number(price);
        if(!Number.isSafeInteger(minor)||minor<0){setError('Enter an integer poisha amount');return;}
        void save(base+'/prices',{productId,ruleKind,segment,
          unitPriceMinor:String(minor),active:true});
      }}>
        <div className="g11-loyalty-fields">
          <label>{bn?'পণ্য':'Product'}<select required value={productId}
            onChange={e=>setProductId(e.target.value)}>
            <option value="">{bn?'পণ্য বাছাই করুন':'Select product'}</option>
            {products.map(p=><option key={p.id} value={p.id}>
              {p.name} — ৳{money(p.unitPriceMinor)}</option>)}</select></label>
          <label>{bn?'মূল্যের ধরন':'Price kind'}
            <select value={ruleKind} onChange={e=>{
              const k=e.target.value as 'TIER'|'WHOLESALE';
              setRuleKind(k);setSegment(k==='WHOLESALE'?'WHOLESALE':'SILVER');}}>
              <option value="WHOLESALE">{bn?'পাইকারি':'Wholesale'}</option>
              <option value="TIER">{bn?'সদস্য স্তর':'Membership tier'}</option>
            </select></label>
          <label>{bn?'গ্রুপ/স্তর':'Group/Tier'}<select value={segment}
            onChange={e=>setSegment(e.target.value)}>{(ruleKind==='WHOLESALE'
            ?['WHOLESALE']:['SILVER','GOLD','VIP']).map(s=><option key={s}>{s}</option>)}</select></label>
          <label>{bn?'নতুন মূল্য (পয়সা)':'Unit price (poisha)'}
            <input required inputMode="numeric" value={price} onChange={e=>setPrice(e.target.value)}/></label>
        </div>
        <button className="primary" disabled={busy||!status?.managementEnabled||!productId}>
          {bn?'মূল্য সংরক্ষণ':'Save price'}</button>
      </form>
      <div className="g11-loyalty-price-list">{rules.map(r=><div key={r.productId+r.ruleKind+r.segment}>
        <strong>{r.productName}</strong> {r.ruleKind} · {r.segment}
        <span>৳{money(r.unitPriceMinor)} {r.active?'':'(inactive)'}</span>
      </div>)}</div>
      <small>{bn?'পাইকারি/সদস্য মূল্য, কুপন, পয়েন্ট ও ম্যানুয়াল ছাড় একসঙ্গে প্রযোজ্য নয়।':'Tier/wholesale pricing, coupons, points, and manual bargaining are mutually exclusive.'}</small>
    </>}
  </section>;
}
