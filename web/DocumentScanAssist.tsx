import React,{useEffect,useRef,useState} from 'react';
import {extractDocumentCandidates,type DocumentDraftFields} from './document-ai-fields.js';

/**
 * Reusable, opt-in form helper. Neither choosing a photo nor receiving an OCR
 * response writes a business record. The operator must review and Apply.
 */
export type DocumentField={key:string;label:string};
export function DocumentScanAssist({shopId,fields,onApply,disabled=false,compact=false}:{
  shopId:string;fields:readonly DocumentField[];
  onApply:(draft:DocumentDraftFields)=>void;disabled?:boolean;compact?:boolean;
}){
 const [selected,setSelected]=useState<File|null>(null);
 const [expanded,setExpanded]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [status,setStatus]=useState('');
 const [text,setText]=useState('');
 const [draft,setDraft]=useState<DocumentDraftFields>({});
 const [ready,setReady]=useState(false);
 const [readyShop,setReadyShop]=useState<string|null>(null);
 const active=useRef<AbortController|null>(null);
 // Bind results and in-flight OCR work to the original shop. A shop switch
 // must never make an earlier operator's private document available.
 const currentShop=useRef(shopId);
 currentShop.current=shopId;
 useEffect(()=>{
   active.current?.abort();active.current=null;
   setSelected(null);setExpanded(false);setBusy(false);setReady(false);
   setReadyShop(null);setDraft({});setText('');setError('');setStatus('');
 },[shopId]);
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);

 async function scan(){
   if(!selected||busy||disabled)return;
   active.current?.abort();
   const controller=new AbortController();
   const requestShop=shopId;
   active.current=controller;
   setBusy(true);setReady(false);setReadyShop(null);setError('');
   try{
     setStatus('ছবি প্রস্তুত হচ্ছে…');
     const image=await compressForOcr(selected,controller.signal);
     if(controller.signal.aborted||currentShop.current!==requestShop)return;
     setStatus('OCR-এ ছবি পাঠানো হচ্ছে…');
     const started=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/document-ai/jobs',{
       method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},
       signal:controller.signal,body:JSON.stringify({imageDataUrl:image}),
     });
     const job=await started.json().catch(()=>({})) as {version?:number;status?:string;jobId?:string;message?:string};
     if(controller.signal.aborted||currentShop.current!==requestShop)return;
     if(!started.ok)throw new Error(job.message||'OCR এখন পাওয়া যাচ্ছে না।');
     if(job.version!==1||job.status!=='processing'||!job.jobId||!/^[A-Za-z0-9_-]{24,64}$/.test(job.jobId))throw new Error('OCR job সঠিক নয়।');
     const deadline=Date.now()+12*60*1000;
     for(;;){
       if(controller.signal.aborted||currentShop.current!==requestShop)return;
       if(Date.now()>deadline)throw new Error('OCR সময়সীমা পেরিয়েছে। আবার চেষ্টা করুন।');
       setStatus('ছবির লেখা পড়া হচ্ছে; CPU-তে কিছুটা সময় লাগতে পারে…');
       await delay(4000,controller.signal);
       const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/document-ai/jobs/'+encodeURIComponent(job.jobId),{
         method:'GET',credentials:'same-origin',
         headers:{'x-ozzyl-client':'1'},signal:controller.signal,
       });
       const next=await response.json().catch(()=>({})) as {
         version?:number;status?:string;text?:string;reviewRequired?:boolean;authoritative?:boolean;
         suggestions?:DocumentDraftFields;
       };
       if(controller.signal.aborted||currentShop.current!==requestShop)return;
       if(response.status===202 && next.version===1&&next.status==='processing')continue;
       if(!response.ok)throw new Error('OCR ফল পাওয়া যায়নি।');
       if(next.version!==1||next.status!=='ready'||next.reviewRequired!==true||
          next.authoritative!==false||typeof next.text!=='string'||!next.suggestions||
          typeof next.suggestions!=='object'||Array.isArray(next.suggestions))
         throw new Error('OCR ফল যাচাই করা যায়নি।');
       setText(next.text);
       setDraft(extractDocumentCandidates(next.text,next.suggestions,fields.map(f=>f.key)));
       setReadyShop(requestShop);
       setReady(true);setStatus('OCR সম্পন্ন। নিচের তথ্য মিলিয়ে তারপর Apply করুন।');
       break;
     }
   }catch(e){
     if(!controller.signal.aborted&&currentShop.current===requestShop&&active.current===controller){
       setError(e instanceof Error?e.message:'OCR ব্যর্থ হয়েছে।');setStatus('');
     }
   }finally{
     if(active.current===controller){active.current=null;setBusy(false);}
   }
 }
 function apply(){
   if(!ready||readyShop!==shopId||busy||disabled)return;
   const allowed=new Set(fields.map(f=>f.key));
   const reviewed=Object.fromEntries(Object.entries(draft).filter(([key,value])=>allowed.has(key)&&typeof value==='string'&&value.trim()));
   if(!Object.keys(reviewed).length){setError('কমপক্ষে একটি ফিল্ড যাচাই করে লিখুন।');return;}
   onApply(reviewed);
   setStatus('তথ্য ফর্মে বসানো হয়েছে। মূল ফর্ম সেভের আগে আবার যাচাই করুন।');
 }
 return <div className={'document-scan-assist'+(compact?' document-scan-assist-compact':'')} style={compact ? {margin:'4px 0 0',border:0,borderTop:'1px solid var(--color-border,#d7dbe3)',borderRadius:0,padding:'6px 0 0'} : {margin:'12px 0',border:'1px solid var(--color-border,#d7dbe3)',borderRadius:10,padding:12}}>
   <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}
     disabled={disabled} className="btn-secondary" style={compact?{minHeight:32,padding:"4px 8px",fontSize:11,maxWidth:"100%",whiteSpace:"normal",textAlign:"left"}:{minHeight:44}}>
      ছবি স্ক্যান করে ফর্ম পূরণ (PaddleOCR)
   </button>
   {expanded&&<div style={{display:'grid',gap:10,marginTop:12}}>
     <label>চেক / রসিদ / ইনভয়েস / ফর্মের ছবি
       <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
         aria-label="OCR document photo" disabled={busy||disabled}
         onChange={e=>{
           active.current?.abort();active.current=null;setBusy(false);
           setSelected(e.target.files?.[0]??null);
           setReady(false);setReadyShop(null);setDraft({});setText('');setError('');setStatus('');
         }}/>
     </label>
     <button type="button" className="btn-secondary" disabled={!selected||busy||disabled}
       onClick={()=>{void scan();}}>
       {busy?'পড়া হচ্ছে…':'ছবি থেকে তথ্য পড়ুন'}
     </button>
     {status&&<p role="status">{status}</p>}
     {error&&<p role="alert" style={{color:'var(--color-danger,#b91c1c)'}}>{error}</p>}
     {ready&&readyShop===shopId&&<>
       <p>OCR-এর তথ্য শুধু প্রস্তাবনা। টাকা, নাম, পরিমাণ ও নম্বর অবশ্যই মূল কাগজের সঙ্গে মিলিয়ে নিন।</p>
       {fields.map(field=><label key={field.key}>{field.label}
         <input value={draft[field.key]??''} maxLength={160}
           aria-label={'OCR '+field.label}
           onChange={e=>setDraft(d=>({...d,[field.key]:e.target.value}))}/>
       </label>)}
       <label>ছবি থেকে পড়া সম্পূর্ণ লেখা (যাচাই ও কপি করার জন্য)
         <textarea value={text} readOnly rows={5} style={{width:'100%'}} aria-label="OCR extracted text"/>
       </label>
       <button type="button" className="btn-primary" onClick={apply} disabled={disabled}>
         যাচাই করা তথ্য ফর্মে বসান
       </button>
     </>}
   </div>}
 </div>;
}

