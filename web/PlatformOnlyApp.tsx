import React,{useEffect,useState} from 'react';
import {ChevronRight,LogOut,Shield,Users} from 'lucide-react';
import {PlatformSubscriptionDashboard} from './PlatformSubscriptionDashboard.js';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import type {DealerCapabilities} from './platform-dealers/dealer-admin-api.js';
const DealerAdminDashboard=React.lazy(async()=>({default:(await import('./platform-dealers/DealerAdminDashboard.js')).DealerAdminDashboard}));

/**
 * First-paint deny-all fallback; actual readiness is established by an
 * authenticated same-origin server capability handshake, never localStorage,
 * merchant session state, URL or a hard-coded client build flag.
 * Production API currently returns adminReady=false until separately approved.
 */
export const DEALER_ADMIN_BACKEND_READY=false;
type PlatformPage='subscriptions'|'dealers';
const pathPage=():PlatformPage=>(window.location.pathname.replace(/\/+$/,'')||'/')==='/platform/dealers'?'dealers':'subscriptions';

export function PlatformOnlyApp({
  name,onLogout,sessionScope,hasShops=false
}:{
  name:string;onLogout:()=>void;sessionScope:string;hasShops?:boolean;
}){
  const {t}=useLanguage();
  const [page,setPage]=useState<PlatformPage>(pathPage);
  const [dealerStatus,setDealerStatus]=useState<{scope:string;flags:DealerCapabilities}|null>(null);
  const [dealerProbeBusy,setDealerProbeBusy]=useState(false);
  const [dealerProbeError,setDealerProbeError]=useState('');
  // A changed principal/scope can NEVER reuse another session's capabilities.
  const dealerFlags=dealerStatus?.scope===sessionScope?dealerStatus.flags:null;
  const dealerBackendReady=dealerFlags?.adminReady??DEALER_ADMIN_BACKEND_READY;
  useEffect(()=>{
    if(page!=='dealers'){setDealerStatus(null);setDealerProbeError('');return;}
    let alive=true;
    setDealerStatus(null);setDealerProbeError('');setDealerProbeBusy(true);
    void import('./platform-dealers/dealer-admin-api.js').then(api=>api.loadDealerCapabilities()).then(flags=>{
      if(alive)setDealerStatus({scope:sessionScope,flags});
    }).catch(()=>{
      if(alive){setDealerStatus(null);setDealerProbeError('FAILED');}
    }).finally(()=>{if(alive)setDealerProbeBusy(false);});
    return ()=>{alive=false;};
  },[page,sessionScope]);
  useEffect(()=>{
    const onPop=()=>setPage(pathPage());
    window.addEventListener('popstate',onPop);
    return ()=>window.removeEventListener('popstate',onPop);
  },[]);
  function navigate(next:PlatformPage){
    const destination=next==='dealers'?'/platform/dealers':'/platform';
    if(window.location.pathname!==destination)window.history.pushState(null,'',destination);
    setPage(next);
  }
  return <div className="app platform-only">
    <aside className="sidebar">
      <div className="brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /><div><strong>OZZYL</strong><small>BILLING</small></div></div>
      <div className="store-label">{t('platform.eyebrow')}</div>
      <nav aria-label={t('platform.menu')}>
        <button type="button" className={page==='subscriptions'?'active':''} aria-current={page==='subscriptions'?'page':undefined}
          onClick={()=>navigate('subscriptions')}><Shield size={18}/> {t('platform.subscriptionManage')}</button>
        <button type="button" className={page==='dealers'?'active':''} aria-current={page==='dealers'?'page':undefined}
          onClick={()=>navigate('dealers')}><Users size={18}/> {t('platform.dealerManage')}</button>
        {hasShops&&<a href="/">{t('platform.backShop')}</a>}
      </nav>
      <div className="sidebar-bottom"><span><Shield size={15}/>PLATFORM ADMIN</span>
        <button type="button" onClick={onLogout}><LogOut size={18}/>{t('platform.logout')}</button></div>
    </aside>
    <main className="content">
      <header className="topbar"><div className="location">Ozzyl Billing <ChevronRight size={14}/> {t(page==='dealers'?'platform.dealerManage':'platform.title')}</div>
        <div className="profile"><span className="avatar">{name.slice(0,1)}</span><div><strong>{name}</strong><small>Platform Admin</small></div></div></header>
      <nav className="platform-mobile-tabs" aria-label={t('platform.mobileMenu')}>
        <button type="button" className={page==='subscriptions'?'active':''}
          aria-current={page==='subscriptions'?'page':undefined}
          onClick={()=>navigate('subscriptions')}><Shield size={16}/> {t('platform.subscriptionShort')}</button>
        <button type="button" className={page==='dealers'?'active':''}
          aria-current={page==='dealers'?'page':undefined}
          onClick={()=>navigate('dealers')}><Users size={16}/> {t('platform.dealerManage')}</button>
        {hasShops&&<a href="/">{t('platform.backShop')}</a>}
      </nav>
      <div className="page">
        {page==='dealers'&&<div className="platform-only-toolbar"><strong>{t('platform.dealerManage')}</strong><LanguageSwitcher compact/></div>}
        {page==='subscriptions'?<><div className="platform-only-toolbar"><strong>{t('platform.eyebrow')}</strong><LanguageSwitcher compact/>
          <button className="secondary" type="button" onClick={onLogout}><LogOut size={16}/>{t('platform.logout')}</button></div>
          <PlatformSubscriptionDashboard/></>:
          dealerBackendReady?
            <React.Suspense fallback={<p role="status">{t('platform.dealerLoading')}</p>}><DealerAdminDashboard authorized={true} sessionScope={sessionScope}
              enableWrites={dealerFlags?.writesReady===true}
              allowPrivateContracts={dealerFlags?.privateContractsReady===true}/></React.Suspense>:
            <section className="panel" aria-label={t('platform.dealerManage')} role="status">
              <h1>{t('platform.dealerAwaiting')}</h1>
              <p>{dealerProbeBusy?t('platform.dealerChecking'):dealerProbeError?t('platform.dealerDenied'):t('platform.dealerNoApproval')}</p>
              <p>{t('platform.dealerRestricted')}</p>
            </section>}
      </div>
    </main>
  </div>;
}
