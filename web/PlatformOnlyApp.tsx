import React from 'react';
import {ChevronRight, LogOut, Shield} from 'lucide-react';
import {PlatformSubscriptionDashboard} from './PlatformSubscriptionDashboard.js';

export function PlatformOnlyApp({name,onLogout}:{name:string;onLogout:()=>void}){
  return <div className="app platform-only">
    <aside className="sidebar">
      <div className="brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /><div><strong>OZZYL</strong><small>BILLING</small></div></div>
      <div className="store-label">প্ল্যাটফর্ম পরিচালনা</div>
      <nav><button className="active"><Shield size={18}/> প্ল্যাটফর্ম অ্যাডমিন</button></nav>
      <div className="sidebar-bottom"><span><Shield size={15}/>PLATFORM ADMIN</span>
        <button onClick={onLogout}><LogOut size={18}/>লগআউট</button></div>
    </aside>
    <main className="content">
      <header className="topbar"><div className="location">Ozzyl <ChevronRight size={14}/> প্ল্যাটফর্ম অ্যাডমিন</div>
        <div className="profile"><span className="avatar">{name.slice(0,1)}</span><div><strong>{name}</strong><small>Platform Admin</small></div></div></header>
      <div className="page">
        <div className="platform-only-toolbar"><strong>Platform Management</strong>
          <button className="secondary" onClick={onLogout}><LogOut size={16}/>লগআউট</button></div>
        <PlatformSubscriptionDashboard/>
      </div>
    </main>
  </div>;
}
