import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
type Member={unitId:string;serialNumber:string;originalReturnEventId:string};
type Pack={id:string;kind:'BOX'|'CARTON';factor:number;members:Member[]};
type Body={rootId:string;confirmed:true;inspectionEvidence:string;members:Member[]};
export function G16NonstockPackOpen({shopId,locationId}:{shopId:string;locationId:string}){
 const {language}=useLanguage(),t=(bn:string,en:string)=>language==='bn'?bn:en;
 const base='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(locationId)+'/nonstock-packs';
 const [enabled,setEnabled]=useState(false),[root,setRoot]=useState(''),[pack,setPack]=useState<Pack|null>(null),[scans,setScans]=useState<Record<string,string>>({}),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[searching,setSearching]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const turn=useRef(0),sending=useRef(false),attempt=useRef<{key:string;body:Body}|null>(null);
 const locked=busy||uncertain||searching,normalize=(s:string)=>s.trim().toUpperCase();
 const validRoot=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(root.trim());
 const ready=!!pack&&pack.id===root.trim().toLowerCase()&&pack.members.length===pack.factor&&pack.members.every(m=>normalize(scans[m.unitId]??'')===normalize(m.serialNumber))&&note.trim().length>=12&&confirmed;
 async function find(id?:string){
  if(sending.current||attempt.current)return;
  const req=++turn.current;setSearching(true);setError('');setPack(null);setScans({});setConfirmed(false);
  try{
   const res=await fetch(base+(id?'?rootId='+encodeURIComponent(id):''),{headers:{'x-ozzyl-client':'1'},credentials:'same-origin'});
   if(!res.ok)throw Error('Pack lookup '+res.status);
   const d=await res.json();if(req!==turn.current)return;
   setEnabled(d.enabled===true);
   if(id&&d.enabled===true){
    if(!d.pack||d.pack.id!==id||!Array.isArray(d.pack.members)||d.pack.members.length!==d.pack.factor||!d.pack.members.length||new Set(d.pack.members.map((m:Member)=>m.unitId)).size!==d.pack.factor)throw Error(t('সব সদস্যের প্রকৃত quarantine hold প্রমাণ পাওয়া যায়নি।','Original pack with all members physically held in this quarantine not found.'));
    setPack(d.pack);
   }
  }catch(e){if(req===turn.current)setError((e as Error).message);}
  finally{if(req===turn.current)setSearching(false);}
 }
 useEffect(()=>{void find();return()=>{++turn.current;};},[base]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(sending.current)return;
  if(!attempt.current){if(!ready||!pack)return;
   attempt.current={key:crypto.randomUUID(),body:{rootId:pack.id,inspectionEvidence:note.trim(),confirmed:true,members:pack.members.map(m=>({...m,serialNumber:scans[m.unitId].trim()}))}};
  }
  const a=attempt.current;sending.current=true;setBusy(true);setError('');setNotice('');
  try{
   const res=await fetch(base+'/open',{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},credentials:'same-origin',body:JSON.stringify(a.body)});
   const d=await res.json().catch(()=>({}));
   if(!res.ok){if(res.status>=400&&res.status<500&&![408,429].includes(res.status)){attempt.current=null;setUncertain(false);}throw Error(d.code??'Opening failed');}
   if(typeof d.eventId!=='string'||d.rootId!==a.body.rootId||d.locationId!==locationId||d.stockChanged!==false||d.moneyPosted!==false||!Array.isArray(d.unitIds)||new Set(d.unitIds).size!==a.body.members.length||d.unitIds.length!==a.body.members.length||!a.body.members.every(m=>d.unitIds.includes(m.unitId)))throw Error('Unverified opening receipt; retry identical request');
   attempt.current=null;setUncertain(false);setPack(null);setScans({});setRoot('');setNote('');setConfirmed(false);setNotice(t('প্যাক খোলা হয়েছে। সদস্যগুলো nonstock; মোট স্টক ও টাকা অপরিবর্তিত।','Pack opened. Members remain nonstock; stock and money unchanged.'));
  }catch(e){setError((e as Error).message);setUncertain(!!attempt.current);}
  finally{sending.current=false;setBusy(false);}
 }
 if(!enabled&&!error)return null;
 return <section aria-label="Nonstock pack opening"><h3>{t('ক্ষতিগ্রস্ত ফেরত প্যাক খোলা','Open damaged returned pack')}</h3>
 <p>{t('আগে প্রতিটি সদস্যের প্রকৃত quarantine hold রেকর্ড করুন। প্যাক খোলা হলে বিক্রয়যোগ্য স্টক বাড়বে না।','Record the physical quarantine hold for every member first. Opening does not restore saleable stock.')}</p>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {enabled&&<form onSubmit={submit}>
 <label>{t('প্রকৃত প্যাক আইডি','Physical pack ID')}<input value={root} disabled={locked} autoComplete="off" onChange={e=>{setRoot(e.target.value);setPack(null);setScans({});setConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!locked&&validRoot)void find(root.trim().toLowerCase());}}}/></label>
 <button type="button" disabled={locked||!validRoot} onClick={()=>void find(root.trim().toLowerCase())}>{t('আসল প্যাক খুঁজুন','Find original pack')}</button>
 {pack&&<><p>{pack.kind} · {pack.factor} {t('সদস্য','members')}</p>
 {pack.members.map((m,i)=><label key={m.unitId}>{t('প্রকৃত সিরিয়াল স্ক্যান','Scan witnessed serial')} {i+1} · {m.serialNumber}<input value={scans[m.unitId]??''} disabled={locked} autoComplete="off" onChange={e=>{setScans(v=>({...v,[m.unitId]:e.target.value}));setConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>)}
 <label>{t('প্যাক খোলার প্রমাণ','Opening evidence')}<textarea value={note} disabled={locked} minLength={12} maxLength={400} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} disabled={locked} onChange={e=>setConfirmed(e.target.checked)}/>{t('আসল প্যাক খুলেছি এবং সব সদস্য হাতে যাচাই করেছি','I opened the original pack and witnessed every member')}</label>
 <button type="submit" disabled={busy||(!uncertain&&!ready)}>{uncertain?t('একই অনুরোধ আবার পাঠান','Retry same opening'):t('প্যাক খোলা নিশ্চিত করুন','Confirm pack opening')}</button>
 </>}
 </form>}
 </section>;
}
