import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
import type {HistoricalReleaseInput} from '../../src/branch/g16-historical-serial-reconciliation.js';
type Candidate={unitId:string;productId:string;serialNumber:string;sourceLocationId:string;sourceLocationName:string;destinationLocationId:string;priorEventId:string;inspectionEventId:string;releasedAt:string};
export function G16HistoricalSerialRelease({shopId,locationId}:{shopId:string;locationId:string}){
 const bn=useLanguage().language==='bn';
 const [enabled,setEnabled]=useState(false),[serial,setSerial]=useState(''),[candidate,setCandidate]=useState<Candidate|null>(null);
 const [evidence,setEvidence]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const attempt=useRef<{key:string;body:HistoricalReleaseInput}|null>(null),running=useRef(false),seq=useRef(0);
 const url='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(locationId)+'/historical-serial-release';
 const headers={'x-ozzyl-client':'1'};
 useEffect(()=>{const n=++seq.current;void fetch(url,{credentials:'same-origin',headers}).then(async r=>{if(r.ok){const d=await r.json();if(seq.current===n)setEnabled(d.enabled===true);}}).catch(()=>undefined);return()=>{++seq.current;};},[url]);
 async function lookup(e:React.FormEvent){
  e.preventDefault();if(running.current||attempt.current||serial.trim().length<4)return;
  running.current=true;setBusy(true);setError('');setNotice('');setCandidate(null);setConfirmed(false);
  try{const r=await fetch(url+'?serialNumber='+encodeURIComponent(serial.trim()),{credentials:'same-origin',headers});const d=await r.json();if(!r.ok)throw Error(d.code??'Search failed');
   const c=d.units?.[0];if(!c||d.units.length!==1||c.destinationLocationId!==locationId||c.serialNumber.toUpperCase()!==serial.trim().toUpperCase())throw Error(bn?'এই সিরিয়ালের প্রমাণযোগ্য পুরোনো ছাড়ের রেকর্ড পাওয়া যায়নি।':'No matching historical release candidate found.');
   setCandidate(c);
  }catch(e){setError((e as Error).message);}finally{running.current=false;setBusy(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(running.current)return;
  if(!attempt.current){if(!candidate||!confirmed||evidence.trim().length<12||candidate.serialNumber.toUpperCase()!==serial.trim().toUpperCase())return;
   const {unitId,productId,sourceLocationId,priorEventId,inspectionEventId}=candidate;
   attempt.current={key:crypto.randomUUID(),body:{unitId,productId,sourceLocationId,priorEventId,inspectionEventId,serialNumber:serial.trim(),inspectionEvidence:evidence.trim(),confirmed:true}};
  }
  running.current=true;setBusy(true);setError('');setNotice('');
  const a=attempt.current;
  try{const r=await fetch(url,{method:'POST',credentials:'same-origin',headers:{...headers,'content-type':'application/json','idempotency-key':a.key},body:JSON.stringify(a.body)}),d=await r.json();
   if(!r.ok){if(r.status>=400&&r.status<500&&![408,429].includes(r.status))attempt.current=null;throw Error(d.code??'Reconciliation rejected');}
   if(!d.eventId||d.unitId!==a.body.unitId||d.locationId!==locationId||d.stockChanged!==false||d.moneyPosted!==false)throw Error('Unverified receipt. Retry identical request.');
   attempt.current=null;setUncertain(false);setCandidate(null);setSerial('');setEvidence('');setConfirmed(false);
   setNotice(bn?'মূল প্রমাণের ভিত্তিতে অবস্থান তথ্য সংশোধন হয়েছে। স্টক ও টাকা অপরিবর্তিত।':'Location metadata reconciled from original evidence. Stock and money unchanged.');
  }catch(e){setUncertain(!!attempt.current);setError((e as Error).message);}finally{running.current=false;setBusy(false);}
 }
 if(!enabled)return null;
 const lock=busy||uncertain;
 return <section aria-label="Historical serial release reconciliation">
  <h3>{bn?'পুরোনো সিরিয়াল ছাড়ের অবস্থান যাচাই':'Historical serial release reconciliation'}</h3>
  <p>{bn?'আগে ছাড় দেওয়া পণ্যের অবস্থান তথ্য ভুল থাকলে মূল ঘটনা ও বর্তমান পণ্য যাচাই করে শুধু অবস্থান তথ্য সংশোধন করুন।':'Correct only stale location metadata for an earlier inspected release. Original evidence and the actual unit must agree.'}</p>
  <form onSubmit={lookup}><label>{bn?'সিরিয়াল / IMEI':'Serial / IMEI'}<input value={serial} maxLength={120} disabled={lock} onChange={e=>{setSerial(e.target.value);setCandidate(null);setConfirmed(false);}}/></label><button disabled={lock||serial.trim().length<4}>{bn?'খুঁজুন':'Find exact serial'}</button></form>
  {candidate&&<form onSubmit={submit}>
   <p>{candidate.serialNumber} · {bn?'পুরোনো লোকেশন':'Previous location'}: {candidate.sourceLocationName} · {new Date(candidate.releasedAt).toLocaleDateString(bn?'bn-BD':'en-BD')}</p>
   <label>{bn?'যাচাইয়ের প্রমাণ':'Inspection evidence'}<textarea required minLength={12} maxLength={400} value={evidence} disabled={lock} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}/></label>
   <label><input type="checkbox" checked={confirmed} disabled={lock} onChange={e=>setConfirmed(e.target.checked)}/>{bn?'প্রকৃত সিরিয়াল ও বর্তমান লোকেশন যাচাই করেছি':'I physically verified the exact serial and current location'}</label>
   <button disabled={busy||(!uncertain&&(!confirmed||evidence.trim().length<12))}>{uncertain?(bn?'একই অনুরোধ আবার যাচাই':'Retry identical request'):(bn?'অবস্থান তথ্য সংশোধন':'Reconcile metadata')}</button>
  </form>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
