import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import React,{useState} from 'react';
import {ThemeToggle} from './retail/ThemeToggle.js';
import {BarChart3,ChevronRight,FileText,LayoutDashboard,LogOut,Menu,Package,Plus,Settings2,Shield,ShoppingBag,Users,Wallet,X,Printer} from 'lucide-react';
import './mobile-experience.css';
import {useLanguage, type TranslationKey} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';

export type MobileView='dashboard'|'billing'|'orders'|'branch-pickup'|'today'|'shifts'|'reports'|'expenses'|'purchases'|'customers'|'staff'|'catalog'|'online-store'|'warranty'|'emi'|'stock'|'branches'|'audit'|'branding'|'instant-print'|'settings'|'platform';

type Item={id:MobileView;labelKey:TranslationKey;icon:React.ReactNode;ownerOnly?:boolean;cashierOnly?:boolean;adminOnly?:boolean};
const items:Item[]=[
  {id:'dashboard',labelKey:'nav.dashboard',icon:<LayoutDashboard size={21}/>,ownerOnly:true},
  {id:'billing',labelKey:'nav.billing',icon:<Plus size={22}/>},
  {id:'today',labelKey:'nav.today',icon:<FileText size={21}/>},
  {id:'instant-print',labelKey:'nav.instantPrint',icon:<Printer size={21}/>},
  {id:'shifts',labelKey:'nav.shifts',icon:<Wallet size={21}/>},
  {id:'customers',labelKey:'nav.customers',icon:<Users size={21}/>},
  {id:'orders',labelKey:'nav.orders',icon:<Wallet size={21}/>,ownerOnly:true},
  {id:'reports',labelKey:'nav.reports',icon:<BarChart3 size={21}/>,ownerOnly:true},
  {id:'expenses',labelKey:'nav.expenses',icon:<Wallet size={21}/>,ownerOnly:true},
  {id:'purchases',labelKey:'nav.purchases',icon:<Package size={21}/>,ownerOnly:true},
  {id:'catalog',labelKey:'nav.catalog',icon:<Package size={21}/>,ownerOnly:true},
  {id:'online-store',labelKey:'nav.onlineStore',icon:<ShoppingBag size={21}/>,ownerOnly:true},
  {id:'stock',labelKey:'nav.stock',icon:<Package size={21}/>,ownerOnly:true},
  ...(import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'?
    [{id:'branches' as const,labelKey:'nav.branches' as const,icon:<Package size={21}/>},{id:'branch-pickup' as const,labelKey:'nav.branchPickup' as const,icon:<Package size={21}/>,cashierOnly:true}]:[]),
  {id:'warranty',labelKey:'nav.warranty',icon:<Shield size={21}/>,ownerOnly:true},
  {id:'emi',labelKey:'nav.emi',icon:<Wallet size={21}/>,ownerOnly:true},
  {id:'audit',labelKey:'nav.audit',icon:<Shield size={21}/>,ownerOnly:true},
  {id:'staff',labelKey:'nav.staff',icon:<Users size={21}/>,ownerOnly:true},
  {id:'branding',labelKey:'nav.branding',icon:<Settings2 size={21}/>,ownerOnly:true},
  {id:'settings',labelKey:'nav.settings',icon:<Shield size={21}/>},
  {id:'platform',labelKey:'nav.platform',icon:<Shield size={21}/>,adminOnly:true}
];
export function MobileAppNavigation({view,shopName,userName,owner,admin,onNavigate,onLogout}:{
  view:MobileView;shopName:string;userName:string;owner:boolean;admin:boolean;
  onNavigate:(v:MobileView)=>void;onLogout:()=>void;
}){
  const [open,setOpen]=useState(false);
  const {t}=useLanguage();
  const available=items.filter(i=>(!i.ownerOnly||owner)&&(!i.cashierOnly||!owner)&&(!i.adminOnly||admin)&&
    (i.id!=='emi'||commerceDeploymentEnabled('INSTALLMENTS','web',import.meta.env)));
  const showMore=!['dashboard','billing','today','reports'].includes(view);
  const openView=(v:MobileView)=>{setOpen(false);onNavigate(v);};
  const nav=[...(owner?[items[0]]:[]),items[1],items[2],...(owner?[items.find(i=>i.id==='reports')!]:[])];
  return <>
    <header className="mobile-app-header">
      <button type="button" className="mobile-header-menu" aria-label={t('common.openMenu')} aria-expanded={open} onClick={()=>setOpen(true)}><Menu size={22}/></button>
      <div className="mobile-brand"><span className="mobile-brandmark">O</span><span><strong>OZZYL</strong><small>BILLING</small></span></div>
      <button type="button" className="mobile-user" aria-label={t('common.shopProfileMenu')} onClick={()=>setOpen(true)}><span>{userName.slice(0,1).toUpperCase()}</span></button>
      <div className="mobile-shop-strip"><ShoppingBag size={14}/><span title={shopName}>{shopName}</span><span className="mobile-role">{t(owner?'common.owner':'common.cashier')}</span></div>
    </header>

    <nav className="mobile-bottom-nav" aria-label={t('common.mobileNavigation')}>
      {nav.map(item=><button key={item.id} type="button" className={view===item.id?'selected':''} aria-current={view===item.id?'page':undefined} onClick={()=>openView(item.id)}>
        <span className="mobile-tab-icon">{item.icon}</span><small>{t(item.labelKey)}</small>
      </button>)}
      <button type="button" className={showMore?'selected':''} aria-label={t('common.more')+' '+t('common.mobileMenu')} aria-expanded={open} onClick={()=>setOpen(true)}>
        <span className="mobile-tab-icon"><Menu size={21}/></span><small>{t('common.more')}</small>
      </button>
    </nav>

    {open&&<div className="mobile-drawer-backdrop" role="presentation" onClick={()=>setOpen(false)}>
      <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label={t('common.mobileMenu')} onClick={e=>e.stopPropagation()}>
        <div className="mobile-drawer-top"><div><strong>{shopName}</strong><small>{userName} · {t(owner?'common.owner':'common.cashier')}</small></div><button type="button" aria-label={t('common.closeMenu')} onClick={()=>setOpen(false)}><X size={20}/></button></div>
        <div className="mobile-drawer-items">{available.map(item=><button key={item.id} type="button" className={view===item.id?'active':''} onClick={()=>openView(item.id)}>{item.icon}<span>{t(item.labelKey)}</span><ChevronRight size={17}/></button>)}</div>
        <ThemeToggle compact/>
        <LanguageSwitcher/>
        <button className="mobile-drawer-logout" onClick={()=>{setOpen(false);onLogout();}}><LogOut size={19}/> {t('common.logout')}</button>
      </div>
    </div>}
  </>;
}
