import React,{useEffect,useState} from 'react';
import {
  DealerPortalError,loadDealerMe,loadDealerPage,
  type DealerMe,type PortalPage
} from './dealer-portal-api.js';
import './dealer-portal.css';

/** A00 owns /dealer/login route and authorization integration.
 * This component does not implement a second or unverified login.
 */
export function DealerLogin(){
  return <main className="odp-root odp-auth">
    <h1>Ozzyl Billing · ডিলার প্রবেশ</h1>
    <p>ডিলার পরিচয়, সক্রিয় membership ও অনুমোদিত সেশন যাচাই না হওয়া পর্যন্ত আলাদা ডিলার পোর্টাল চালু নয়।</p>
    <p>বিদ্যমান অ্যাকাউন্টে <a href="/login">লগইন করুন</a>। শুধু লগইন হলেই ডিলার অনুমতি পাওয়া যায় না।</p>
    <p>ইতিমধ্যে লগইন করা থাকলে <a href="/dealer">সার্ভারে ডিলার অনুমতি যাচাই করুন</a>। অনুমোদিত না হলে ব্যক্তিগত তথ্য দেখানো হবে না।</p>
  </main>;
}

type DisplayRow={id:string;name:string;details:string};
const tabs:{key:PortalPage;label:string}[]=[
  {key:'shops',label:'আমার দোকান'},
  {key:'territories',label:'অনুমোদিত এলাকা'},
  {key:'leads',label:'আমার লিড'}
];
function normalizedRows(data:Awaited<ReturnType<typeof loadDealerPage>>):DisplayRow[]{
  if('shops' in data)return data.shops.map(x=>({
    id:x.id,name:x.shop_name,
    details:'সাবস্ক্রিপশন অবস্থা: '+(({
      TRIAL:'ট্রায়াল',DISABLED:'বন্ধ',EXPIRED:'মেয়াদ শেষ',
      ONGOING_UNVERIFIED:'চলমান (পেমেন্ট অযাচাইকৃত)',
      ACTIVE_UNVERIFIED:'সক্রিয় (পেমেন্ট অযাচাইকৃত)'
    } as Record<string,string>)[x.subscription_indicator]??'অবস্থা যাচাই হয়নি')
  }));
  if('territories' in data)return data.territories.map(x=>({
    id:x.id,name:x.display_name,details:'এলাকা কোড: '+x.code+
      (x.exclusive?' · Exclusive grant':' · Non-exclusive grant')
  }));
  return data.leads.map(x=>({
    id:x.id,name:x.prospect_name,
    details:x.preferred_area+' · অবস্থা: '+x.status
  }));
}
type Props={
  /** Verified server principal has active dealer membership; NOT client authority. */
  authorized?:boolean;
  /** Opaque non-secret A00 session/revocation revision. Rotate on every auth change. */
  sessionScope?:string;
  /** Keep disabled until A03 routes, PG grants and session QA are accepted. */
  enabled?:boolean;
  /** Server-returned choice; PostgreSQL checks current active membership again. */
  selectedDealerId?:string;
};
export function DealerDashboard({authorized=false,sessionScope,enabled=false,selectedDealerId}:Props){
  const allowed=authorized&&enabled&&typeof sessionScope==='string'&&sessionScope.trim().length>=12&&
    typeof selectedDealerId==='string';
  if(!allowed)return <main className="odp-root" role="status">
    <h1>ডিলার পোর্টাল — পরীক্ষাধীন</h1>
    <p>পরিচয়, database permission ও privacy/security verification সম্পূর্ণ না হওয়ায় ডিলার তথ্য লোড করা হচ্ছে না।</p>
    <p>কমিশন, পেআউট, নতুন লিড ও দোকান attribution পরিবর্তন বন্ধ রয়েছে।</p>
  </main>;
  return <ScopedDashboard key={sessionScope+':'+selectedDealerId} selectedDealerId={selectedDealerId!}/>;
}
function ScopedDashboard({selectedDealerId}:{selectedDealerId:string}){
  const [me,setMe]=useState<DealerMe|null>(null);
  const [identityBusy,setIdentityBusy]=useState(true);
  const [identityRetry,setIdentityRetry]=useState(0);
  const [tab,setTab]=useState<PortalPage>('shops');
  const [cursors,setCursors]=useState<(string|undefined)[]>([undefined]);
  const [pageNo,setPageNo]=useState(0);
  const [rows,setRows]=useState<DisplayRow[]|null>(null);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [hasNext,setHasNext]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [denied,setDenied]=useState(false);
  const [reload,setReload]=useState(0);
  function onFailure(error:unknown){
    if(error instanceof DealerPortalError&&[401,403,409].includes(error.status)){
      setDenied(true);setMe(null);setRows(null);setNextCursor(null);
    }
    setError(error instanceof Error?error.message:'ডিলার তথ্য পাওয়া যায়নি।');
  }
  useEffect(()=>{
    let live=true;
    setIdentityBusy(true);setError('');setMe(null);setRows(null);
    void loadDealerMe(selectedDealerId).then(data=>{if(live)setMe(data);})
      .catch(e=>{if(live)onFailure(e);})
      .finally(()=>{if(live)setIdentityBusy(false);});
    return ()=>{live=false;};
  },[identityRetry,selectedDealerId]);
  useEffect(()=>{
    if(denied||!me)return;
    let live=true;
    setRows(null);setError('');setLoading(true);setHasNext(false);setNextCursor(null);
    void loadDealerPage(tab,cursors[pageNo],20,selectedDealerId).then(data=>{
      if(!live)return;
      setRows(normalizedRows(data));setHasNext(data.hasNext);setNextCursor(data.nextCursor);
    }).catch(e=>{if(live)onFailure(e);})
      .finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[me?.dealerId,tab,pageNo,cursors,reload,denied,selectedDealerId]);
  function selectTab(next:PortalPage){
    setTab(next);setCursors([undefined]);setPageNo(0);
    setRows(null);setError('');
  }
  function nextPage(){
    if(!hasNext||!nextCursor||loading)return;
    setCursors(old=>[...old.slice(0,pageNo+1),nextCursor]);
    setPageNo(n=>n+1);
  }
  if(denied)return <main className="odp-root" role="alert">
    <h1>ডিলার প্রবেশাধিকার যাচাই হয়নি</h1><p>{error||'সেশন বাতিল বা পরিচয় নির্বাচন প্রয়োজন।'}</p>
    <a href="/login">আবার লগইন করুন</a>
  </main>;
  return <main className="odp-root">
    <header className="odp-header">
      <div><small>Ozzyl Billing · Dealer Portal</small>
        <h1>আমার ডিলার পোর্টাল</h1>
        <p>{me?me.name:identityBusy?'পরিচয় যাচাই হচ্ছে…':'ডিলার পরিচয় যাচাই করা যায়নি'}</p></div>
      <button type="button" disabled={loading||!me} onClick={()=>setReload(n=>n+1)}>রিফ্রেশ</button>
    </header>
    <nav className="odp-tabs" aria-label="ডিলার পোর্টাল বিভাগ">
      {tabs.map(item=><button type="button" key={item.key}
        aria-current={tab===item.key?'page':undefined}
        className={tab===item.key?'odp-active':''}
        onClick={()=>selectTab(item.key)}>{item.label}</button>)}
    </nav>
    {error&&<p role="alert" className="odp-error">{error}</p>}
    {!identityBusy&&!me&&!denied&&<button type="button"
      onClick={()=>setIdentityRetry(n=>n+1)}>ডিলার পরিচয় পুনরায় যাচাই</button>}
    {loading&&<p role="status">যাচাইকৃত তথ্য লোড হচ্ছে…</p>}
    {!loading&&rows&&<section aria-label="অনুমোদিত ডিলার তথ্য" className="odp-grid">
      {rows.length===0?<p>এই পৃষ্ঠায় কোনো রেকর্ড নেই।</p>:
        rows.map(x=><article key={x.id} className="odp-card">
          <h2>{x.name}</h2><p>{x.details}</p>
        </article>)}
    </section>}
    <div className="odp-pagination">
      <button type="button" disabled={loading||pageNo===0}
        onClick={()=>setPageNo(n=>n-1)}>আগের</button>
      <span>পৃষ্ঠা {pageNo+1} · মোট সংখ্যা API-তে নেই</span>
      <button type="button" disabled={loading||!hasNext||!nextCursor}
        onClick={nextPage}>পরের</button>
    </div>
    <section className="odp-limits" aria-label="অযাচাইকৃত ফিচার">
      <h2>আয় ও স্টেটমেন্ট</h2>
      <p>স্বাধীনভাবে যাচাইকৃত SaaS subscription collection ও immutable commission ledger নেই। কমিশন হিসাব, পেআউট এবং স্টেটমেন্ট চালু নয়। এখানে শূন্য টাকা বা অনুমানভিত্তিক আয় দেখানো হচ্ছে না।</p>
      <h2>নতুন লিড</h2>
      <p>Server-verified prospect consent receipt ছাড়া নতুন লিড নেওয়া বন্ধ। অন্য দোকানের POS বিক্রি, গ্রাহক, পণ্যের খরচ বা আর্থিক রিপোর্ট এখানে দেখানো হয় না।</p>
    </section>
  </main>;
}
