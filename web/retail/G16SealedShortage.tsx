import React,{useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
type Member={unitId:string;serialNumber:string};
type Root={id:string;lineId:string;members:Member[];packKind:'BOX'|'CARTON'};
type Location={id:string;name:string};
type Witness={state:''|'QUARANTINE'|'LOSS';scan:string};
type Payload={expectedRevision:number;quarantineLocationId:string;inspectionEvidence:string;damagedShortageRootIds:string[];lines:[{lineId:string;acceptedBase:0;quarantinedBase:number;quarantinedSerialIds:string[];lostBase:number;lostSerialIds:string[];returnedBase:0}]};
export function G16SealedShortage({shopId,transferId,revision,roots,locations,disabled,onRecorded}:{shopId:string;transferId:string;revision:string;roots:Root[];locations:Location[];disabled:boolean;onRecorded:()=>Promise<void>}){
 const {language}=useLanguage(),t=(bn:string,en:string)=>language==='bn'?bn:en;
 const [rootId,setRootId]=useState(''),[scan,setScan]=useState(''),[loc,setLoc]=useState(''),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [members,setMembers]=useState<Record<string,Witness>>({}),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
 const attempt=useRef<{key:string;body:Payload}|null>(null),sending=useRef(false);
 const root=roots.find(r=>r.id===rootId);
 const locked=disabled||busy||uncertain||done;
 const present=root?.members.filter(m=>members[m.unitId]?.state==='QUARANTINE')??[],lost=root?.members.filter(m=>members[m.unitId]?.state==='LOSS')??[];
 const ready=!!root&&scan.trim().toLowerCase()===rootId.toLowerCase()&&present.length>0&&lost.length>0&&present.length+lost.length===root.members.length&&present.every(m=>members[m.unitId]?.scan.trim().toUpperCase()===m.serialNumber.trim().toUpperCase())&&locations.some(l=>l.id===loc)&&note.trim().length>=12&&confirmed;
 function update(id:string,change:Partial<Witness>){setMembers(m=>({...m,[id]:{state:m[id]?.state??'',scan:m[id]?.scan??'',...change}}));setConfirmed(false);}
 async function send(e:React.FormEvent){
  e.preventDefault();if(sending.current||disabled||done)return;
  if(!attempt.current){if(!ready||!root)return;
   attempt.current={key:crypto.randomUUID(),body:{expectedRevision:Number(revision),quarantineLocationId:loc,inspectionEvidence:note.trim(),damagedShortageRootIds:[root.id],lines:[{lineId:root.lineId,acceptedBase:0,quarantinedBase:present.length,quarantinedSerialIds:present.map(m=>m.unitId),lostBase:lost.length,lostSerialIds:lost.map(m=>m.unitId),returnedBase:0}]}};
  }
  const a=attempt.current;sending.current=true;setBusy(true);setError('');
  try{
   const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/inventory-transfers/'+encodeURIComponent(transferId)+'/receipts',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},body:JSON.stringify(a.body)});
   const d=await res.json().catch(()=>({}));
   if(!res.ok){if(res.status>=400&&res.status<500&&res.status!==408&&res.status!==429){attempt.current=null;setUncertain(false);}throw Error(d.code??'Shortage receipt failed');}
   if(d.transferId!==transferId||Number(d.revision)!==a.body.expectedRevision+1||typeof d.status!=='string')throw Error('Unverified receipt; retry identical request');
   attempt.current=null;setUncertain(false);setDone(true);await onRecorded();
  }catch(e){setError((e as Error).message);setUncertain(!!attempt.current);}finally{sending.current=false;setBusy(false);}
 }
 if(!roots.length&&!uncertain)return null;
 return <form onSubmit={send} aria-label="Sealed pack shortage">
  <h3>{t('ক্ষতিগ্রস্ত প্যাকে অনুপস্থিত সদস্য','Damaged sealed pack shortage')}</h3>
  <p>{t('শুধু উপস্থিত সদস্য কোয়ারেন্টাইনে নিন। অনুপস্থিত সদস্য স্থায়ী loss হিসেবে রেকর্ড হবে।','Only physically present members enter quarantine. Missing members are recorded as loss.')}</p>
  {error&&<p role="alert">{error}</p>}{done&&<p role="status">{t('শর্টেজ রেকর্ড হয়েছে','Shortage recorded')}</p>}
  <label>{t('আসল প্যাক','Original pack')}<select value={rootId} disabled={locked} onChange={e=>{setRootId(e.target.value);setMembers({});setScan('');setConfirmed(false);}}><option value="">{t('নির্বাচন করুন','Choose')}</option>{roots.map(r=><option key={r.id} value={r.id}>{r.packKind} · {r.members.length} · {r.id}</option>)}</select></label>
  {root&&<>
   <label>{t('প্রকৃত প্যাক আইডি স্ক্যান','Scan physical pack ID')}<input disabled={locked} value={scan} onChange={e=>{setScan(e.target.value);setConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>
   {root.members.map((m,i)=><div key={m.unitId}><strong>{i+1}. {m.serialNumber}</strong>
    <label>{t('সদস্যের অবস্থা','Member condition')} {i+1}<select disabled={locked} value={members[m.unitId]?.state??''} onChange={e=>update(m.unitId,{state:e.target.value as Witness['state'],scan:''})}><option value="">{t('নির্বাচন করুন','Choose')}</option><option value="QUARANTINE">{t('উপস্থিত — কোয়ারেন্টাইন','Present — quarantine')}</option><option value="LOSS">{t('অনুপস্থিত — loss','Missing — loss')}</option></select></label>
    {members[m.unitId]?.state==='QUARANTINE'&&<label>{t('প্রকৃত সিরিয়াল স্ক্যান','Scan present serial')} {i+1}<input disabled={locked} value={members[m.unitId]?.scan??''} onChange={e=>update(m.unitId,{scan:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>}
   </div>)}
   <label>{t('কোয়ারেন্টাইন লোকেশন','Quarantine location')}<select disabled={locked} value={loc} onChange={e=>{setLoc(e.target.value);setConfirmed(false);}}><option value="">{t('নির্বাচন করুন','Choose')}</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
   <label>{t('ক্ষতি ও অনুপস্থিতির প্রমাণ','Damage and shortage evidence')}<textarea disabled={locked} minLength={12} maxLength={1000} value={note} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>
   <p>{present.length} {t('উপস্থিত','present')} · {lost.length} {t('অনুপস্থিত','missing')}</p>
   <label><input type="checkbox" disabled={locked} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{t('আসল প্যাক ও প্রতিটি উপস্থিত/অনুপস্থিত সদস্য সরাসরি যাচাই করেছি','I verified the physical pack and every present/missing member')}</label>
   <button type="submit" className="primary" disabled={disabled||busy||done||(!uncertain&&!ready)}>{uncertain?t('একই অনুরোধ আবার পাঠান','Retry identical receipt'):t('শর্টেজ নিশ্চিত করুন','Confirm shortage')}</button>
  </>}
 </form>;
}
