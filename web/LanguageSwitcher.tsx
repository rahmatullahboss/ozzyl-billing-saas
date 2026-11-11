import React from 'react';
import {Languages} from 'lucide-react';
import {useLanguage, type AppLanguage} from './i18n.js';

/** Works in desktop top bar, mobile drawer, and account settings. */
export function LanguageSwitcher({compact=false}:{compact?:boolean}){
  const {language,setLanguage,t}=useLanguage();
  return <label className={'ozzyl-language-picker'+(compact?' compact':'')} style={{display:'inline-flex',alignItems:'center',gap:6,whiteSpace:'nowrap',fontSize:13}}>
    <Languages size={16} aria-hidden="true"/>
    {!compact&&<span>{t('common.language')}</span>}
    <select aria-label={t('common.language')} value={language}
      onChange={e=>setLanguage(e.target.value as AppLanguage)}
      style={{maxWidth:110,padding:'6px 5px',borderRadius:7,border:'1px solid var(--border,#d3d6da)',background:'var(--surface,#fff)',color:'inherit'}}>
      <option value="bn">বাংলা</option>
      <option value="en">English</option>
    </select>
  </label>;
}
