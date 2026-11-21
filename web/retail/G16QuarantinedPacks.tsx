import React,{useEffect,useRef,useState} from 'react';
type Pack={id:string;kind:'BOX'|'CARTON';productId:string;expectedTransferId:string;unitIds:string[]};
type Body={rootId:string;productId:string;expectedTransferId:string;inspectionEvidence:string;confirmed:true};
export function G16QuarantinedPacks({shopId,sourceId,onOpened,disabled}:{shopId:string;sourceId:string;onOpened:()=>Promise<void>;disabled:boolean}){
 const [packs,setPacks]=useState<Pack[]>([]),[enabled,setEnabled]=useState(false),[selected,setSelected]=useState(''),[scan,setScan]=useState(''),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const attempt=useRef<{key:string;body:Body;ids:string[]}|null>(null),inFlight=useRef(false),seq=useRef(0);
 const url='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(sourceId);
 const lock=disabled||busy||uncertain;
 async function load(id?:string){
  const serial=++seq.current;setLoading(true);setError('');setSelected('');setConfirmed(false);
  try{const r=await fetch(url+'/quarantined-packs'+(id?'?rootId='+encodeURIComponent(id):''),{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
    const d=await r.json();if(serial!==seq.current)return;
    if(!r.ok)throw Error(d.code??'Pack inspection unavailable');
    setEnabled(d.enabled===true);setPacks(d.packs??[]);if(id&&d.packs?.length===1)setSelected(d.packs[0].id);
  }catch(e){if(serial===seq.current){setError((e as Error).message);setPacks([]);}}
  finally{if(serial===seq.current)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>{++seq.current;};},[url]);
 const chosen=packs.find(p=>p.id===selected);
 async function submit(e:React.FormEvent){
   e.preventDefault();if(inFlight.current||disabled)return;
   if(!attempt.current){
    if(!chosen||!confirmed||scan.trim().toLowerCase()!==chosen.id.toLowerCase()||note.trim().length<12)return;
    attempt.current={key:crypto.randomUUID(),body:{rootId:chosen.id,productId:chosen.productId,expectedTransferId:chosen.expectedTransferId,inspectionEvidence:note.trim(),confirmed:true},ids:chosen.unitIds};
   }
   const a=attempt.current;inFlight.current=true;setBusy(true);setNotice('');setError('');
   try{
    const r=await fetch(url+'/open-quarantined-pack',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},body:JSON.stringify(a.body)});
    const d=await r.json();if(!r.ok){if(r.status>=400&&r.status<500&&r.status!==408&&r.status!==429){attempt.current=null;setUncertain(false);}throw Error(d.code??'Pack inspection failed');}
    if(!d.eventId||d.rootId!==a.body.rootId||d.locationId!==sourceId||d.stockChanged!==false||d.moneyPosted!==false||!Array.isArray(d.unitIds)||d.unitIds.length!==a.ids.length||new Set(d.unitIds).size!==a.ids.length||!a.ids.every(id=>d.unitIds.includes(id)))throw Error('Inspection receipt not verified. Retry identical request.');
    attempt.current=null;setUncertain(false);setScan('');setNote('');setConfirmed(false);await load();await onOpened();
    setNotice('প্যাক খুলে প্রতিটি সিরিয়াল কোয়ারেন্টাইনে রাখা হয়েছে। কোনো স্টক বা টাকা পরিবর্তন হয়নি।');
   }catch(err){setUncertain(!!attempt.current);setError((err as Error).message);}
   finally{setBusy(false);inFlight.current=false;}
 }
 if(!enabled&&!loading&&!error)return null;
 return <section aria-label="Quarantined sealed pack inspection"><h3>ক্ষতিগ্রস্ত প্যাক পরীক্ষা ও খোলা</h3>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {enabled&&<form onSubmit={submit}>
 <p>পুরো প্যাক স্ক্যান করে খুলুন। প্রতিটি পণ্য কোয়ারেন্টাইনেই থাকবে; ছাড় বা নিষ্পত্তি আলাদাভাবে করতে হবে।</p>
 <label>Pack ID<input value={scan} disabled={lock||loading} onChange={e=>{setScan(e.target.value);setConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(/^[0-9a-f-]{36}$/i.test(scan.trim()))void load(scan.trim());}}}/></label>
 <button type="button" disabled={lock||loading||!/^[0-9a-f-]{36}$/i.test(scan.trim())} onClick={()=>void load(scan.trim())}>Find pack</button>
 <button type="button" disabled={lock||loading} onClick={()=>void load()}>Refresh packs</button>
 <label>Quarantined pack<select value={selected} disabled={lock||loading} onChange={e=>{setSelected(e.target.value);setConfirmed(false);}}><option value="">নির্বাচন করুন</option>{packs.map(p=><option key={p.id} value={p.id}>{p.kind} · {p.unitIds.length} PCS · {p.id}</option>)}</select></label>
 <label>Inspection evidence<textarea value={note} minLength={12} maxLength={400} disabled={lock} required onChange={e=>setNote(e.target.value)}/></label>
 <label><input type="checkbox" checked={confirmed} disabled={lock} onChange={e=>setConfirmed(e.target.checked)}/>পুরো প্যাক ও প্রতিটি পণ্য সরাসরি পরীক্ষা করেছি</label>
 <button type="submit" disabled={busy||disabled||(!uncertain&&(loading||!chosen||!confirmed||scan.trim().toLowerCase()!==chosen.id.toLowerCase()||note.trim().length<12))}>{uncertain?'Retry same pack inspection':'Confirm quarantine unpack'}</button>
 </form>}</section>;
}
