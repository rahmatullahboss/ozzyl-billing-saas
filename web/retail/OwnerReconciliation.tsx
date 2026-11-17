import React,{useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw,ShieldCheck,Plus,Trash2} from 'lucide-react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import {useLanguage} from '../i18n.js';
import './owner-reconciliation.css';

// G13 is operator-imported, manual evidence only. This UI must never say a
// provider, bank, refund or payout was verified/posted by this module.
type Rail='BANK'|'MOBILE';
type EntryKind='POSTED'|'PENDING'|'PARTIAL'|'FAILED'|'REVERSAL';
type Direction='IN'|'OUT';
type SourceKind='INVOICE_PAYMENT'|'REFUND_RECORD'|'EXPENSE_PAYMENT'|
  'SUPPLIER_PAYMENT'|'SUPPLIER_REFUND_RECEIPT';
type Entry={
  id:string;rowNo:number;reference:string;direction:Direction;entryKind:EntryKind;
  reversesReference:string|null;amountMinor:string;feeMinor:string;failureCode:string|null;settledOn:string;
  matchId:string|null;sourceKind:SourceKind|null;sourceId:string|null;
  reconciliationStatus:string;activeManualMatch:boolean;
  referenceOccurrenceCount:number;operatorReportedReversal:boolean;
};
type Import={
  id:string;providerCode:string;rail:Rail;accountLabel:string;
  periodStart:string;periodEnd:string;importedAt:string;lineCount:number;
};
type QueueEntry=Entry&{importId:string;providerCode:string;rail:Rail;
  accountLabel:string;importedAt:string;statementLineId:string};
