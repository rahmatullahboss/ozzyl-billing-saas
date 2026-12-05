import React,{useEffect,useRef,useState} from 'react';
import type {OpeningDraftLine} from '../../shared/gl-opening-draft.js';

type Draft={openingDate:string;fiscalPolicyRevision:string;revision:string;lines:OpeningDraftLine[]};
type Fingerprint={id:string;draftRevision:string;openingDate:string;fiscalRevision:string;
 lineIndex:number;line:OpeningDraftLine;sha256:string;byteSize:string;mimeType:string;recordedBy:string;recordedAt:string;originalStored?:boolean};
type Input={id:string;draftRevision:string;lineIndex:number;sha256:string;byteSize:number;mimeType:string};
type Reply={mode:string;originalFileStored:boolean;serverHashVerified:boolean;evidenceVerified:boolean;
 canImportOpeningBalances:boolean;canPostJournal:boolean;draftRevision?:string;events?:Fingerprint[];nextOffset?:number|null;event?:Fingerprint};
const allowed=new Set(['application/pdf','image/png','image/jpeg','text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
const maxBytes=10*1024*1024;
function boundary(r:Reply){
  return r.mode==='OPENING_DOCUMENT_FINGERPRINT_ONLY'&&r.originalFileStored===false&&
    r.serverHashVerified===false&&r.evidenceVerified===false&&
    r.canImportOpeningBalances===false&&r.canPostJournal===false;
}
function sameLine(a:OpeningDraftLine,b:OpeningDraftLine){
  return a.source===b.source&&a.accountId===b.accountId&&a.accountRevision===b.accountRevision&&
    a.evidenceRef===b.evidenceRef&&a.amountMinor===b.amountMinor&&a.side===b.side;
}
export function GLOpeningDocumentFingerprint({shopId,draft}:{shopId:string;draft:Draft}){
  const [revision,setRevision]=useState(draft.revision);
  const [lineIndex,setLineIndex]=useState(0);
  const [file,setFile]=useState<File|null>(null);
  const fileInputRef=useRef<HTMLInputElement|null>(null);
  const [events,setEvents]=useState<Fingerprint[]>([]);
  const [nextOffset,setNextOffset]=useState<number|null>(null);
  const [attempt,setAttempt]=useState<Input|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [localComparison,setLocalComparison]=useState<{eventId:string;match:boolean}|null>(null);
  const url='/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/document-fingerprints';
  async function load(offset=0,signal?:AbortSignal){
    const res=await fetch(url+'?revision='+encodeURIComponent(revision)+'&offset='+offset,{
      credentials:'same-origin',cache:'no-store',signal,headers:{'x-ozzyl-client':'1'}});
    if(!res.ok)throw Error('Fingerprint history পাওয়া যায়নি (HTTP '+res.status+')');
    const data=await res.json() as Reply;
    if(!boundary(data)||data.draftRevision!==revision||!Array.isArray(data.events)||
      data.events.some(e=>e.draftRevision!==revision))throw Error('History proof পাওয়া যায়নি');
    if(signal?.aborted)return;
    setEvents(old=>offset===0?data.events!:[...old,...data.events!]);setNextOffset(data.nextOffset??null);
  }
  useEffect(()=>{
    const ctrl=new AbortController();
    setBusy(true);setMessage('');setEvents([]);setNextOffset(null);setLocalComparison(null);
    void load(0,ctrl.signal).catch(e=>{if(!ctrl.signal.aborted)setMessage((e as Error).message)})
      .finally(()=>{if(!ctrl.signal.aborted)setBusy(false)});
    return()=>ctrl.abort();
  },[shopId,revision]);
  async function matchLocal(event:Fingerprint){
    if(busy||!file)return;
    setBusy(true);setLocalComparison(null);setMessage('');
    try{
      if(!allowed.has(file.type)||file.size<1||file.size>maxBytes)
        throw Error('যাচাইয়ের ফাইলের ধরন/আকার সীমার বাইরে।');
      if(!globalThis.crypto?.subtle)throw Error('নিরাপদ SHA-256 গণনা পাওয়া যায়নি।');
      const bytes=await file.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
        b=>b.toString(16).padStart(2,'0')).join('');
      setLocalComparison({eventId:event.id,
        match:digest===event.sha256&&String(file.size)===event.byteSize&&file.type===event.mimeType});
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function uploadOriginal(event:Fingerprint){
    if(busy||!file||event.originalStored)return;
    setBusy(true);setMessage('');
    try{
      if(file.size<1||file.size>maxBytes||!allowed.has(file.type)||
        String(file.size)!==event.byteSize||file.type!==event.mimeType)
        throw Error('ফাইলের ধরন বা আকার পুরোনো fingerprint-এর সঙ্গে মেলেনি।');
      const bytes=await file.arrayBuffer();
      const local=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
        b=>b.toString(16).padStart(2,'0')).join('');
      if(local!==event.sha256)throw Error('SHA-256 মেলেনি; মূল ফাইল সংরক্ষণ করা হয়নি।');
      const res=await fetch(url+'/'+event.id+'/file',{method:'PUT',credentials:'same-origin',
        headers:{'content-type':file.type,'x-ozzyl-client':'1'},body:bytes});
      if(!res.ok)throw Error(res.status===409?'Fingerprint-এর সঙ্গে ফাইল মেলেনি।':
        'মূল দলিল সংরক্ষণের রিসিপ্ট পাওয়া যায়নি (HTTP '+res.status+'); একই ফাইল দিয়ে পুনরায় চেষ্টা করুন।');
      const data=await res.json();
      if(data.mode!=='OPENING_DOCUMENT_CUSTODY_ONLY'||data.originalFileStored!==true||
        data.serverHashVerified!==true||data.evidenceVerified!==false||
        data.independentSourceVerified!==false||data.canPostJournal!==false||
        data.canImportOpeningBalances!==false||data.event?.id!==event.id||
        data.event?.sha256!==event.sha256||data.event?.byteSize!==event.byteSize||
        data.event?.mimeType!==event.mimeType)
        throw Error('মূল দলিলের server receipt-এর সঠিক প্রমাণ নেই; একই ফাইল দিয়ে পুনরায় চেষ্টা করুন।');
      setEvents(old=>old.map(e=>e.id===event.id?{...e,originalStored:true}:e));
      setMessage('মূল দলিলের bytes সার্ভারে সংরক্ষিত; server SHA-256 মিলেছে। বাহ্যিক সত্যতা যাচাই হয়নি।');
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function downloadOriginal(event:Fingerprint){
    if(busy||!event.originalStored)return;
    setBusy(true);setMessage('');
    try{
      const res=await fetch(url+'/'+event.id+'/file',{credentials:'same-origin',cache:'no-store',
        headers:{'x-ozzyl-client':'1'}});
      if(!res.ok)throw Error('মূল দলিল পাওয়া যায়নি (HTTP '+res.status+')');
      const bytes=await res.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
        b=>b.toString(16).padStart(2,'0')).join('');
      if(digest!==event.sha256||String(bytes.byteLength)!==event.byteSize||
        res.headers.get('content-type')?.split(';')[0]!==event.mimeType)
        throw Error('ডাউনলোডের অখণ্ডতা নিশ্চিত হয়নি; ফাইল ব্যবহার করবেন না।');
      const extension=event.mimeType==='application/pdf'?'pdf':event.mimeType==='image/jpeg'?'jpg':
        event.mimeType==='image/png'?'png':event.mimeType==='text/csv'?'csv':'xlsx';
      const href=URL.createObjectURL(new Blob([bytes],{type:event.mimeType}));
      try{
        const anchor=document.createElement('a');
        anchor.href=href;anchor.download='opening-document-'+event.id+'.'+extension;
        document.body.append(anchor);anchor.click();anchor.remove();
      }finally{setTimeout(()=>URL.revokeObjectURL(href),1000);}
      setMessage('ডাউনলোডের SHA-256 মিলেছে; এটি বাহ্যিক দলিলের সত্যতা যাচাই নয়।');
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function submit(){
    if(busy||revision!==draft.revision||!draft.lines[lineIndex]||!file)return;
    setBusy(true);setMessage('');
    try{
      let input=attempt;
      if(!input){
        if(!allowed.has(file.type)||file.size<1||file.size>maxBytes)
          throw Error('শুধু PDF, PNG, JPEG, CSV অথবা XLSX (১ বাইট–১০ MB) সমর্থিত।');
        if(!globalThis.crypto?.subtle)throw Error('নিরাপদ SHA-256 গণনা এই ব্রাউজারে পাওয়া যায়নি।');
        // File bytes never leave the device. The API accepts only client-asserted
        // digest, media type and length, not a financial document upload.
        const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const sha256=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
        input={id:crypto.randomUUID(),draftRevision:draft.revision,lineIndex,sha256,byteSize:file.size,mimeType:file.type};
        setAttempt(input);
      }
      const res=await fetch(url,{method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(input)});
      if(!res.ok)throw Error(res.status===409?'Draft revision/Account পরিবর্তিত হয়েছে অথবা একই ID অন্য প্রমাণে ব্যবহৃত হয়েছে।':
        'Fingerprint সংরক্ষণ নিশ্চিত নয় (HTTP '+res.status+')');
      const data=await res.json() as Reply;
      const e=data.event;
      if(!boundary(data)||!e||e.id!==input.id||e.draftRevision!==draft.revision||
        e.openingDate!==draft.openingDate||e.fiscalRevision!==draft.fiscalPolicyRevision||
        e.lineIndex!==input.lineIndex||e.sha256!==input.sha256||e.byteSize!==String(input.byteSize)||
        e.mimeType!==input.mimeType||!e.recordedBy||!e.recordedAt||
        !sameLine(e.line,draft.lines[input.lineIndex]))
        throw Error('Fingerprint receipt-এর নির্ভুল server proof পাওয়া যায়নি; একই ID দিয়ে পুনরায় চেষ্টা করুন।');
      setAttempt(null);setFile(null);if(fileInputRef.current)fileInputRef.current.value='';
      setMessage('শুধু file fingerprint সংরক্ষিত; মূল দলিল আপনার কাছেই আছে। Server file যাচাই করেনি।');
      try{await load();}catch{setMessage('Receipt সংরক্ষিত; history আবার লোড করুন।');}
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function refresh(offset=0){
    setBusy(true);setMessage('');
    try{await load(offset);}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="g17-note" aria-label="External opening document fingerprints">
    <h4>বাহ্যিক দলিল — Fingerprint ও মূল কপি</h4>
    <p>প্রথমে fingerprint সংরক্ষণ করুন। পরে একই ফাইলের মূল কপি নিরাপদে সার্ভারে রাখা বা ডাউনলোড করা যাবে।
      মূল কপি আলাদা ফাইল হিসেবেও রাখুন; ডেটাবেস ব্যাকআপ ছাড়া আলাদা storage নেই।
      Server hash মিললেও ব্যাংক/সরবরাহকারী তথ্য স্বাধীনভাবে যাচাই হয়েছে বা Opening Balance অনুমোদিত হয়েছে—এমন নয়।</p>
    <label>History revision<input type="number" min="1" max={draft.revision} value={revision}
      disabled={busy||!!attempt} onChange={e=>setRevision(e.target.value)}/></label>
    {revision===draft.revision&&<fieldset disabled={busy||!!attempt}>
      <legend>Saved draft revision {draft.revision}</legend>
      <label>প্রমাণের লাইন<select aria-label="Fingerprint line" value={lineIndex} onChange={e=>{
        setLineIndex(Number(e.target.value));setFile(null);setAttempt(null);
      }}>
        {draft.lines.map((l,i)=><option value={i} key={i}>{l.source} — {l.evidenceRef}</option>)}
      </select></label>
      <label>নিজের ডিভাইসের ফাইল (১০ MB পর্যন্ত)
        <input ref={fileInputRef} aria-label="Choose local evidence document" type="file"
          accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx" onChange={e=>{
            setFile(e.target.files?.[0]??null);setAttempt(null);setMessage('');setLocalComparison(null);
          }}/>
      </label>
    </fieldset>}
    {revision===draft.revision&&<button type="button" className="secondary"
      disabled={busy||(!file&&!attempt)} onClick={()=>void submit()}>
      {attempt?'একই Fingerprint পুনরায় চেষ্টা করুন':'Fingerprint সংরক্ষণ করুন'}
    </button>}
    {attempt&&<button type="button" className="secondary" disabled={busy} onClick={()=>setAttempt(null)}>
      নতুন Fingerprint প্রস্তুত করুন
    </button>}
    <button type="button" className="secondary" disabled={busy||!revision}
      onClick={()=>void refresh()}>Fingerprint history লোড করুন</button>
    {message&&<p aria-live="polite">{message}</p>}
    {events.map(e=><div key={e.id}>
      <strong>{e.line.source} — {e.line.evidenceRef}</strong>
      <p>SHA-256: <code>{e.sha256}</code></p>
      <small>{e.mimeType} · {e.byteSize} bytes · Rev {e.draftRevision} · {e.recordedAt}</small>
      <p>মূল কপি: {e.originalStored?'SERVER STORED · SHA-256 CHECKED':'NOT STORED'}</p>
      <button type="button" className="secondary" disabled={busy||!file}
        onClick={()=>void matchLocal(e)}>নিজের ফাইলের Hash মিলিয়ে দেখুন</button>
      {!e.originalStored&&<button type="button" className="secondary" disabled={busy||!file}
        onClick={()=>void uploadOriginal(e)}>নির্বাচিত মূল ফাইল সংরক্ষণ করুন</button>}
      {e.originalStored&&<button type="button" className="secondary" disabled={busy}
        onClick={()=>void downloadOriginal(e)}>সংরক্ষিত মূল ফাইল ডাউনলোড</button>}
      {localComparison?.eventId===e.id&&<p>{localComparison.match?
        'LOCAL MATCH: নির্বাচিত ফাইলের SHA-256, ধরন ও আকার আগের রেফারেন্সের সঙ্গে মিলে গেছে। এটি সার্ভার যাচাই নয়।':
        'LOCAL MISMATCH: নির্বাচিত ফাইল আগের রেফারেন্সের সঙ্গে মেলেনি।'}</p>}
    </div>)}
    {nextOffset!==null&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>void refresh(nextOffset)}>আরও History</button>}
    <p>Stored file SHA-256: CHECKED · Independent bank/source verification: NO · Evidence approval: NO · Journal posting: OFF</p>
  </section>;
}
