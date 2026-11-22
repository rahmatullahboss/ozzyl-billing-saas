import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
type Unit={id:string;serialNumber:string;originalReturnEventId:string;physicalStatus:'UNVERIFIED_LOCATION'|'HELD'|'DISPOSED'|'SALVAGE_PENDING'|'SALVAGE_REJECTED';salvageInspectionEventId?:string|null;salvageInspectionReference?:string|null;salvageInspectionEvidence?:string|null;salvageRejectionReference?:string|null;salvageDestinationId?:string|null;salvageDestinationName?:string|null;verifiedLocationId:string|null;disposalReference:string|null};
type Command={unitId:string;originalReturnEventId:string;serialNumber:string;action:'HOLD'|'DISPOSE'|'SALVAGE_INSPECT'|'SALVAGE_REJECT'|'SALVAGE_RESTORE';destinationLocationId?:string;reference:string;inspectionEvidence:string;confirmed:true};
export function G16NonstockSerials({shopId,locationId}:{shopId:string;locationId:string}){
 const {language}=useLanguage(),bn=language==='bn';
 const [salvageEnabled,setSalvageEnabled]=useState(false),[holdAction,setHoldAction]=useState<'DISPOSE'|'SALVAGE_INSPECT'>('DISPOSE');
 const [restoreEnabled,setRestoreEnabled]=useState(false),[pendingAction,setPendingAction]=useState<'SALVAGE_REJECT'|'SALVAGE_RESTORE'>('SALVAGE_REJECT');
 const [enabled,setEnabled]=useState(false),[units,setUnits]=useState<Unit[]>([]),[scan,setScan]=useState('');
 const [selected,setSelected]=useState(''),[reference,setReference]=useState(''),[note,setNote]=useState(''),[confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const request=useRef(0),sending=useRef(false),attempt=useRef<{key:string;body:Command}|null>(null);
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(locationId)+'/nonstock-serials';
 const unit=units.find(x=>x.id===selected),locked=busy||uncertain;
 const canRestore=restoreEnabled&&unit?.physicalStatus==='SALVAGE_PENDING'&&Boolean(unit.salvageDestinationId);
 async function load(exact?:string){
  const id=++request.current;setLoading(true);setError('');setSelected('');
  try{
   const res=await fetch(endpoint+(exact?'?serialNumber='+encodeURIComponent(exact):''),{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
   if(!res.ok)throw Error('Nonstock custody lookup '+res.status);
   const data=await res.json() as {enabled:boolean;salvageInspectionEnabled?:boolean;salvageRestoreEnabled?:boolean;units:Unit[]};
   if(id!==request.current)return;
   setEnabled(data.enabled);setSalvageEnabled(data.salvageInspectionEnabled===true);setRestoreEnabled(data.salvageRestoreEnabled===true);setPendingAction('SALVAGE_REJECT');setHoldAction('DISPOSE');setUnits(data.units);if(exact&&data.units.length===1)setSelected(data.units[0].id);
  }catch(e){if(id===request.current)setError((e as Error).message);}
  finally{if(id===request.current)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>{++request.current;};},[endpoint]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(sending.current)return;
  if(!attempt.current){
   if(!unit||unit.physicalStatus==='DISPOSED'||scan.trim().toUpperCase()!==unit.serialNumber.trim().toUpperCase()||!confirm||reference.trim().length<5||note.trim().length<12)return;
   attempt.current={key:crypto.randomUUID(),body:{unitId:unit.id,originalReturnEventId:unit.originalReturnEventId,serialNumber:scan.trim(),
    action:unit.physicalStatus==='SALVAGE_PENDING'?(canRestore?pendingAction:'SALVAGE_REJECT'):unit.physicalStatus==='SALVAGE_REJECTED'?'DISPOSE':unit.physicalStatus==='HELD'?(salvageEnabled?holdAction:'DISPOSE'):'HOLD',...(canRestore&&pendingAction==='SALVAGE_RESTORE'?{destinationLocationId:unit.salvageDestinationId!}:{}),reference:reference.trim(),inspectionEvidence:note.trim(),confirmed:true}};
  }
  const a=attempt.current;sending.current=true;setBusy(true);setError('');setNotice('');
  try{
   const restoring=a.body.action==='SALVAGE_RESTORE';
   const {action,...restoreBody}=a.body;
   const response=await fetch(restoring?endpoint+'/restore':endpoint,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},body:JSON.stringify(restoring?restoreBody:a.body)});
   const data=await response.json();
   if(!response.ok){
    if(response.status>=400&&response.status<500&&![408,429].includes(response.status)){attempt.current=null;setUncertain(false);}
    throw Error(data.code??'Disposition failed');
   }
   if(typeof data.eventId!=='string'||data.unitId!==a.body.unitId||data.originalReturnEventId!==a.body.originalReturnEventId||data.action!==a.body.action||data.locationId!==locationId||data.globalStockChanged!==restoring||data.moneyChanged!==false||(restoring&&(data.destinationLocationId!==a.body.destinationLocationId||typeof data.stockMovementId!=='string'||data.restoredBase!==1||typeof data.recoveredCogsMinor!=='string'||!/^[0-9]+$/.test(data.recoveredCogsMinor))))throw Error('Unverified disposition receipt; retry identical request');
   attempt.current=null;setUncertain(false);setConfirm(false);setReference('');setNote('');setNotice(restoring?(bn?'১ PCS আসল বিক্রয়যোগ্য লোকেশনে পুনরুদ্ধার হয়েছে। মূল cost (পয়সা): ':'1 PCS restored to original saleable shelf. Historical cost (minor units): ')+data.recoveredCogsMinor+(bn?'। নতুন টাকা বা ক্রেডিট নেই।':'. No new payment or credit.'):a.body.action==='SALVAGE_INSPECT'?(bn?'পুনরুদ্ধারযোগ্য পণ্যের পরিদর্শন রেকর্ড হয়েছে। স্টক ও মূল্য পুনরুদ্ধার অনুমোদিত হয়নি।':'Salvage inspection recorded. Stock and cost recovery remain pending.'):(bn?'প্রকৃত অবস্থার প্রমাণ সংরক্ষিত। স্টক বা টাকা পরিবর্তন হয়নি।':'Physical disposition recorded; stock and money unchanged.'));
   await load(scan.trim());
  }catch(e){setError((e as Error).message);setUncertain(!!attempt.current);}
  finally{sending.current=false;setBusy(false);}
 }
 if(!enabled&&!loading&&!error)return null;
 return <section aria-label="Nonstock serial custody">
  <h3>{bn?'ক্ষতিগ্রস্ত ফেরত পণ্য (Nonstock)':'Damaged returned items (nonstock)'}</h3>
  <p>{bn?'স্টক-বহির্ভূত পণ্যের অবস্থান ও পরিদর্শন; কেবল যাচাইকৃত পুনরুদ্ধারেই বিক্রয়যোগ্য স্টক যোগ হয়।':'Physical custody and inspection are not restocks; only verified recovery adds saleable stock.'}</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {enabled&&<form onSubmit={submit}>
   <label>Serial / IMEI<input value={scan} autoComplete="off" disabled={locked||loading} onChange={e=>{setScan(e.target.value);setConfirm(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!locked&&!loading&&scan.trim().length>=4)void load(scan.trim());}}}/></label>
   <button type="button" disabled={locked||loading||scan.trim().length<4} onClick={()=>void load(scan.trim())}>{bn?'সিরিয়াল খুঁজুন':'Find exact serial'}</button>
   <label>{bn?'ফেরত পণ্য':'Returned item'}<select value={selected} disabled={locked||loading} onChange={e=>{setSelected(e.target.value);setPendingAction('SALVAGE_REJECT');setHoldAction('DISPOSE');setConfirm(false);}}><option value="">—</option>{units.map(u=><option key={u.id} value={u.id}>{u.serialNumber} · {u.physicalStatus}</option>)}</select></label>
   {unit?.physicalStatus==='DISPOSED'?<p role="status">{bn?'নিষ্পত্তি সম্পন্ন':'Already disposed'} · {unit.disposalReference}</p>:unit&&<>
    {unit.physicalStatus==='HELD'&&salvageEnabled&&<label>{bn?'পরবর্তী পদক্ষেপ':'Next action'}<select disabled={locked} value={holdAction} onChange={e=>{setHoldAction(e.target.value as typeof holdAction);setConfirm(false);}}><option value="DISPOSE">{bn?'নিষ্পত্তি':'Dispose'}</option><option value="SALVAGE_INSPECT">{bn?'ব্যবহারযোগ্য হিসেবে পরিদর্শন':'Inspect as potentially salvageable'}</option></select></label>}
    <p>{unit.physicalStatus==='SALVAGE_PENDING'?(bn?'পুনরুদ্ধারযোগ্য হিসেবে পরিদর্শিত। স্টক/মূল্য অনুমোদন বাকি। প্রয়োজনে পুনরায় পরীক্ষার প্রমাণ দিয়ে বাতিল করুন।':'Inspected as salvageable. Stock/cost recovery pending; reject only after documented reinspection.'):unit.physicalStatus==='SALVAGE_REJECTED'||(unit.physicalStatus==='HELD'&&holdAction==='DISPOSE')?(bn?'প্রকৃত নিষ্পত্তি রেকর্ড করুন':'Record actual completed disposal'):unit.physicalStatus==='HELD'?(bn?'ব্যবহারযোগ্যতা সরাসরি যাচাই করুন; স্টক পরিবর্তন হবে না।':'Witness usability; this does not change stock.'):(bn?'এখনকার প্রকৃত অবস্থান হাতে যাচাই করুন (পুরোনো অবস্থান অনুমান নয়)':'Witness the current physical item at this location; no historical location inferred.')}</p>
    {canRestore&&<label>{bn?'পুনরুদ্ধারের সিদ্ধান্ত':'Salvage decision'}<select disabled={locked} value={pendingAction} onChange={e=>{setPendingAction(e.target.value as typeof pendingAction);setConfirm(false);}}><option value="SALVAGE_REJECT">{bn?'পুনঃপরিদর্শনে বাতিল':'Reject after reinspection'}</option><option value="SALVAGE_RESTORE">{bn?'আসল বিক্রয়যোগ্য লোকেশনে ফেরত':'Restore to original saleable shelf'}</option></select></label>}
    {canRestore&&pendingAction==='SALVAGE_RESTORE'&&<p>{bn?'আসল গন্তব্য: ':'Original destination: '}{unit.salvageDestinationName??unit.salvageDestinationId}. {bn?'পণ্যটি হাতে ওই লোকেশনে পৌঁছানোর পর নিশ্চিত করুন। মূল বিক্রয়ের cost যাচাই না হলে কোনো stock যোগ হবে না।':'Confirm only after physically moving the inspected item to this shelf. The server requires verified original sale cost; otherwise no stock is added.'}</p>}
    {unit.salvageInspectionEventId&&<p>{bn?'পুনরুদ্ধার পরিদর্শন':'Salvage inspection'}: {unit.salvageInspectionReference} · {unit.salvageInspectionEvidence}</p>}
    {unit.salvageRejectionReference&&<p>{bn?'পরিদর্শন বাতিলের প্রমাণ':'Reinspection rejection'}: {unit.salvageRejectionReference}</p>}
    <label>{bn?'প্রমাণপত্র / রেফারেন্স':'Evidence reference'}<input value={reference} minLength={5} maxLength={120} required disabled={locked} onChange={e=>{setReference(e.target.value);setConfirm(false);}}/></label>
    <label>{bn?'পরীক্ষার বিবরণ':'Inspection evidence'}<textarea value={note} required minLength={12} maxLength={400} disabled={locked} onChange={e=>{setNote(e.target.value);setConfirm(false);}}/></label>
    <label><input type="checkbox" checked={confirm} disabled={locked} onChange={e=>setConfirm(e.target.checked)}/>{bn?'আমি প্রকৃত পণ্য ও কাজটি হাতে যাচাই করেছি':'I witnessed the actual item and physical action'}</label>
    <button type="submit" disabled={busy||(!uncertain&&(!confirm||reference.trim().length<5||note.trim().length<12||scan.trim().toUpperCase()!==unit.serialNumber.trim().toUpperCase()))}>{uncertain?'Retry same request':unit.physicalStatus==='SALVAGE_PENDING'?(canRestore&&pendingAction==='SALVAGE_RESTORE'?(bn?'স্টকে পুনরুদ্ধার নিশ্চিত':'Restore inspected item to original shelf'):(bn?'পুনরুদ্ধার পরিদর্শন বাতিল':'Reject salvage after reinspection')):unit.physicalStatus==='HELD'&&salvageEnabled&&holdAction==='SALVAGE_INSPECT'?(bn?'পুনরুদ্ধার পরিদর্শন সংরক্ষণ':'Record salvage inspection'):unit.physicalStatus==='HELD'||unit.physicalStatus==='SALVAGE_REJECTED'?(bn?'নিষ্পত্তি নিশ্চিত':'Confirm disposal'):(bn?'কোয়ারেন্টাইন হোল্ড নিশ্চিত':'Confirm quarantine hold')}</button>
   </>}
  </form>}
 </section>;
}
