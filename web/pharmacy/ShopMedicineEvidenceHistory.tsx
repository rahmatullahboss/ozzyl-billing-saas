import React,{useState,useRef,useEffect} from 'react';
type EvidenceVersion={revision_no:number;registration_no:string|null;mrp_minor:string|null;price_basis:'PACK'|'UNIT'|null;evidence_kind:string;evidence_reference:string;recorded_at:string;reason:string|null};
export function ShopMedicineEvidenceHistory({shopId,evidenceId,bn}:{shopId:string;evidenceId:string;bn:boolean}){
 const [data,setData]=useState<{original:EvidenceVersion;revisions:EvidenceVersion[]}|null>(null);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function load(){
  controller.current?.abort();const request=new AbortController();controller.current=request;setBusy(true);setError('');
  try{
   const response=await fetch('/api/shops/'+shopId+'/pharmacy/medicine-evidence/'+evidenceId+'/revisions',{credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:request.signal});
   const body=await response.json();if(!response.ok||!body.original||!Array.isArray(body.revisions))throw Error(body.message||(bn?'ইতিহাস পাওয়া যায়নি।':'Unable to load history.'));
   if(!request.signal.aborted)setData(body);
  }catch(e){if(!request.signal.aborted)setError((e as Error).message);}
  finally{if(!request.signal.aborted)setBusy(false);}
 }
 function price(v:string|null){if(v===null||!/^\d+$/.test(v))return '—';const n=BigInt(v);return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');}
 return <details onToggle={e=>{if(e.currentTarget.open&&!data&&!busy)void load();}}>
  <summary>{bn?'সংশোধনের ইতিহাস':'Revision history'}</summary>
  {busy&&<small role="status">{bn?'লোড হচ্ছে…':'Loading…'}</small>}
  {error&&<><small role="alert">{error}</small><button type="button" className="secondary" onClick={()=>void load()}>{bn?'আবার চেষ্টা':'Retry'}</button></>}
  {data&&<div className="ozzyl-medicine-history">
   <small>{bn?'সাম্প্রতিক ২০টি সংশোধন ও মূল রেকর্ড':'Latest 20 revisions and original record'}</small>
   {[...data.revisions,data.original].map(v=><div key={v.revision_no} className="ozzyl-medicine-main">
    <strong>{v.revision_no===0?(bn?'মূল রেকর্ড':'Original record'):(bn?'সংশোধন ':'Revision ')+v.revision_no} · {price(v.mrp_minor)} {v.price_basis==='PACK'?(bn?'প্যাক':'Pack'):v.price_basis==='UNIT'?(bn?'ইউনিট':'Unit'):''}</strong>
    <small>{new Date(v.recorded_at).toLocaleString(bn?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka'})} · {v.evidence_reference}</small>
    {v.registration_no&&<small>DAR: {v.registration_no}</small>}{v.reason&&<small>{bn?'কারণ':'Reason'}: {v.reason}</small>}
   </div>)}
  </div>}
 </details>;
}
