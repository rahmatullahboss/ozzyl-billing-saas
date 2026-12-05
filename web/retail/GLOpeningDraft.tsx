import React,{useEffect,useRef,useState} from 'react';
import {GLOpeningDocumentFingerprint} from './GLOpeningDocumentFingerprint.js';
import {GLOpeningEvidenceAudit} from './GLOpeningEvidenceAudit.js';
import {GLOpeningOwnerSource} from './GLOpeningOwnerSource.js';
import {GLOpeningEvidenceReadiness} from './GLOpeningEvidenceReadiness.js';
import {GLOpeningStartGuide} from './GLOpeningStartGuide.js';
import {openingSetupGuide} from '../../shared/gl-opening-setup-guide.js';
import {fiscalPeriodPreview} from '../../shared/gl-fiscal-calendar-preview.js';
import {checkOpeningDraft,openingAccountCandidates,openingSourceKinds,openingSources,parseOpeningTaka,
  type OpeningAccount,type OpeningDraftLine,type OpeningSource} from '../../shared/gl-opening-draft.js';
import {formatVerifiedMinorBangla} from '../../shared/gl-opening-evidence.js';
import type {compareOpeningSources} from '../../shared/gl-opening-source-comparison.js';
type Comparison=ReturnType<typeof compareOpeningSources>;

const labels:Record<OpeningSource,string>={
  RECEIVABLE_POS:'POS গ্রাহক বকেয়া',RECEIVABLE_LEGACY:'পুরোনো গ্রাহক বকেয়া',CASH:'নগদ',
  BANK:'ব্যাংক',MOBILE:'মোবাইল ব্যাংকিং',INVENTORY:'স্টক মূল্য',SUPPLIER_PAYABLE:'সরবরাহকারীর বকেয়া',
  TAX_LIABILITY:'VAT/Tax দায়',OTHER_LIABILITY:'অন্যান্য দায়',EQUITY:'মূলধন'
};
type Row=OpeningDraftLine&{key:number;taka:string};
function blank(source:OpeningSource,key:number):Row{
  return {key,source,accountId:'',accountRevision:'',evidenceRef:'',amountMinor:'',
    taka:'',side:openingSourceKinds[source]==='ASSET'?'DEBIT':'CREDIT'};
}
type SavedDraft={openingDate:string;fiscalPolicyRevision:string;lines:OpeningDraftLine[];revision:string;updatedAt:string};
type Policy={fiscalYearStartMonth:number;revision:string};
type DraftReply={mode:'OPENING_DRAFT_ONLY';draft:SavedDraft|null;policy:Policy|null;
  todayDhaka:string;fiscalStale:boolean;evidenceVerified:false;canImportOpeningBalances:false;canPostJournal:false};
function fromMinor(minor:string):string{
  if(!/^(0|[1-9]\d{0,18})$/.test(minor))return '';
  const n=BigInt(minor);return String(n/100n)+'.'+String(n%100n).padStart(2,'0');
}
function restoreRows(lines:OpeningDraftLine[]):Row[]{
  const rows:Row[]=[];
  for(const source of openingSources){
    const found=lines.filter(l=>l.source===source);
    if(found.length===0)rows.push(blank(source,rows.length));
    else for(const line of found)rows.push({...line,key:rows.length,taka:fromMinor(line.amountMinor)});
  }
  return rows;
}
function sameLines(a:OpeningDraftLine[],b:OpeningDraftLine[]):boolean{
  return a.length===b.length&&a.every((x,i)=>{
    const y=b[i];return x.source===y.source&&x.accountId===y.accountId&&
      x.accountRevision===y.accountRevision&&x.evidenceRef===y.evidenceRef&&
      x.amountMinor===y.amountMinor&&x.side===y.side;
  });
}
async function draftRequest(shopId:string,method:'GET'|'PUT',body?:unknown,signal?:AbortSignal):Promise<DraftReply>{
  const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft',{
    method,credentials:'same-origin',signal,
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  if(!res.ok)throw Error(res.status===409?'খসড়া, Account বা Fiscal revision পরিবর্তিত হয়েছে। সংরক্ষিত খসড়া আবার লোড করুন।':
    res.status===422?'অঙ্ক, Account, প্রমাণের রেফারেন্স এবং Fiscal তারিখ যাচাই করুন।':
      'খসড়া লোড বা সেভ করা যায়নি (HTTP '+res.status+')');
  const result=await res.json() as DraftReply;
  if(result.mode!=='OPENING_DRAFT_ONLY'||result.evidenceVerified!==false||
    result.canImportOpeningBalances!==false||result.canPostJournal!==false||
    (result.draft!==null&&(!result.draft||!Array.isArray(result.draft.lines)||!/^\d+$/.test(result.draft.revision))))
    throw Error('খসড়ার server proof পাওয়া যায়নি।');
  return result;
}
type ReviewEvent={id:string;draftRevision:string;openingDate:string;fiscalPolicyRevision:string;lineIndex:number;line:OpeningDraftLine;
  decision:'REFERENCE_REVIEWED'|'NEEDS_CORRECTION';note:string;reviewedBy:string;reviewedAt:string};
