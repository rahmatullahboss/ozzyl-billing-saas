import React from 'react';
import {ChevronRight, LogOut, Shield} from 'lucide-react';
import {PlatformSubscriptionDashboard} from './PlatformSubscriptionDashboard.js';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';

export function PlatformOnlyApp({name,onLogout}:{name:string;onLogout:()=>void}){
  const {t}=useLanguage();
  return <div className="app platform-only">
    <aside className="sidebar">
      <div className="brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /><div><strong>OZZYL</strong><small>BILLING</small></div></div>
      <div className="store-label">{t('platform.eyebrow')}</div>
      <nav><button className="active"><Shield size={18}/> {t('platform.title')}</button></nav>
      <div className="sidebar-bottom"><span><Shield size={15}/>PLATFORM ADMIN</span>
        <button onClick={onLogout}><LogOut size={18}/>{t('platform.logout')}</button></div>
    </aside>
    <main className="content">
      <header className="topbar"><div className="location">Ozzyl <ChevronRight size={14}/> {t('platform.title')}</div>
        <div className="profile"><span className="avatar">{name.slice(0,1)}</span><div><strong>{name}</strong><small>Platform Admin</small></div></div></header>
      <div className="page">
        <div className="platform-only-toolbar"><strong>{t('platform.eyebrow')}</strong><LanguageSwitcher compact/>
          <button className="secondary" onClick={onLogout}><LogOut size={16}/>{t('platform.logout')}</button></div>
        <PlatformSubscriptionDashboard/>
      </div>
    </main>
  </div>;
}