function delay(ms:number,signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
   if(signal.aborted){reject(new Error('স্ক্যান বাতিল হয়েছে।'));return;}
   const timer=window.setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
   const cancel=()=>{window.clearTimeout(timer);reject(new Error('স্ক্যান বাতিল হয়েছে।'));};
   signal.addEventListener('abort',cancel,{once:true});
 });
}

async function compressForOcr(file:File,signal:AbortSignal):Promise<string>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024||!file.size)
   throw new Error('JPEG, PNG বা WebP ছবি দিন (সর্বোচ্চ ৮ MB)।');
 if(signal.aborted)throw new Error('স্ক্যান বাতিল হয়েছে।');
 const url=URL.createObjectURL(file);
 try{
   const image=new Image();
   await new Promise<void>((resolve,reject)=>{
     image.onload=()=>resolve();
     image.onerror=()=>reject(new Error('ছবি খোলা যায়নি।'));
     image.src=url;
   });
   if(!image.naturalWidth||!image.naturalHeight||
      image.naturalWidth*image.naturalHeight>18_000_000)throw new Error('ছবি অনেক বড়।');
   const canvas=document.createElement('canvas');
   const ctx=canvas.getContext('2d');
   if(!ctx)throw new Error('এই ব্রাউজারে ছবি রূপান্তর সমর্থিত নয়।');
   let scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
   for(let attempt=0;attempt<5;attempt++){
     canvas.width=Math.max(60,Math.round(image.naturalWidth*scale));
     canvas.height=Math.max(60,Math.round(image.naturalHeight*scale));
     ctx.drawImage(image,0,0,canvas.width,canvas.height);
     const data=canvas.toDataURL('image/webp',0.82);
     if(data.startsWith('data:image/webp;base64,')&&data.length<=1_490_000)return data;
     scale*=0.75;
   }
   throw new Error('ছবি সংকুচিত করা যায়নি। ছোট ছবি দিন।');
 }finally{URL.revokeObjectURL(url);}
}