function OpeningReview({shopId,draft}:{shopId:string;draft:SavedDraft}){
  const [lineIndex,setLineIndex]=useState(0);
  const [decision,setDecision]=useState<ReviewEvent['decision']>('REFERENCE_REVIEWED');
  const [note,setNote]=useState('');
  const [revision,setRevision]=useState(draft.revision);
  const [events,setEvents]=useState<ReviewEvent[]>([]);
  const [nextOffset,setNextOffset]=useState<number|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState<{id:string;draftRevision:string;lineIndex:number;decision:ReviewEvent['decision'];note:string}|null>(null);
  const url='/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/reviews';
  const boundary=(result:any)=>result.mode==='OPENING_REFERENCE_REVIEW_ONLY'&&result.evidenceVerified===false&&
    result.canImportOpeningBalances===false&&result.canPostJournal===false;
  async function loadHistory(offset=0,signal?:AbortSignal){
    const res=await fetch(url+'?revision='+encodeURIComponent(revision)+'&offset='+offset,{
      credentials:'same-origin',cache:'no-store',signal,headers:{'x-ozzyl-client':'1'}});
    if(!res.ok)throw Error('Review history পাওয়া যায়নি (HTTP '+res.status+')');
    const result=await res.json();
    if(!boundary(result)||result.draftRevision!==revision||!Array.isArray(result.events)||
      result.events.some((e:ReviewEvent)=>e.draftRevision!==revision))throw Error('Review history proof পাওয়া যায়নি।');
    if(signal?.aborted)return;
    setEvents(old=>offset===0?result.events:[...old,...result.events]);setNextOffset(result.nextOffset);
  }
  useEffect(()=>{
    const ctrl=new AbortController();
    setBusy(true);setEvents([]);setNextOffset(null);setMessage('');
    void loadHistory(0,ctrl.signal).catch(e=>{if(!ctrl.signal.aborted)setMessage((e as Error).message);})
      .finally(()=>{if(!ctrl.signal.aborted)setBusy(false);});
    return()=>ctrl.abort();
  },[shopId,revision]);
  async function submit(){
    if(busy||revision!==draft.revision||!note.trim()||!draft.lines[lineIndex])return;
    setBusy(true);setMessage('');
    const payload=attempt??{id:crypto.randomUUID(),draftRevision:draft.revision,lineIndex,decision,note:note.trim()};
    setAttempt(payload);
    try{
      const res=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(payload)});
      if(!res.ok)throw Error(res.status===409?'Draft/Account পরিবর্তিত হয়েছে; খসড়া পুনরায় লোড করুন।':'Review সংরক্ষণ নিশ্চিত হয়নি (HTTP '+res.status+')');
      const result=await res.json();const e=result.event as ReviewEvent;
      if(!boundary(result)||!e||e.id!==payload.id||e.draftRevision!==draft.revision||e.openingDate!==draft.openingDate||
        e.fiscalPolicyRevision!==draft.fiscalPolicyRevision||e.lineIndex!==payload.lineIndex||
        e.decision!==payload.decision||e.note!==payload.note||!e.reviewedBy||!e.reviewedAt||
        !e.line||!sameLines([e.line],[draft.lines[payload.lineIndex]]))throw Error('Review receipt proof পাওয়া যায়নি।');
      setAttempt(null);setNote('');setMessage('Review history সংরক্ষিত। কোনো প্রমাণ স্বয়ংক্রিয়ভাবে যাচাই বা পোস্ট হয়নি।');
      try{await loadHistory();}catch{setMessage('Review receipt সংরক্ষিত; history refresh করুন।');}
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function refresh(offset=0){
    setBusy(true);setMessage('');
    try{await loadHistory(offset);}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  }
  return <section aria-label="Opening reference review" className="g17-note">
    <h4>প্রমাণের রেফারেন্স পর্যালোচনা</h4>
    <p>মালিক নিজে রেফারেন্স দেখে মন্তব্য লিখবেন। আসল দলিল আলাদাভাবে সংরক্ষণ করুন; এখানে দলিল, অ্যাকাউন্ট নম্বর, ব্যক্তিগত তথ্য বা গোপন তথ্য লিখবেন না। এটি প্রমাণের সত্যতা যাচাই বা Journal অনুমোদন নয়।</p>
    <label>History revision<input type="number" min="1" max={draft.revision} value={revision} disabled={busy||!!attempt}
      onChange={e=>setRevision(e.target.value)}/></label>
    {revision===draft.revision&&<fieldset disabled={busy||!!attempt}>
      <legend>Revision {draft.revision}</legend>
      <label>সংরক্ষিত লাইন<select aria-label="Review line" value={lineIndex} onChange={e=>setLineIndex(Number(e.target.value))}>
        {draft.lines.map((l,i)=><option key={i} value={i}>{labels[l.source]} — {l.evidenceRef} — {formatVerifiedMinorBangla(l.amountMinor)}</option>)}
      </select></label>
      <label>Review অবস্থা<select aria-label="Review decision" value={decision} onChange={e=>setDecision(e.target.value as ReviewEvent['decision'])}>
        <option value="REFERENCE_REVIEWED">রেফারেন্স পর্যালোচনা করেছি</option><option value="NEEDS_CORRECTION">সংশোধন প্রয়োজন</option>
      </select></label>
      <label>মন্তব্য<input aria-label="Review note" maxLength={300} value={note} onChange={e=>setNote(e.target.value)}/></label>
    </fieldset>}
    {revision===draft.revision&&<button type="button" className="secondary" disabled={busy||!note.trim()} onClick={()=>void submit()}>{attempt?'একই Review পুনরায় চেষ্টা করুন':'Review সংরক্ষণ করুন'}</button>}
    {attempt&&<button type="button" className="secondary" disabled={busy} onClick={()=>setAttempt(null)}>নতুন চেষ্টা প্রস্তুত করুন</button>}
    <button type="button" className="secondary" disabled={busy||!revision} onClick={()=>void refresh()}>Review history লোড করুন</button>
    {message&&<p aria-live="polite">{message}</p>}
    {events.map(e=><div key={e.id}><strong>{labels[e.line.source]} — {e.decision==='REFERENCE_REVIEWED'?'রেফারেন্স পর্যালোচিত':'সংশোধন প্রয়োজন'}</strong>
      <p>{e.line.evidenceRef} · {formatVerifiedMinorBangla(e.line.amountMinor)} · Revision {e.draftRevision}</p>
      <p>{e.note}</p><small>{e.reviewedAt} · Owner ID: {e.reviewedBy}</small></div>)}
    {nextOffset!==null&&<button type="button" className="secondary" disabled={busy} onClick={()=>void refresh(nextOffset)}>আরও History</button>}
    <p>Evidence Verified: NO · Journal Posting: OFF</p>
  </section>;
}
export function GLOpeningDraft({accounts,shopId}:{accounts:OpeningAccount[];shopId:string}){
  const panelRef=useRef<HTMLElement|null>(null);
  const [rows,setRows]=useState(()=>openingSources.map((source,i)=>blank(source,i)));
  const [nextKey,setNextKey]=useState(openingSources.length);
  const [saved,setSaved]=useState<DraftReply|null>(null);
  const [date,setDate]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [reload,setReload]=useState(0);
  const [comparison,setComparison]=useState<Comparison|null>(null);
  const [comparisonMessage,setComparisonMessage]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    setSaved(null);setBusy(true);setMessage('');setComparison(null);setComparisonMessage('');
    void draftRequest(shopId,'GET',undefined,ctrl.signal).then(result=>{
      if(ctrl.signal.aborted)return;
      setSaved(result);
      if(result.draft){
        const restored=restoreRows(result.draft.lines);
        setRows(restored);setNextKey(restored.length);setDate(result.draft.openingDate);
        if(result.fiscalStale)setMessage('Fiscal policy পরিবর্তিত হয়েছে; বর্তমান বছরের শুরু তারিখ যাচাই করুন।');
      }else{
        setRows(openingSources.map((s,i)=>blank(s,i)));setNextKey(openingSources.length);
        setDate(result.policy?fiscalPeriodPreview(result.todayDhaka,result.policy.fiscalYearStartMonth).fiscalYearStart:'');
      }
    }).catch(e=>{if(!ctrl.signal.aborted)setMessage((e as Error).message);})
      .finally(()=>{if(!ctrl.signal.aborted)setBusy(false);});
    return()=>ctrl.abort();
  },[shopId,reload]);
  function update(key:number,patch:Partial<Row>){
    setRows(old=>old.map(r=>r.key===key?{...r,...patch}:r));
  }
  const check=checkOpeningDraft(accounts,rows.map(r=>({...r,amountMinor:parseOpeningTaka(r.taka)??''})));
  const proposed:OpeningDraftLine[]=rows.filter(r=>r.accountId||r.taka||r.evidenceRef).map(r=>({
    source:r.source,accountId:r.accountId,accountRevision:r.accountRevision,evidenceRef:r.evidenceRef,
    amountMinor:parseOpeningTaka(r.taka)??'',side:r.side
  }));
  const proposalCheck=checkOpeningDraft(accounts,proposed);
  const validLines=proposed.length>0&&!proposalCheck.blockers.some(b=>
    !b.startsWith('MISSING_SOURCE:')&&b!=='UNBALANCED_OR_UNKNOWN');
  let validDate=false;
  if(saved?.policy){
    try{validDate=date<=saved.todayDhaka&&fiscalPeriodPreview(date,saved.policy.fiscalYearStartMonth).fiscalYearStart===date;}
    catch{/* invalid or missing date */}
  }
  const ordered=(lines:OpeningDraftLine[])=>openingSources.flatMap(source=>lines.filter(line=>line.source===source));
  const matchesSaved=!!saved?.draft&&date===saved.draft.openingDate&&sameLines(ordered(proposed),ordered(saved.draft.lines));
  const guide=openingSetupGuide({loaded:saved!==null,hasFiscalPolicy:!!saved?.policy,
    validDate,accounts,rows,canSaveDraft:validLines,matchesSaved,
    savedRevision:saved?.draft?.revision??null});
  function focusGuideField(source:OpeningSource,field:'account'|'amount'|'evidence',key:number){
    const input=panelRef.current?.querySelector<HTMLInputElement|HTMLSelectElement>(
      '[aria-label="'+source+' '+field+' '+key+'"]');
    if(!input)return;
    input.scrollIntoView({behavior:'smooth',block:'center'});
    input.focus();
  }
  async function compareSaved(){
    if(busy||!saved?.draft||!matchesSaved)return;
    setBusy(true);setComparison(null);setComparisonMessage('');
    try{
      const revision=saved.draft.revision;
      const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/source-comparison?revision='+encodeURIComponent(revision),{
        credentials:'same-origin',headers:{'x-ozzyl-client':'1'},cache:'no-store'
      });
      if(!res.ok)throw Error(res.status===409?'খসড়ার revision পরিবর্তিত হয়েছে; পুনরায় লোড করুন।':'উৎসের হিসাব পাওয়া যায়নি; কোনো অঙ্ক যাচাই হয়নি।');
      const result=await res.json() as Comparison;
      if(result.mode!=='OPENING_SOURCE_COMPARISON_ONLY'||result.scope!=='SHOP_ONLY'||
        result.draftRevision!==revision||result.openingDate!==saved.draft.openingDate||
        result.evidenceVerified!==false||result.canImportOpeningBalances!==false||result.canPostJournal!==false||
        !Array.isArray(result.rows)||result.rows.length!==openingSources.length||
        !openingSources.every(s=>result.rows.filter(r=>r.source===s).length===1))
        throw Error('উৎস তুলনার সঠিক প্রমাণ পাওয়া যায়নি।');
      setComparison(result);
    }catch(e){setComparisonMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  async function save(){
    if(busy||!saved?.policy||!validDate||!validLines)return;
    setBusy(true);setMessage('');setComparison(null);setComparisonMessage('');
    const expected=Number(saved.draft?.revision??'0');
    const fiscal=Number(saved.policy.revision);
    try{
      const result=await draftRequest(shopId,'PUT',{openingDate:date,fiscalPolicyRevision:fiscal,
        expectedRevision:expected,lines:proposed});
      if(!result.draft||result.draft.revision!==String(expected+1)||
        result.draft.openingDate!==date||result.draft.fiscalPolicyRevision!==String(fiscal)||
        !sameLines(result.draft.lines,proposed))throw Error('খসড়ার সঠিক revision proof পাওয়া যায়নি। আবার লোড করুন।');
      setSaved(result);setMessage('খসড়া সেভ হয়েছে। প্রমাণ যাচাই হয়নি; কোনো Journal বা Opening Balance পোস্ট হয়নি।');
    }catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  }
  function clear(){setRows(openingSources.map((s,i)=>blank(s,i)));setNextKey(openingSources.length);
    setMessage('শুধু বর্তমান এন্ট্রি পরিষ্কার হয়েছে; সংরক্ষিত খসড়া মুছে যায়নি।');}
  return <section ref={panelRef} className="g17-opening-draft" aria-label="Opening Balance draft preview">
    <details>
      <summary>Opening Balance — Account Mapping ও খসড়া</summary>
      <p className="g17-note">সক্রিয় Account বেছে নিয়ে অঙ্ক ও প্রমাণের রেফারেন্স মিলিয়ে দেখুন।
        বৈধ লাইনগুলো দোকানভিত্তিক খসড়া হিসেবে সেভ করুন; অসম্পূর্ণ গ্রুপ পরেও পূরণ করা যাবে।
        ব্যক্তিগত তথ্য নয়, শুধু প্রমাণের রেফারেন্স দিন। কোনো তথ্য Ledger-এ পোস্ট হয় না।</p>
      <GLOpeningStartGuide guide={guide} onGo={focusGuideField}/>
      {saved?.policy?<label>Opening Date (Fiscal বছরের প্রথম দিন)
        <input type="date" aria-label="Opening Date" value={date} max={saved.todayDhaka}
          disabled={busy} onChange={e=>setDate(e.target.value)}/></label>:
        <p className="g17-note">খসড়া সেভের জন্য Fiscal Calendar সেটআপ ও সার্ভার সংযোগ প্রয়োজন।</p>}
      {openingSources.map(source=><fieldset key={source} disabled={busy}>
        <legend>{labels[source]}</legend>
        {rows.filter(row=>row.source===source).map(row=>{
          const candidates=openingAccountCandidates(accounts,source);
          return <div className="g17-opening-row" key={row.key}>
            <label>Account<select aria-label={source+' account '+row.key} value={row.accountId}
              onChange={e=>{const a=candidates.find(x=>x.id===e.target.value);update(row.key,{accountId:a?.id??'',accountRevision:a?.revision??''});}}>
              <option value="">Account নির্বাচন করুন</option>
              {candidates.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select></label>
            <label>অঙ্ক (৳)<input aria-label={source+' amount '+row.key} inputMode="decimal" maxLength={20}
              placeholder="অজানা হলে খালি" value={row.taka} onChange={e=>update(row.key,{taka:e.target.value})}/></label>
            <label>প্রমাণের রেফারেন্স<input aria-label={source+' evidence '+row.key} maxLength={160}
              value={row.evidenceRef} onChange={e=>update(row.key,{evidenceRef:e.target.value})}/></label>
            {source==='EQUITY'&&<label>Debit / Credit<select value={row.side} onChange={e=>update(row.key,{side:e.target.value as Row['side']})}>
              <option value="CREDIT">Credit</option><option value="DEBIT">Debit</option>
            </select></label>}
            {rows.filter(r=>r.source===source).length>1&&<button type="button" className="secondary"
              onClick={()=>setRows(old=>old.filter(r=>r.key!==row.key))}>লাইন বাদ দিন</button>}
          </div>;
        })}
        <button className="secondary" type="button" disabled={rows.length>=1000} onClick={()=>{
          setRows(old=>[...old,blank(source,nextKey)]);setNextKey(k=>k+1);
        }}>আরেকটি লাইন</button>
      </fieldset>)}
      <div role="status" className="g17-note">
        <p>Debit: {formatVerifiedMinorBangla(check.debitMinor)??'অজানা'} · Credit: {formatVerifiedMinorBangla(check.creditMinor)??'অজানা'}</p>
        <p>{check.balanced?'অঙ্ক সমান':'অঙ্ক অসমান অথবা অসম্পূর্ণ'} · {check.complete?'খসড়ার গঠন সম্পূর্ণ; প্রমাণ যাচাই হয়নি':'খসড়া অসম্পূর্ণ'}</p>
        <p>Opening Balance Import: OFF · Journal Posting: OFF</p>
        {saved?.draft&&<p>সংরক্ষিত revision: {saved.draft.revision}</p>}
        {message&&<p>{message}</p>}
      </div>
      <div className="g17-actions">
        <button type="button" disabled={busy||!saved?.policy||!validDate||!validLines} onClick={()=>void save()}>
          {busy?'লোড/সেভ হচ্ছে…':'খসড়া সেভ করুন'}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>setReload(x=>x+1)}>সংরক্ষিত খসড়া লোড করুন</button>
        <button type="button" className="secondary" disabled={busy} onClick={clear}>খসড়া পরিষ্কার করুন</button>
      </div>
      <section aria-label="Opening source comparison" className="g17-note">
        <h4>সংরক্ষিত খসড়া — উৎসের সঙ্গে তুলনা</h4>
        <p>নির্দিষ্ট তারিখের সম্পূর্ণ দোকানের POS গ্রাহক বকেয়া, রেকর্ডভিত্তিক স্টক মূল্য ও supplier payable তুলনা করুন।
          স্টক ও supplier তুলনার আগে সংশ্লিষ্ট লাইন সেভ করুন। অসম্পূর্ণ ইতিহাস বা সীমিত scan থেকে অঙ্ক অনুমান করা হয় না। অন্য উৎসের প্রমাণ আলাদা প্রয়োজন। মোট সমান হলেও প্রমাণ অনুমোদিত বা Ledger পোস্ট হয়েছে বোঝায় না।</p>
        <button type="button" className="secondary" disabled={busy||!matchesSaved} onClick={()=>void compareSaved()}>উৎসের সঙ্গে মিলিয়ে দেখুন</button>
        {!matchesSaved&&<p>তুলনার আগে বর্তমান খসড়া সেভ বা লোড করুন।</p>}
        {comparisonMessage&&<p role="alert">{comparisonMessage}</p>}
        {comparison&&matchesSaved&&comparison.draftRevision===saved?.draft?.revision&&<>
          <p>Revision {comparison.draftRevision} · {comparison.openingDate} · {comparison.cutoffAt?'POS বকেয়ার cutoff '+comparison.cutoffAt:'POS বকেয়ার cutoff অযাচাইকৃত'}</p>
          {comparison.fiscalStale&&<p>Fiscal policy পরিবর্তিত হয়েছে।</p>}
          {comparison.rows.map(row=><div key={row.source}>
            <strong>{labels[row.source]}</strong> — {({
              MATCHED_RECORDED_TOTAL:'রেকর্ডভিত্তিক মোট মিলে গেছে',
              AMOUNT_MISMATCH:'মোট অমিল',
              DRAFT_MISSING_OR_INVALID:'খসড়া অনুপস্থিত বা পুরোনো',
              SOURCE_UNKNOWN:'উৎস অজানা',
              EXTERNAL_EVIDENCE_REQUIRED:'আলাদা প্রমাণ প্রয়োজন'
            })[row.status]}
            {(['RECEIVABLE_POS','INVENTORY','SUPPLIER_PAYABLE'] as string[]).includes(row.source)&&<p>খসড়া: {formatVerifiedMinorBangla(row.proposedMinor)??'অজানা'} · রেকর্ড: {formatVerifiedMinorBangla(row.recordedMinor)??'অজানা'}
              {row.differenceMinor!==null&&' · পার্থক্য (পয়সা): '+row.differenceMinor}</p>}
            {row.source==='INVENTORY'&&comparison.inventoryEvidence&&<small>
              শুধু historical tracked cohort · জানা পণ্য {comparison.inventoryEvidence.knownCount??'অজানা'} · অজানা {comparison.inventoryEvidence.unknownCount??'অজানা'}
              {comparison.inventoryEvidence.totalCount!==undefined&&' · স্ক্যান '+(comparison.inventoryEvidence.scannedCount??'0')+'/'+comparison.inventoryEvidence.totalCount}
              {!comparison.inventoryEvidence.complete&&' · সম্পূর্ণ scan পাওয়া যায়নি'}
              {comparison.inventoryEvidence.scanState==='TOO_LARGE'&&' · নিরাপদ সীমা '+comparison.inventoryEvidence.scanLimit+' পণ্য'}
              {comparison.inventoryEvidence.scanState==='SCAN_BUDGET_EXCEEDED'&&' · সময়সীমা শেষ, নির্ভুল মোট পাওয়া যায়নি'}
            </small>}
            {row.source==='SUPPLIER_PAYABLE'&&comparison.payablesEvidence&&<small>
              শুধু রেকর্ডকৃত receipt-এর AP · জানা receipt {comparison.payablesEvidence.knownCount??'অজানা'} · অজানা {comparison.payablesEvidence.unknownCount??'অজানা'}
            </small>}
          </div>)}
          <p>Evidence Verified: NO · Journal Posting: OFF</p>
        </>}
      </section>
      {matchesSaved&&saved?.draft&&!saved.fiscalStale&&<>
        <OpeningReview key={'review:'+shopId+':'+saved.draft.revision} shopId={shopId} draft={saved.draft}/>
        <GLOpeningDocumentFingerprint key={'document:'+shopId+':'+saved.draft.revision} shopId={shopId} draft={saved.draft}/>
        <GLOpeningEvidenceAudit key={'evidence:'+shopId+':'+saved.draft.revision} shopId={shopId} draft={saved.draft}/>
        <GLOpeningOwnerSource key={'owner-source:'+shopId+':'+saved.draft.revision} shopId={shopId} draft={saved.draft}/>
        <GLOpeningEvidenceReadiness key={'readiness:'+shopId+':'+saved.draft.revision} shopId={shopId} draft={saved.draft}/>

      </>}
    </details>
  </section>;
}
