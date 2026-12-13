import React,{useEffect,useState} from 'react';
import {BarChart3,LayoutDashboard,LogOut,Package,Plus,Printer,Receipt,Settings2,Shield,ShoppingBag,Users,Wallet,UtensilsCrossed} from 'lucide-react';
import type {BusinessFocus} from '../../shared/business-focus-contract.js';
import {canOpenAppView,type AppView} from './app-location.js';
import {isPrimaryWorkspaceView,orderedWorkspaceViews,workspaceProfile} from './business-workspace.js';
import {useLanguage} from '../i18n.js';
import './business-workspace.css';

type Entry={view:AppView;labelBn:string;labelEn:string;icon:React.ReactNode};
const entries:readonly Entry[]=[
 {view:'dashboard',labelBn:'ড্যাশবোর্ড',labelEn:'Dashboard',icon:<LayoutDashboard size={18}/>},
 {view:'billing',labelBn:'বিলিং',labelEn:'Billing',icon:<Plus size={18}/>},
 {view:'today',labelBn:'আজকের বিক্রি',labelEn:'My sales today',icon:<Receipt size={18}/>},
 {view:'instant-print',labelBn:'দ্রুত প্রিন্ট',labelEn:'Instant print',icon:<Printer size={18}/>},
 {view:'shifts',labelBn:'শিফট ও ক্যাশ',labelEn:'Shifts',icon:<Wallet size={18}/>},
 {view:'branches',labelBn:'শাখা',labelEn:'Branches',icon:<Package size={18}/>},
 {view:'customers',labelBn:'গ্রাহক',labelEn:'Customers',icon:<Users size={18}/>},
 {view:'branch-pickup',labelBn:'শাখা পিকআপ',labelEn:'Branch pickup',icon:<Package size={18}/>},
 {view:'orders',labelBn:'অর্ডার ও বকেয়া',labelEn:'Orders & dues',icon:<Wallet size={18}/>},
 {view:'reports',labelBn:'রিপোর্ট',labelEn:'Reports',icon:<BarChart3 size={18}/>},
 {view:'expenses',labelBn:'খরচ',labelEn:'Expenses',icon:<Wallet size={18}/>},
 {view:'purchases',labelBn:'সাপ্লায়ার ও ক্রয়',labelEn:'Purchases',icon:<Package size={18}/>},
 {view:'staff',labelBn:'কর্মী',labelEn:'Staff',icon:<Users size={18}/>},
 {view:'catalog',labelBn:'পণ্য ক্যাটালগ',labelEn:'Product catalog',icon:<Package size={18}/>},
 {view:'online-store',labelBn:'অনলাইন স্টোর',labelEn:'Online store',icon:<ShoppingBag size={18}/>},
 {view:'stock',labelBn:'স্টক',labelEn:'Stock',icon:<Package size={18}/>},
 {view:'warranty',labelBn:'ওয়ারেন্টি',labelEn:'Warranty',icon:<Shield size={18}/>},
 {view:'emi',labelBn:'কিস্তি',labelEn:'Installments',icon:<Wallet size={18}/>},
 {view:'restaurant',labelBn:'টেবিল ও KOT',labelEn:'Tables and KOT',icon:<UtensilsCrossed size={18}/>},
 {view:'audit',labelBn:'অডিট',labelEn:'Audit',icon:<Shield size={18}/>},
 {view:'branding',labelBn:'প্রিন্ট ডিজাইন',labelEn:'Receipt design',icon:<Settings2 size={18}/>},
 {view:'settings',labelBn:'সেটিংস',labelEn:'Settings',icon:<Settings2 size={18}/>},
 {view:'platform',labelBn:'প্ল্যাটফর্ম',labelEn:'Platform',icon:<Shield size={18}/>}
];

export function BusinessWorkspaceNavigation({focus,view,shopName,owner,admin,onOpen,onOpenMedicines}:{
 focus:BusinessFocus;view:AppView;shopName:string;owner:boolean;admin:boolean;
 onOpen:(view:AppView)=>void;onOpenMedicines:()=>void;
}){
 const {language}=useLanguage(),bn=language==='bn';
 const available=entries.filter(x=>(x.view!=='restaurant'||focus==='RESTAURANT')&&canOpenAppView(x.view,owner?'OWNER':'CASHIER',admin));
 const ordered=orderedWorkspaceViews(focus,available.map(x=>x.view));
 const byId=new Map(available.map(x=>[x.view,x]));
 const primary=ordered.filter(x=>isPrimaryWorkspaceView(focus,x)&&x!=='settings');
 const others=ordered.filter(x=>!isPrimaryWorkspaceView(focus,x)&&x!=='settings'&&x!=='platform');
 const activeSecondary=others.includes(view);
 const [moreOpen,setMoreOpen]=useState(activeSecondary);
 useEffect(()=>setMoreOpen(activeSecondary),[focus,activeSecondary]);
 const profile=workspaceProfile(focus);
 const button=(id:AppView)=>{
  const entry=byId.get(id);if(!entry)return null;
  return <button key={id} type="button" className={view===id?'active':''}
   aria-current={view===id?'page':undefined} onClick={()=>onOpen(id)}>
   {entry.icon}{bn?entry.labelBn:entry.labelEn}
  </button>;
 };
 return <nav aria-label={bn?'ব্যবসাভিত্তিক মেনু':'Business workspace navigation'}>
  <span className="admin-nav-label">{bn?profile.nameBn:profile.nameEn} · {bn?'প্রধান কাজ':'Primary'}</span>
  {primary.map(button)}
  {focus==='PHARMACY'&&owner&&<button type="button" className="business-medicine-link"
   onClick={onOpenMedicines}><Package size={18}/>{bn?'Medicine Master ও DGDA':'Medicine Master & DGDA'}</button>}
  <details key={shopName+'|'+focus} className="business-other-tools" open={moreOpen} onToggle={e=>setMoreOpen(e.currentTarget.open)}>
   <summary>{bn?'অন্যান্য মডিউল':'More tools'}</summary>
   <div>{others.map(button)}</div>
  </details>
  {button('settings')}{admin&&button('platform')}
 </nav>;
}
