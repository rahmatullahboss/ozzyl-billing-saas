import React,{useCallback,useEffect,useState} from 'react';
import {Monitor, Moon,Sun} from 'lucide-react';
import './theme-tokens.css';

export type PosThemePreference='light'|'dark'|'system';
const STORAGE_KEY='ozzyl.pos.theme.v1';
const CHANGE_EVENT='ozzyl:pos-theme-change';

function storedPreference():PosThemePreference{
  if(typeof window==='undefined')return 'system';
  try{
    const saved=window.localStorage.getItem(STORAGE_KEY);
    return saved==='dark'||saved==='light'?saved:'system';
  }catch{return 'system';}
}
function resolvedTheme(preference:PosThemePreference):'light'|'dark'{
  if(preference!=='system')return preference;
  return typeof window!=='undefined'&&window.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light';
}
function applyTheme(preference:PosThemePreference){
  if(typeof document==='undefined')return;
  const theme=resolvedTheme(preference);
  document.documentElement.dataset.ozzylTheme=theme;
  document.documentElement.style.colorScheme=theme;
}
export function usePosTheme(){
  const [preference,setStoredPreference]=useState<PosThemePreference>(storedPreference);
  const [theme,setTheme]=useState<'light'|'dark'>(()=>resolvedTheme(storedPreference()));
  const setPreference=useCallback((next:PosThemePreference)=>{
    try{
      if(next==='system')window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY,next);
    }catch{/* Use an in-memory choice if browser storage is unavailable. */}
    setStoredPreference(next);
    setTheme(resolvedTheme(next));
    applyTheme(next);
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT,{detail:next}));
  },[]);
  useEffect(()=>{
    applyTheme(preference);
    const media=window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSystemChange=()=>{
      if(storedPreference()==='system'){
        const next=resolvedTheme('system');
        setTheme(next);
        applyTheme('system');
      }
    };
    const onStorage=(event:StorageEvent)=>{
      if(event.key!==STORAGE_KEY&&event.key!==null)return;
      const next=storedPreference();
      setStoredPreference(next);
      setTheme(resolvedTheme(next));
      applyTheme(next);
    };
    const onLocal=(event:Event)=>{
      const next=(event as CustomEvent<PosThemePreference>).detail;
      if(next!=='system'&&next!=='light'&&next!=='dark')return;
      setStoredPreference(next);
      setTheme(resolvedTheme(next));
    };
    media?.addEventListener('change',onSystemChange);
    window.addEventListener('storage',onStorage);
    window.addEventListener(CHANGE_EVENT,onLocal);
    return ()=>{
      media?.removeEventListener('change',onSystemChange);
      window.removeEventListener('storage',onStorage);
      window.removeEventListener(CHANGE_EVENT,onLocal);
    };
  },[preference]);
  return {theme,preference,setPreference};
}

/** App-shell control. Do not mount inside a printable invoice or receipt. */
export function ThemeToggle({compact=false}:{compact?:boolean}){
  const {theme,preference,setPreference}=usePosTheme();
  const dark=theme==='dark';
  return <div className={'ozzyl-theme-control'+(compact?' is-compact':'')} role="group" aria-label="অ্যাপের রঙের থিম">
    <button className="ozzyl-theme-toggle" type="button"
      aria-label={dark?'আলো মোড চালু করুন':'অন্ধকার মোড চালু করুন'}
      aria-pressed={dark} title={dark?'Light mode':'Dark mode'}
      onClick={()=>setPreference(dark?'light':'dark')}>
      {dark?<Sun size={18} aria-hidden="true"/>:<Moon size={18} aria-hidden="true"/>}
      {!compact&&<span>{dark?'আলো মোড':'ডার্ক মোড'}</span>}
    </button>
    {preference!=='system'&&<button type="button" className="ozzyl-theme-system"
      onClick={()=>setPreference('system')} title="ডিভাইসের সেটিং অনুযায়ী"
      aria-label="সিস্টেম থিম ব্যবহার করুন"><Monitor size={15} aria-hidden="true"/>{!compact&&'সিস্টেম'}</button>}
  </div>;
}
