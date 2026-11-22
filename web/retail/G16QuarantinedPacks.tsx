import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
type Member={unitId:string;serialNumber:string|null};
type Witness={unitId:string;serialNumber:string;disposition:'HOLD'|'RELEASE'};
type Location={id:string;name:string};
type Pack={id:string;kind:'BOX'|'CARTON';productId:string;expectedTransferId:string;unitIds:string[];members?:Member[]};
type Body={rootId:string;productId:string;expectedTransferId:string;inspectionEvidence:string;confirmed:true;members?:Witness[];destinationLocationId?:string};
export function G16QuarantinedPacks({shopId,sourceId,onOpened,disabled,destinations=[]}:{shopId:string;sourceId:string;onOpened:()=>Promise<void>;disabled:boolean;destinations?:readonly Location[]}){
 const [packs,setPacks]=useState<Pack[]>([]),[enabled,setEnabled]=useState(false),[selected,setSelected]=useState(''),[scan,setScan]=useState(''),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const {language}=useLanguage(),t=(bn:string,en:string)=>language==='bn'?bn:en;
 const [classAvailable,setClassAvailable]=useState(false),[classify,setClassify]=useState(false),[dest,setDest]=useState('');
 const [witness,setWitness]=useState<Record<string,{serialNumber:string;disposition:''|'HOLD'|'RELEASE'}>>({});
 function resetClassification(){setClassify(false);setWitness({});setDest('');setConfirmed(false);}
 const attempt=useRef<{key:string;body:Body;ids:string[]}|null>(null),inFlight=useRef(false),seq=useRef(0);
 const url='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(sourceId);
 const lock=disabled||busy||uncertain;
 async function load(id?:string){
  const serial=++seq.current;setLoading(true);setError('');setSelected('');resetClassification();
  try{const r=await fetch(url+'/quarantined-packs'+(id?'?rootId='+encodeURIComponent(id):''),{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
    const d=await r.json();if(serial!==seq.current)return;
    if(!r.ok)throw Error(d.code??'Pack inspection unavailable');
    setEnabled(d.enabled===true);setClassAvailable(d.classificationAvailable===true);setPacks(d.packs??[]);if(id&&d.packs?.length===1)setSelected(d.packs[0].id);
  }catch(e){if(serial===seq.current){setError((e as Error).message);setPacks([]);}}
  finally{if(serial===seq.current)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>{++seq.current;};},[url]);
 const chosen=packs.find(p=>p.id===selected);
 const members=chosen?.members??[];
 const canClassify=classAvailable&&members.length>0&&members.length===chosen?.unitIds.length&&members.length<=100&&members.every(m=>typeof m.serialNumber==='string');
 const releaseCount=members.filter(m=>witness[m.unitId]?.disposition==='RELEASE').length;
 const classReady=!classify||(canClassify&&members.every(m=>{const w=witness[m.unitId];return !!w?.disposition&&w.serialNumber.trim().toUpperCase()===m.serialNumber?.trim().toUpperCase();})&&(!releaseCount||destinations.some(l=>l.id===dest)));
 function updateMember(id:string,change:Partial<{serialNumber:string;disposition:''|'HOLD'|'RELEASE'}>){setWitness(prev=>({...prev,[id]:{serialNumber:prev[id]?.serialNumber??'',disposition:prev[id]?.disposition??'',...change}}));setConfirmed(false);}
 async function submit(e:React.FormEvent){
   e.preventDefault();if(inFlight.current||disabled)return;
   if(!attempt.current){
    if(!chosen||!confirmed||scan.trim().toLowerCase()!==chosen.id.toLowerCase()||note.trim().length<12||!classReady)return;
    attempt.current={key:crypto.randomUUID(),body:{rootId:chosen.id,productId:chosen.productId,expectedTransferId:chosen.expectedTransferId,inspectionEvidence:note.trim(),confirmed:true,...(classify?{members:members.map(m=>({unitId:m.unitId,serialNumber:witness[m.unitId].serialNumber.trim(),disposition:witness[m.unitId].disposition as Witness['disposition']})),...(releaseCount?{destinationLocationId:dest}:{})}:{})},ids:chosen.unitIds};
   }
   const a=attempt.current;inFlight.current=true;setBusy(true);setNotice('');setError('');
   try{
    const r=await fetch(url+(a.body.members?'/classify-quarantined-pack':'/open-quarantined-pack'),{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},body:JSON.stringify(a.body)});
    const d=await r.json();if(!r.ok){if(r.status>=400&&r.status<500&&r.status!==408&&r.status!==429){attempt.current=null;setUncertain(false);}throw Error(d.code??'Pack inspection failed');}
    if(!d.eventId||d.rootId!==a.body.rootId||d.locationId!==sourceId||(a.body.members?d.globalStockChanged!==false:d.stockChanged!==false)||d.moneyPosted!==false||!Array.isArray(d.unitIds)||d.unitIds.length!==a.ids.length||new Set(d.unitIds).size!==a.ids.length||!a.ids.every(id=>d.unitIds.includes(id)))throw Error('Inspection receipt not verified. Retry identical request.');
    if(a.body.members){const releases=a.body.members.filter(m=>m.disposition==='RELEASE').length;if(d.releasedBase!==releases||d.heldBase!==a.ids.length-releases||!Array.isArray(d.results)||d.results.length!==a.ids.length||!a.body.members.every(m=>d.results.some((r:any)=>r.unitId===m.unitId&&r.disposition===m.disposition&&(m.disposition!=='RELEASE'||typeof r.eventId==='string'))))throw Error('Classification receipt not verified. Retry identical request.');}
    attempt.current=null;setUncertain(false);setScan('');setNote('');setConfirmed(false);await load();await onOpened();
    setNotice(a.body.members?t('প্যাক পরীক্ষা ও ছাড় সম্পন্ন; ক্ষতিগ্রস্ত পণ্য কোয়ারেন্টাইনে রয়েছে। মোট স্টক ও টাকা অপরিবর্তিত।','Pack classified and usable units released; damaged units remain in quarantine. Total stock and money unchanged.'):'প্যাক খুলে প্রতিটি সিরিয়াল কোয়ারেন্টাইনে রাখা হয়েছে। কোনো স্টক বা টাকা পরিবর্তন হয়নি।');
   }catch(err){setUncertain(!!attempt.current);setError((err as Error).message);}
   finally{setBusy(false);inFlight.current=false;}
 }
 if(!enabled&&!loading&&!error)return null;
 return <section aria-label="Quarantined sealed pack inspection"><h3>ক্ষতিগ্রস্ত প্যাক পরীক্ষা ও খোলা</h3>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {enabled&&<form onSubmit={submit}>
 <p>পুরো প্যাক স্ক্যান করে খুলুন। প্রতিটি পণ্য কোয়ারেন্টাইনেই থাকবে; ছাড় বা নিষ্পত্তি আলাদাভাবে করতে হবে।</p>
 <label>Pack ID<input value={scan} disabled={lock||loading} onChange={e=>{setScan(e.target.value);resetClassification();}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(/^[0-9a-f-]{36}$/i.test(scan.trim()))void load(scan.trim());}}}/></label>
 <button type="button" disabled={lock||loading||!/^[0-9a-f-]{36}$/i.test(scan.trim())} onClick={()=>void load(scan.trim())}>Find pack</button>
 <button type="button" disabled={lock||loading} onClick={()=>void load()}>Refresh packs</button>
 <label>Quarantined pack<select value={selected} disabled={lock||loading} onChange={e=>{setSelected(e.target.value);resetClassification();}}><option value="">নির্বাচন করুন</option>{packs.map(p=><option key={p.id} value={p.id}>{p.kind} · {p.unitIds.length} PCS · {p.id}</option>)}</select></label>
 {canClassify&&<label><input type="checkbox" checked={classify} disabled={lock} onChange={e=>{setClassify(e.target.checked);setConfirmed(false);}}/>{t('প্রতিটি সদস্যের অবস্থা যাচাই ও usable পণ্য ছাড়','Inspect each member and release usable goods')}</label>}
 {classify&&<fieldset disabled={lock}><legend>{t('প্রতিটি আসল সিরিয়াল সরাসরি স্ক্যান করুন','Physically scan every original serial')}</legend>
 {members.map((m,i)=><div key={m.unitId}><strong>{i+1}. {m.serialNumber}</strong>
 <label>{t('যাচাইকৃত সিরিয়াল','Witnessed serial')} {i+1}<input value={witness[m.unitId]?.serialNumber??''} onChange={e=>updateMember(m.unitId,{serialNumber:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>
 <label>{t('সদস্যের সিদ্ধান্ত','Member disposition')} {i+1}<select value={witness[m.unitId]?.disposition??''} onChange={e=>updateMember(m.unitId,{disposition:e.target.value as Witness['disposition']|''})}><option value="">{t('নির্বাচন করুন','Choose')}</option><option value="RELEASE">{t('ব্যবহারযোগ্য — ছাড়','Usable — release')}</option><option value="HOLD">{t('ক্ষতিগ্রস্ত/অনিশ্চিত — কোয়ারেন্টাইন','Damaged/uncertain — hold')}</option></select></label></div>)}
 {releaseCount>0&&<label>{t('ছাড়ের গন্তব্য','Release destination')}<select value={dest} onChange={e=>{setDest(e.target.value);setConfirmed(false);}}><option value="">{t('নির্বাচন করুন','Choose')}</option>{destinations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
 <p>{t('ক্ষতিগ্রস্ত পণ্য আলাদা থাকবে। প্রকৃত নিষ্পত্তি আলাদা অনুমোদিত অপারেশন।','Damaged goods remain quarantined. Permanent disposal remains a separate authorized operation.')}</p></fieldset>}
 <label>Inspection evidence<textarea value={note} minLength={12} maxLength={400} disabled={lock} required onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} disabled={lock} onChange={e=>setConfirmed(e.target.checked)}/>পুরো প্যাক ও প্রতিটি পণ্য সরাসরি পরীক্ষা করেছি</label>
 <button type="submit" disabled={busy||disabled||(!uncertain&&(loading||!chosen||!confirmed||scan.trim().toLowerCase()!==chosen.id.toLowerCase()||note.trim().length<12||!classReady))}>{uncertain?'Retry same pack inspection':classify?t('পরীক্ষা ও ছাড় নিশ্চিত করুন','Confirm inspection and release'):'Confirm quarantine unpack'}</button>
 </form>}</section>;
}
