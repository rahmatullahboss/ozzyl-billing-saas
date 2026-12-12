import React,{useState,useRef,useEffect} from 'react';
type Draft={brandName:string;genericName:string;strength:string;dosageForm:string;manufacturer:string;packSize:string;registrationNo:string;mrp:string;priceBasis:'PACK'|'UNIT';evidenceKind:'PACKAGE_LABEL'|'MANUFACTURER'|'AUTHORIZED_SUPPLIER';evidenceReference:string};
export type RevisionSeed={id:string;revisionNo:number;brandName:string;genericName:string;strength:string;dosageForm:string;manufacturer:string;packSize:string;registrationNo:string|null;mrpMinor:string|null;priceBasis:'PACK'|'UNIT'|null;evidenceKind:Draft['evidenceKind'];evidenceReference:string};
export function ShopMedicineEvidenceForm({shopId,query,bn,onSaved,revision}:{shopId:string;query:string;bn:boolean;onSaved:(brand:string,replayed:boolean)=>void;revision?:RevisionSeed}){
 const [reason,setReason]=useState('');
 const [draft,setDraft]=useState<Draft>(revision?{
  brandName:revision.brandName,genericName:revision.genericName,strength:revision.strength,dosageForm:revision.dosageForm,
  manufacturer:revision.manufacturer,packSize:revision.packSize,registrationNo:revision.registrationNo??'',
  mrp:revision.mrpMinor===null?'':(BigInt(revision.mrpMinor)/100n).toString()+'.'+(BigInt(revision.mrpMinor)%100n).toString().padStart(2,'0'),
  priceBasis:revision.priceBasis??'PACK',evidenceKind:revision.evidenceKind,evidenceReference:revision.evidenceReference
 }:{brandName:query,genericName:'',strength:'',dosageForm:'',manufacturer:'',packSize:'',registrationNo:'',mrp:'',priceBasis:'PACK',evidenceKind:'PACKAGE_LABEL',evidenceReference:''});
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const inFlight=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 function field<K extends keyof Draft>(key:K,value:Draft[K]){setDraft(d=>({...d,[key]:value}));}
 const fields:[keyof Pick<Draft,'brandName'|'genericName'|'strength'|'dosageForm'|'manufacturer'|'packSize'|'registrationNo'|'evidenceReference'>,string,string,number][]=[
 ['brandName','ব্র্যান্ড নাম','Brand name',160],['genericName','জেনেরিক নাম','Generic name',160],
 ['strength','মাত্রা / Strength','Strength',120],['dosageForm','ডোজ ফর্ম','Dosage form',120],
 ['manufacturer','প্রস্তুতকারক','Manufacturer',160],['packSize','প্যাকের আকার','Pack size',160],
 ['registrationNo','DAR নম্বর (জানা থাকলে)','DAR number (if known)',160],
 ['evidenceReference','প্রমাণ নম্বর (বারকোড/প্যাক/নথি)','Evidence reference (barcode/package/document)',200]
 ];
 async function save(event:React.FormEvent){
  event.preventDefault();if(inFlight.current||!confirmed)return;
  setError('');
  const mrp=draft.mrp.trim();let minor:string|null=null;
  if(mrp){if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(mrp)){setError(bn?'সঠিক টাকা লিখুন (সর্বোচ্চ ২ দশমিক)।':'Enter valid taka, up to two decimals.');return;}
   const [whole,fraction='']=mrp.split('.');const n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
   if(n<=0n||n>10000000000n){setError(bn?'মূল্য সীমার বাইরে।':'Price out of range.');return;}minor=n.toString();}
  inFlight.current=true;setBusy(true);
  try{
   const {mrp:discard,priceBasis,registrationNo,...rest}=draft;
   const evidence={registrationNo:registrationNo.trim()||null,mrpMinor:minor,priceBasis:minor===null?null:priceBasis,
    evidenceKind:draft.evidenceKind,evidenceReference:draft.evidenceReference,independentPrimaryEvidence:true};
   const payload=revision?{...evidence,expectedRevision:revision.revisionNo,reason}:{...rest,...evidence};
   const response=await fetch('/api/shops/'+shopId+'/pharmacy/medicine-evidence'+(revision?'/'+revision.id+'/revisions':''),{
    method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    body:JSON.stringify(payload)
   });
   const result=await response.json();
   if(!response.ok)throw Error(result.code==='MEDICINE_REVISION_STALE'?(bn?'রেফারেন্স বদলে গেছে। সার্চ রিফ্রেশ করে আবার যাচাই করুন।':'Reference changed. Refresh the search and review again.'):result.code==='MEDICINE_EVIDENCE_CONFLICT'?(bn?'একই ওষুধের আলাদা প্রমাণ আগে সংরক্ষিত আছে। পুরোনো তথ্য পরিবর্তন হয়নি।':'Different evidence already exists for this identity. Nothing was overwritten.'):(result.message||(bn?'সংরক্ষণ ব্যর্থ।':'Unable to save.')));
   if(result.ownerAttested!==true||result.globalPublished!==false||result.saleAllowed!==false||typeof result.id!=='string')throw Error(bn?'সংরক্ষণের নিশ্চয়তা পাওয়া যায়নি।':'Save was not confirmed.');
   if(revision&&result.revisionNo!==revision.revisionNo+1)throw Error(bn?'সংশোধনের নিশ্চয়তা পাওয়া যায়নি।':'Revision was not confirmed.');
   const canonicalName=revision?(revision.brandName.length>=2?revision.brandName:revision.genericName):typeof result.brandName==='string'&&result.brandName.length>=2?result.brandName:result.genericName;
   if(typeof canonicalName!=='string'||canonicalName.length<2)throw Error(bn?'সংরক্ষিত পরিচয় নিশ্চিত হয়নি।':'Saved identity was not confirmed.');
   if(active.current)onSaved(canonicalName,result.replayed===true);
  }catch(e){if(active.current)setError((e as Error).message);}
  finally{inFlight.current=false;if(active.current)setBusy(false);}
 }
 return <form className="ozzyl-medicine-evidence-form" onSubmit={save}>
  <h3>{revision?(bn?'মূল্য ও প্রমাণ সংশোধন':'Revise price and evidence'):(bn?'নিজস্ব যাচাইকৃত তথ্য যোগ করুন':'Record primary medicine evidence')}</h3>
  <small>{bn?'প্যাকেট, প্রস্তুতকারক বা অনুমোদিত সরবরাহকারীর নিজস্ব প্রমাণ থেকে একটি ওষুধ যোগ করুন। অন্য ওয়েবসাইটের তথ্য কপি নয়; রোগীর তথ্য লিখবেন না।':'Record one medicine using firsthand package, manufacturer or authorized supplier evidence. Do not copy website records or enter patient information.'}</small>
  <fieldset disabled={busy}>
   {fields.map(([key,bangla,english,max])=><label key={key}>{bn?bangla:english}<input value={draft[key]} maxLength={max} minLength={key==='evidenceReference'?4:undefined} required={key!=='registrationNo'} readOnly={!!revision&&key!=='registrationNo'&&key!=='evidenceReference'} onChange={e=>field(key,e.target.value)}/></label>)}
   <label>{bn?'বর্তমান মুদ্রিত MRP (৳, জানা থাকলে)':'Printed MRP (BDT, if known)'}<input inputMode="decimal" value={draft.mrp} onChange={e=>field('mrp',e.target.value)} maxLength={12}/></label>
   {draft.mrp.trim()&&<label>{bn?'মূল্যের ভিত্তি':'Price basis'}<select value={draft.priceBasis} onChange={e=>field('priceBasis',e.target.value==='UNIT'?'UNIT':'PACK')}><option value="PACK">{bn?'পুরো প্যাক':'Entire pack'}</option><option value="UNIT">{bn?'প্রতি ইউনিট':'Per unit'}</option></select></label>}
   <label>{bn?'প্রাথমিক উৎস':'Primary evidence source'}<select value={draft.evidenceKind} onChange={e=>field('evidenceKind',e.target.value as Draft['evidenceKind'])}><option value="PACKAGE_LABEL">{bn?'ওষুধের আসল প্যাকেট':'Physical package label'}</option><option value="MANUFACTURER">{bn?'প্রস্তুতকারকের সরাসরি তথ্য':'Direct manufacturer evidence'}</option><option value="AUTHORIZED_SUPPLIER">{bn?'অনুমোদিত সরবরাহকারীর প্রমাণ':'Authorized supplier evidence'}</option></select></label>
   {revision&&<label>{bn?'সংশোধনের কারণ':'Reason for revision'}<input value={reason} onChange={e=>setReason(e.target.value)} minLength={4} maxLength={200} required/></label>}
   <label className="ozzyl-medicine-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} required/>{bn?'আমি প্রাথমিক উৎস মিলিয়ে দেখেছি; এই তথ্য স্বাধীনভাবে সংগৃহীত/ব্যবহারের অনুমতি আছে।':'I checked the primary evidence and have the right to use these independently obtained facts.'}</label>
  </fieldset>
  {error&&<p role="alert">{error}</p>}
  <button type="submit" className="primary" disabled={!confirmed||busy}>{busy?(bn?'সংরক্ষণ হচ্ছে…':'Saving…'):(revision?(bn?'সংশোধন সংরক্ষণ':'Save revision'):(bn?'নিজস্ব রেফারেন্স সংরক্ষণ':'Save shop reference'))}</button>
  <small>{bn?'শুধু এই দোকানের রেফারেন্স। বিক্রি, DGDA অনুমোদন বা shared master-এ প্রকাশ নয়।':'Private reference for this shop only. Not a sale, DGDA approval or global catalog publication.'}</small>
 </form>;
}