type LineDraft={
  reference:string;direction:Direction;entryKind:EntryKind;
  reversesReference:string;amountTaka:string;feeTaka:string;failureCode:string;settledOn:string;
};
type Pending={tag:string;path:string;body:unknown;key:string};
const newLine=(day:string):LineDraft=>({
  reference:'',direction:'IN',entryKind:'POSTED',reversesReference:'',
  amountTaka:'',feeTaka:'0',failureCode:'',settledOn:day
});
const sourceOptions:{value:SourceKind;bn:string;en:string}[]=[
  {value:'INVOICE_PAYMENT',bn:'বিক্রয় / Collection',en:'Sales / Collection'},
  {value:'REFUND_RECORD',bn:'রিফান্ড রেকর্ড',en:'Recorded refund'},
  {value:'EXPENSE_PAYMENT',bn:'খরচের পেমেন্ট',en:'Expense payment'},
  {value:'SUPPLIER_PAYMENT',bn:'সরবরাহকারী পেমেন্ট',en:'Supplier payment'},
  {value:'SUPPLIER_REFUND_RECEIPT',bn:'সরবরাহকারীর রিফান্ড রসিদ',en:'Supplier refund receipt'}
];
const statusLabels:Record<string,{bn:string;en:string}>={
  UNMATCHED:{bn:'মিল পাওয়া যায়নি',en:'Unmatched'},
  MANUAL_MATCH_UNVERIFIED:{bn:'ম্যানুয়ালি মিলেছে · যাচাইকৃত নয়',en:'Manually matched · unverified'},
  DUPLICATE_REFERENCE_EXCEPTION:{bn:'একই রেফারেন্স একাধিকবার',en:'Duplicate reference exception'},
  REPORTED_REVERSAL_EXCEPTION:{bn:'অপারেটর-রিপোর্ট করা reversal',en:'Operator-reported reversal'},
  REPORTED_REVERSAL_LINE:{bn:'Reversal entry · যাচাইকৃত নয়',en:'Reversal entry · unverified'},
  MATCH_REVERSED:{bn:'আগের manual match বাতিল',en:'Manual match reversed'},
  OPERATOR_REPORTED_PENDING:{bn:'অপারেটর-রিপোর্ট করা Pending · অযাচাইকৃত',en:'Operator-reported pending · unverified'},
  OPERATOR_REPORTED_FAILURE:{bn:'অপারেটর-রিপোর্ট করা Failed · অযাচাইকৃত',en:'Operator-reported failed · unverified'},
  OPERATOR_REPORTED_PARTIAL:{bn:'অপারেটর-রিপোর্ট করা আংশিক সেটেলমেন্ট',en:'Operator-reported partial settlement'}
};
function money(value:string):string{
  const n=Number(value);
  return Number.isSafeInteger(n)?formatBDT(n):value+' poisha';
}
 async function request<T>(base:string,path:string,method='GET',body?:unknown,key?:string):Promise<T>{
  const response=await fetch('/api'+base+path,{
    method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',
      ...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw Object.assign(new Error(data.message||'অনুরোধ ব্যর্থ'),{
    status:response.status,code:data.code});
  return data as T;
}
export default function OwnerReconciliation({shopId,active}:{shopId:string;active:boolean}){
  const {language}=useLanguage();
  const T=(bn:string,en:string)=>language==='bn'?bn:en;
  const status=(value:string)=>statusLabels[value]?.[language]??T('পর্যালোচনা প্রয়োজন','Review required');
  const base='/shops/'+shopId+'/reconciliation';
  const today=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
  const [imports,setImports]=useState<Import[]>([]);
  const [exceptions,setExceptions]=useState<QueueEntry[]>([]);
  const [moreExceptions,setMoreExceptions]=useState(false);
  const [selected,setSelected]=useState<{statement:Import;lines:Entry[]}|null>(null);
  const [selectedLine,setSelectedLine]=useState<string|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [showImport,setShowImport]=useState(false);
  const [providerCode,setProviderCode]=useState('MANUAL_BANK');
  const [rail,setRail]=useState<Rail>('BANK');
  const [accountLabel,setAccountLabel]=useState('');
  const [periodStart,setPeriodStart]=useState(today);
  const [periodEnd,setPeriodEnd]=useState(today);
  const [lines,setLines]=useState<LineDraft[]>([newLine(today())]);
  const [sourceKind,setSourceKind]=useState<SourceKind>('INVOICE_PAYMENT');
  const [sourceId,setSourceId]=useState(''),[reason,setReason]=useState('');
  const [preview,setPreview]=useState<{eligible:boolean;reason:string;crossDate:boolean;
    providerVerified:false}|null>(null);
  const [acknowledge,setAcknowledge]=useState(false);
  const [reversalReason,setReversalReason]=useState('');
  const pending=useRef<Pending|null>(null);
  const selectedEntry=selected?.lines.find(x=>x.id===selectedLine)??null;
  const reload=useCallback(async()=>{
    const [list,queue]=await Promise.all([
      request<{statements:Import[]}>(base,'/statements'),
      request<{exceptions:QueueEntry[];hasMore:boolean}>(base,'/exceptions?limit=50')
    ]);
    setImports(list.statements);setExceptions(queue.exceptions);
    setMoreExceptions(queue.hasMore);
  },[base]);
  useEffect(()=>{
    let live=true;
    setImports([]);setExceptions([]);setSelected(null);setSelectedLine(null);
    setPreview(null);setError('');setNotice('');
    pending.current=null;
    void reload().catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;pending.current=null;};
  },[reload]);
  async function run(action:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{await action();}catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function commit<T>(tag:string,path:string,body:unknown):Promise<T>{
    const previous=pending.current;
    if(previous&&(previous.tag!==tag||previous.path!==path||
      JSON.stringify(previous.body)!==JSON.stringify(body)))
      throw Error(T('আগের অনিশ্চিত অনুরোধটির একই তথ্য দিয়ে আবার চেষ্টা করুন','Retry the exact same previous request before changing any evidence'));
    const op=previous??{tag,path,body,key:crypto.randomUUID()};
    pending.current=op;
    try{
      const result=await request<T>(base,path,'POST',op.body,op.key);
      pending.current=null;
      return result;
    }catch(e){
      const code=(e as {status?:number}).status;
      if(code&&code>=400&&code<500&&code!==408&&code!==429)
        pending.current=null;
      throw e;
    }
  }
  async function load(id:string,keepLine?:string|null){
    const detail=await request<{statement:Import;lines:Entry[]}>(base,'/statements/'+id);
    setSelected(detail);
    setSelectedLine(keepLine&&detail.lines.some(x=>x.id===keepLine)?keepLine:null);
    setPreview(null);setAcknowledge(false);
  }
  const updateLine=(index:number,patch:Partial<LineDraft>)=>
    setLines(old=>old.map((line,i)=>i===index?{...line,...patch}:line));
  function addStatement(event:React.FormEvent){
    event.preventDefault();
    void run(async()=>{
      const body={providerCode:providerCode.trim().toUpperCase(),rail,
        accountLabel:accountLabel.trim(),periodStart,periodEnd,
        lines:lines.map(line=>({
          reference:line.reference.trim(),direction:line.direction,
          entryKind:line.entryKind,
          reversesReference:line.entryKind==='REVERSAL'?line.reversesReference.trim():null,
          amountMinor:String(takaToMinor(line.amountTaka.trim())),
           feeMinor:line.entryKind==='POSTED'?String(takaToMinor(line.feeTaka.trim()||'0')):'0',
           failureCode:line.entryKind==='FAILED'?line.failureCode.trim():null,
          settledOn:line.settledOn
        }))
      };
      const saved=await commit<{importId:string}>('IMPORT','/statements',body);
      await reload();await load(saved.importId);
      setShowImport(false);setLines([newLine(today())]);
      setNotice(T('Statement evidence সংরক্ষিত হয়েছে; কোনো provider confirmation বা টাকা পোস্ট হয়নি।','Statement evidence saved. No provider confirmation or funds posted.'));
    });
  }
  const matchPayload=()=>({
    statementLineId:selectedEntry!.id,sourceKind,sourceId:sourceId.trim(),
    amountMinor:selectedEntry!.amountMinor,reviewReason:reason.trim()
  });
  function checkMatch(event:React.FormEvent){
    event.preventDefault();
    if(!selectedEntry)return;
    void run(async()=>{
      setPreview(await request(base,'/preview','POST',matchPayload()));
    });
  }
  function confirmMatch(){
    if(!selectedEntry||!preview?.eligible||!acknowledge)return;
    void run(async()=>{
      const id=selected!.statement.id,entryId=selectedEntry.id;
      await commit('MATCH','/matches',matchPayload());
      await Promise.all([reload(),load(id,entryId)]);
      setNotice(T('ম্যানুয়াল matching review সংরক্ষিত; provider verified বা টাকা পোস্ট হয়নি।','Manual match review saved. Provider unverified; no money posted.'));
      setSourceId('');setReason('');setAcknowledge(false);
    });
  }
  function reverseMatch(){
    if(!selectedEntry?.matchId||!reversalReason.trim())return;
    void run(async()=>{
      const id=selected!.statement.id,entryId=selectedEntry.id;
      await commit('REVERSE','/matches/'+selectedEntry.matchId+'/reverse',
        {reviewReason:reversalReason.trim()});
      await Promise.all([reload(),load(id,entryId)]);
      setNotice(T('পূর্বের manual match-এর reversal event যোগ হয়েছে; payment অপরিবর্তিত।','A manual reversal review was appended. The original payment was not changed.'));
      setReversalReason('');
    });
  }
  return <section className="owner-reconciliation" aria-label={T("মালিকের Reconciliation Review","Owner reconciliation review")}>
    <div className="heading"><div>
      <div className="eyebrow">{T("মালিক · শুধু ম্যানুয়াল প্রমাণ","OWNER · MANUAL EVIDENCE ONLY")}</div>
      <h2>{T("ব্যাংক / মোবাইল Reconciliation Review","Bank / Mobile Reconciliation Review")}</h2>
      <p>{T("এই হিসাব অপারেটর-ইমপোর্ট করা statement-এর সঙ্গে রেকর্ডের মিল পরীক্ষা করে। এটি ব্যাংক বা bKash/Nagad দ্বারা যাচাইকৃত নয়।","Compare manually imported statement rows against recorded finances. This is not verified by any bank, bKash or Nagad.")}</p>
    </div><button className="secondary" type="button" disabled={busy}
      onClick={()=>void run(reload)}><RefreshCw size={16}/> {T("রিফ্রেশ","Refresh")}</button></div>
    <p className="g13-warning" role="note">{T("Provider verification: OFF · Auto settlement: OFF · Payment/Refund posting: OFF। Cash Shift, বিক্রয়, Supplier AP এবং Refund ledger এখানে পরিবর্তন হয় না।","Provider verification: OFF · Auto settlement: OFF · Payment/Refund posting: OFF. Cash shifts, sales, supplier AP and refund ledgers remain unchanged.")}</p>
    {!active&&<p className="g13-warning" role="note">{T("সাবস্ক্রিপশন বন্ধ: আগের evidence পড়তে পারবেন; নতুন import বা review করা যাবে না।","Subscription inactive: you may read previous evidence, but cannot import or review new entries.")}</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    <div className="g13-layout">
      <div className="panel g13-column">
        <h3>{T("ব্যতিক্রমের তালিকা","Exception queue")} <small>{T("সর্বশেষ ৫০টি import","Latest 50 imports")}</small></h3>
        {exceptions.length===0?<p className="tool-muted">{T("এই সীমার মধ্যে কোনো unmatched বা disputed line নেই।","No unmatched or disputed rows within the displayed scope.")}</p>:<>
          <ul className="g13-entries" aria-label={T("Reconciliation exceptions","Reconciliation exceptions")}>{exceptions.map(entry=>
            <li key={entry.statementLineId}>
              <button type="button" onClick={()=>void run(()=>load(entry.importId,entry.statementLineId))}
                disabled={busy}>
                <strong>{entry.reference}</strong>
                <span>{status(entry.reconciliationStatus)}</span>
                <small>{entry.providerCode} · {entry.rail} · {money(entry.amountMinor)} · {entry.settledOn}</small>
              </button>
            </li>)}</ul>
          {moreExceptions&&<p className="tool-muted">{T("আরও exception আছে। পরবর্তী ব্যাচের evidence দেখতে statement list ব্যবহার করুন।","More exceptions exist. Open individual statements for additional evidence.")}</p>}
        </>}
        <h3>{T("ইমপোর্ট করা স্টেটমেন্ট","Imported statements")}</h3>
        <ul className="g13-entries" aria-label={T("Imported statements","Imported statements")}>
          {imports.map(item=><li key={item.id}>
            <button type="button" disabled={busy}
              aria-current={selected?.statement.id===item.id?'true':undefined}
              onClick={()=>void run(()=>load(item.id))}>
              <strong>{item.providerCode} · {item.accountLabel}</strong>
              <small>{item.rail} · {item.periodStart} – {item.periodEnd} · {item.lineCount} {T("টি এন্ট্রি","entries")}</small>
            </button>
          </li>)}
        </ul>
        {imports.length===0&&<p className="tool-muted">{T("এখনো statement import হয়নি।","No statements imported yet.")}</p>}
        <button type="button" className="secondary" disabled={busy||!active}
          onClick={()=>setShowImport(x=>!x)}>{showImport?T('Import বন্ধ','Close import'):T('ম্যানুয়াল statement যোগ করুন','Add manual statement')}</button>
      </div>
      <div className="panel g13-column">
        {selected?<><h3>{selected.statement.accountLabel} — {T("স্টেটমেন্টের বিস্তারিত","Statement details")}</h3>
          <p className="tool-muted">{T("সব অর্থের পরিমাণ BDT। স্টেটমেন্টের তারিখ:","All amounts in BDT. Statement period:")} {selected.statement.periodStart} {T("থেকে","to")} {selected.statement.periodEnd}</p>
          <div className="g13-line-list">{selected.lines.map(entry=><button type="button"
            key={entry.id} disabled={busy} aria-pressed={selectedLine===entry.id}
            className={selectedLine===entry.id?'g13-selected':''}
            onClick={()=>{setSelectedLine(entry.id);setPreview(null);setAcknowledge(false);}}>
            <strong>{entry.reference} <span>{money(entry.amountMinor)}</span></strong>
            <small>{entry.direction} · {entry.entryKind} · {entry.settledOn} · {T('ফি','Fee')}: {money(entry.feeMinor||'0')}</small>
            <small>{status(entry.reconciliationStatus)}</small>
          </button>)}</div>
          {selectedEntry&&<div className="g13-review">
            <h3>{T("ম্যানুয়াল সোর্স রিভিউ","Manual source review")}</h3>
            <p>{T("নির্বাচিত রেফারেন্স:","Selected reference:")} <strong>{selectedEntry.reference}</strong>. {T("এটি যাচাইকৃত provider settlement নয়।","This is not verified provider settlement.")}</p>
            {selectedEntry.matchId?<><p className="g13-warning">{status(selectedEntry.reconciliationStatus)} — {T("আগে match করা হয়েছিল।","This row was previously matched.")}</p>
              <label>{T("Manual match reversal-এর কারণ","Reason for manual match reversal")}
                <textarea value={reversalReason} minLength={8} maxLength={300} rows={2}
                  onChange={e=>setReversalReason(e.target.value)}/></label>
              <button type="button" className="secondary" disabled={!active||busy||reversalReason.trim().length<8||
                selectedEntry.reconciliationStatus==='MATCH_REVERSED'}
                onClick={reverseMatch}>{T("Reversal review সংরক্ষণ","Append reversal review")}</button>
              <p className="tool-muted">{T("ইতিহাস অপরিবর্তিত থাকবে। আগে reverse হয়ে থাকলে পুনরায় করা যাবে না।","History is immutable. An already reversed match cannot be reversed again.")}</p>
            </>:selectedEntry.entryKind==='REVERSAL'?<p>{T('Reversal line সরাসরি match করা যাবে না।','Reversal lines cannot be manually matched.')}</p>:
            <form className="g13-match-form" onSubmit={checkMatch}>
              <label>{T("Financial source type","Financial source type")}
                <select value={sourceKind} onChange={e=>{setSourceKind(e.target.value as SourceKind);setPreview(null);}}>
                  {sourceOptions.map(o=><option key={o.value} value={o.value}>{o[language]}</option>)}
                </select></label>
              <label>{T("Source record UUID (বর্তমান ledger-এ থাকা ID)","Source record UUID (existing ledger record)")}
                <input required value={sourceId} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  onChange={e=>{setSourceId(e.target.value);setPreview(null);}}/></label>
              <label>{T("Review reason (৮–৩০০ অক্ষর)","Review reason (8–300 characters)")}
                <textarea required minLength={8} maxLength={300} rows={2}
                  value={reason} onChange={e=>{setReason(e.target.value);setPreview(null);}}/></label>
              <button type="submit" className="secondary" disabled={busy}>{T("সামঞ্জস্য যাচাই (Preview)","Check matching (Preview)")}</button>
              {preview&&<div role="status" className="g13-preview">
                <strong>{preview.eligible?T('ম্যানুয়ালি মিলে গেছে','Manual match eligible'):T('মিল পাওয়া যায়নি','Not matched')}</strong>
                <span>{T('কারণ:','Reason:')} {preview.reason} · {T('ভিন্ন তারিখ:','Different dates:')} {preview.crossDate?T('হ্যাঁ','Yes'):T('না','No')}</span>
                {preview.eligible&&<><label className="g13-checkbox">
                  <input type="checkbox" checked={acknowledge} onChange={e=>setAcknowledge(e.target.checked)}/>
                  {T("এটি শুধুই manual review; ব্যাংক/মোবাইল provider verified নয়","This is a manual review only, not bank/mobile provider verification")}
                </label><button type="button" className="primary" disabled={!active||busy||!acknowledge}
                  onClick={confirmMatch}>{T("ম্যানুয়াল ম্যাচ নিশ্চিত করুন (অযাচাইকৃত)","Confirm manual match (unverified)")}</button></>}
              </div>}
            </form>}
          </div>}
        </>:<p className="tool-muted">{T("বাম পাশ থেকে statement বা exception নির্বাচন করুন।","Select a statement or exception on the left.")}</p>}
      </div>
    </div>
    {showImport&&<form className="panel g13-import" aria-label="Manual statement import" onSubmit={addStatement}>
      <h3>{T("ম্যানুয়াল স্টেটমেন্ট ইমপোর্ট","Manual normalized statement import")}</h3>
      <p className="tool-muted">{T("অফিশিয়াল bank file, API বা CSV parser নয়। Reference, direction, date ও amount অফিসিয়াল statement দেখে হাতে লিখুন।","This is not a bank file, API or CSV parser. Enter references, direction, dates and amounts manually from a statement.")}</p>
      <div className="g13-import-grid">
        <label>{T("Provider label","Provider label")} <input required minLength={2} maxLength={32} pattern="[A-Za-z][A-Za-z0-9_]{1,31}"
          value={providerCode} onChange={e=>setProviderCode(e.target.value)}/></label>
        <label>{T("পেমেন্ট মাধ্যম","Rail")} <select value={rail} onChange={e=>setRail(e.target.value as Rail)}>
          <option value="BANK">{T("ব্যাংক","Bank")}</option><option value="MOBILE">{T("মোবাইল ব্যাংকিং","Mobile money")}</option></select></label>
        <label>{T("অ্যাকাউন্টের নাম","Account label")} <input required minLength={2} maxLength={80} value={accountLabel}
          onChange={e=>setAccountLabel(e.target.value)}/></label>
        <label>{T("সময়ের শুরু","Period start")} <input type="date" required value={periodStart} onChange={e=>setPeriodStart(e.target.value)}/></label>
        <label>{T("সময়ের শেষ","Period end")} <input type="date" required value={periodEnd} onChange={e=>setPeriodEnd(e.target.value)}/></label>
      </div>
      {lines.map((line,i)=><div className="g13-import-row" key={i}>
        <label>{T("Reference","Reference")} <input required minLength={3} maxLength={160} value={line.reference}
          onChange={e=>updateLine(i,{reference:e.target.value})}/></label>
        <label>{T("ধরন","Type")} <select value={line.entryKind}
          onChange={e=>updateLine(i,{entryKind:e.target.value as EntryKind})}>
          <option value="POSTED">{T("পোস্ট করা হয়েছে","Posted")}</option>
           <option value="PENDING">{T("অপারেটর-রিপোর্ট Pending","Operator-reported pending")}</option>
           <option value="PARTIAL">{T("আংশিক Settled · অযাচাইকৃত","Partial · unverified")}</option>
           <option value="FAILED">{T("অপারেটর-রিপোর্ট Failed","Operator-reported failed")}</option>
           <option value="REVERSAL">{T("রিপোর্ট করা রিভার্সাল","Reported reversal")}</option></select></label>
        <label>{T("লেনদেনের দিক","Direction")} <select value={line.direction}
          onChange={e=>updateLine(i,{direction:e.target.value as Direction})}>
          <option value="IN">{T("ইন","In")}</option><option value="OUT">{T("আউট","Out")}</option></select></label>
        <label>{T("পরিমাণ ৳","Amount ৳")} <input required inputMode="decimal" placeholder="120.50"
          value={line.amountTaka} onChange={e=>updateLine(i,{amountTaka:e.target.value})}/></label>
         {line.entryKind==='POSTED'&&<label>{T('প্রোভাইডার ফি (শুধু evidence) ৳','Provider fee (evidence only) ৳')}
           <input inputMode="decimal" required value={line.feeTaka}
             onChange={e=>updateLine(i,{feeTaka:e.target.value})}/></label>}
         {line.entryKind==='FAILED'&&<label>{T('ব্যর্থতার কোড','Reported failure code')}
           <input required minLength={3} maxLength={80} value={line.failureCode}
             onChange={e=>updateLine(i,{failureCode:e.target.value})}/></label>}
        <label>{T("স্টেটমেন্টের তারিখ","Statement date")} <input type="date" required value={line.settledOn}
          onChange={e=>updateLine(i,{settledOn:e.target.value})}/></label>
        {line.entryKind==='REVERSAL'&&<label>{T("যে রেফারেন্সটি রিভার্স হয়েছে","Reverses reference")} <input required value={line.reversesReference}
          onChange={e=>updateLine(i,{reversesReference:e.target.value})}/></label>}
        <button type="button" className="secondary" disabled={lines.length===1||busy}
          aria-label={T('স্টেটমেন্টের সারি বাদ দিন ','Remove statement row ')+(i+1)}
          onClick={()=>setLines(old=>old.filter((_,index)=>index!==i))}><Trash2 size={16}/> {T("বাদ","Remove")}</button>
      </div>)}
      <div className="g13-actions">
        <button type="button" className="secondary" disabled={lines.length>=250||busy}
          onClick={()=>setLines(old=>[...old,newLine(periodEnd)])}><Plus size={16}/> {T("সারি যোগ করুন","Add line")}</button>
        <button type="submit" className="primary" disabled={!active||busy}>
          <ShieldCheck size={16}/> {T("অযাচাইকৃত স্টেটমেন্ট সংরক্ষণ","Save unverified statement")}
        </button>
      </div>
    </form>}
  </section>;
}
