import React,{useState} from 'react';
import {ThemeToggle} from './retail/ThemeToggle.js';
import {BarChart3,ChevronRight,FileText,LayoutDashboard,LogOut,Menu,Package,Plus,Settings2,Shield,ShoppingBag,Users,Wallet,X} from 'lucide-react';
import './mobile-experience.css';

export type MobileView='dashboard'|'billing'|'orders'|'today'|'shifts'|'reports'|'expenses'|'purchases'|'customers'|'staff'|'catalog'|'stock'|'audit'|'branding'|'settings'|'platform';

type Item={id:MobileView;label:string;icon:React.ReactNode;ownerOnly?:boolean;adminOnly?:boolean};
const items:Item[]=[
  {id:'dashboard',label:'ড্যাশবোর্ড',icon:<LayoutDashboard size={21}/>,ownerOnly:true},
  {id:'billing',label:'নতুন বিল',icon:<Plus size={22}/>},
  {id:'today',label:'বিল হিসাব',icon:<FileText size={21}/>},
  {id:'shifts',label:'Cash Shift',icon:<Wallet size={21}/>},
  {id:'customers',label:'গ্রাহক',icon:<Users size={21}/>},
  {id:'orders',label:'বাকি ও ডেলিভারি',icon:<Wallet size={21}/>,ownerOnly:true},
  {id:'reports',label:'রিপোর্ট',icon:<BarChart3 size={21}/>,ownerOnly:true},
  {id:'expenses',label:'খরচ ব্যবস্থাপনা',icon:<Wallet size={21}/>,ownerOnly:true},
  {id:'purchases',label:'Supplier ও Purchase',icon:<Package size={21}/>,ownerOnly:true},
  {id:'catalog',label:'পণ্য তালিকা',icon:<Package size={21}/>,ownerOnly:true},
  {id:'stock',label:'স্টক সতর্কতা',icon:<Package size={21}/>,ownerOnly:true},
  {id:'audit',label:'অডিট হিস্টরি',icon:<Shield size={21}/>,ownerOnly:true},
  {id:'staff',label:'কর্মচারী',icon:<Users size={21}/>,ownerOnly:true},
  {id:'branding',label:'দোকান ও বিল ডিজাইন',icon:<Settings2 size={21}/>,ownerOnly:true},
  {id:'settings',label:'সেটিংস',icon:<Shield size={21}/>},
  {id:'platform',label:'প্ল্যাটফর্ম অ্যাডমিন',icon:<Shield size={21}/>,adminOnly:true}
];
export function MobileAppNavigation({view,shopName,userName,owner,admin,onNavigate,onLogout}:{
  view:MobileView;shopName:string;userName:string;owner:boolean;admin:boolean;
  onNavigate:(v:MobileView)=>void;onLogout:()=>void;
}){
  const [open,setOpen]=useState(false);
  const available=items.filter(i=>(!i.ownerOnly||owner)&&(!i.adminOnly||admin));
  const showMore=!['dashboard','billing','today','reports'].includes(view);
  const openView=(v:MobileView)=>{setOpen(false);onNavigate(v);};
  const nav=[...(owner?[items[0]]:[]),items[1],items[2],...(owner?[items.find(i=>i.id==='reports')!]:[])];
  return <>
    <header className="mobile-app-header">
      <button type="button" className="mobile-header-menu" aria-label="মেনু খুলুন" aria-expanded={open} onClick={()=>setOpen(true)}><Menu size={22}/></button>
      <div className="mobile-brand"><span className="mobile-brandmark">O</span><span><strong>OZZYL</strong><small>BILLING</small></span></div>
      <button type="button" className="mobile-user" aria-label="দোকান ও প্রোফাইল মেনু" onClick={()=>setOpen(true)}><span>{userName.slice(0,1).toUpperCase()}</span></button>
      <div className="mobile-shop-strip"><ShoppingBag size={14}/><span title={shopName}>{shopName}</span><span className="mobile-role">{owner?'OWNER':'CASHIER'}</span></div>
    </header>

    <nav className="mobile-bottom-nav" aria-label="মোবাইল নেভিগেশন">
      {nav.map(item=><button key={item.id} type="button" className={view===item.id?'selected':''} aria-current={view===item.id?'page':undefined} onClick={()=>openView(item.id)}>
        <span className="mobile-tab-icon">{item.icon}</span><small>{item.label}</small>
      </button>)}
      <button type="button" className={showMore?'selected':''} aria-label="আরও মেনু" aria-expanded={open} onClick={()=>setOpen(true)}>
        <span className="mobile-tab-icon"><Menu size={21}/></span><small>আরও</small>
      </button>
    </nav>

    {open&&<div className="mobile-drawer-backdrop" role="presentation" onClick={()=>setOpen(false)}>
      <div className="mobile-drawer" role="dialog" aria-modal="true" aria-label="মোবাইল মেনু" onClick={e=>e.stopPropagation()}>
        <div className="mobile-drawer-top"><div><strong>{shopName}</strong><small>{userName} · {owner?'দোকানের মালিক':'ক্যাশিয়ার'}</small></div><button type="button" aria-label="মেনু বন্ধ করুন" onClick={()=>setOpen(false)}><X size={20}/></button></div>
        <div className="mobile-drawer-items">{available.map(item=><button key={item.id} type="button" className={view===item.id?'active':''} onClick={()=>openView(item.id)}>{item.icon}<span>{item.label}</span><ChevronRight size={17}/></button>)}</div>
        <ThemeToggle compact/>
        <button className="mobile-drawer-logout" onClick={()=>{setOpen(false);onLogout();}}><LogOut size={19}/> লগআউট</button>
      </div>
    </div>}
  </>;
}
