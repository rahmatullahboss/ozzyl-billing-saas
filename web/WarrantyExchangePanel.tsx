import React,{useEffect,useMemo,useRef,useState} from 'react';
import type {WarrantyClaim} from '../src/warranty-contract.js';
import type {G16WarrantyFinancialWitness} from '../src/commerce/exchange-g16-warranty-financial-witness.js';
import {g16WarrantyScenario,warrantyWitnessKeys} from '../src/commerce/exchange-g16-warranty-financial-witness.js';
import {persistWarrantyExchangeBeforePost,clearWarrantyExchangeRecoveryPointer} from './warranty-exchange-pending.js';
type API=<T>(shopId:string,path:string,method?:string,body?:unknown,key?:string)=>Promise<T>;
type Terms={frequency:'MONTHLY'|'WEEKLY';firstDueOn:string;installmentCount:number};
type Preview={
 claimId:string;originalInvoiceId:string;originalSerialNumber:string;
 replacementSerialNumber:string;issueBranchId:string;sourceLocationId:string;
 originalEmi:{activePlanId:string|null;currentRevision:number|null;
  signedTerms:Terms|null;ownerReconciliationRequired:boolean};
 financialPosition:G16WarrantyFinancialWitness
};
type Receipt={claimId:string;requestKey:string;scenario:string;
 originalInvoiceId:string;replacementInvoiceId:string;originalReturnId:string;
 replacementSerialUnitId:string;warrantyResolutionEventId:string;
 originalRemainingDueMinor:string;replacementRemainingDueMinor:string;
 internalCreditMinor:string;physicalRefundMinor:string;
 originalEmiPlanId:string|null;replacementEmiPlanId:string|null};
type Location={id:string;name:string;kind:string;active:boolean};
const dhakaDate=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
const taka=(minor:string)=>new Intl.NumberFormat('en-BD',{style:'currency',currency:'BDT'})
 .format(Number(BigInt(minor))/100);
function fromTaka(value:string):string {
 const match=/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(value.trim());
 if(!match)throw Error('Enter a valid amount in taka with up to two decimal places.');
 const amount=BigInt(match[1])*100n+BigInt((match[2]??'').padEnd(2,'0'));
 if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Amount is too large.');
 return amount.toString();
}
export function WarrantyExchangePanel({shopId,claim,api,onComplete,language,onClose}:{
 shopId:string;claim:WarrantyClaim;api:API;onComplete:()=>void;
 language:'bn'|'en';onClose:()=>void
}){
 const bn=language==='bn';
 const [locations,setLocations]=useState<Location[]>([]);
 const [serial,setSerial]=useState(''),[location,setLocation]=useState('');
 const [substitute,setSubstitute]=useState(false);
 const [mode,setMode]=useState<'EQUAL'|'UPGRADE'|'DOWNGRADE'>('EQUAL');
 const [preview,setPreview]=useState<Preview|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [refundAcknowledged,setRefundAcknowledged]=useState(false);
 const [cashRefundShiftId,setCashRefundShiftId]=useState('');
 const [cashRefundReason,setCashRefundReason]=useState('');
 const [cashRefundReference,setCashRefundReference]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [reason,setReason]=useState(''),[resolutionNote,setResolutionNote]=useState('');
 const [emiReason,setEmiReason]=useState('');
 const [terms,setTerms]=useState<Terms>({frequency:'MONTHLY',firstDueOn:dhakaDate(),installmentCount:3});
 const [collection,setCollection]=useState('0'),[collectionMethod,setCollectionMethod]=useState<'MANUAL_BANK'|'MANUAL_MOBILE'|'CASH'>('MANUAL_BANK');
 const [collectionRef,setCollectionRef]=useState(''),[cashShiftId,setCashShiftId]=useState('');
 const [collectionConfirmed,setCollectionConfirmed]=useState(false);
 const [receipt,setReceipt]=useState<Receipt|null>(null);
 const [pending,setPending]=useState<{claimId:string;key:string}|null>(null);
 const inFlight=useRef(false),attempt=useRef<{key:string;body:string}|null>(null);
 const pointerKey='ozzyl:warranty-exchange:'+shopId;
 useEffect(()=>{
  setPreview(null);setError('');setNotice('');setReceipt(null);
  setConfirmed(false);setRefundAcknowledged(false);attempt.current=null;
 },[shopId,claim.id]);
 useEffect(()=>{
  let active=true;
  setLocations([]);
  void fetch('/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations',{
   credentials:'same-origin',headers:{'x-ozzyl-client':'1'}
  }).then(async r=>{if(!r.ok)throw Error('Warehouse locations unavailable');return r.json();})
   .then(r=>{if(active)setLocations((r.locations as Location[]).filter(l=>l.active&&l.kind==='SALEABLE'));})
   .catch(e=>{if(active)setError((e as Error).message);});
  return()=>{active=false;};
 },[shopId]);
 useEffect(()=>{
  let raw:string|null=null;try{raw=localStorage.getItem(pointerKey);}catch{/* browser storage may be disabled */}
  if(!raw){setPending(null);return;}
  try{const p=JSON.parse(raw);if(typeof p.claimId==='string'&&typeof p.key==='string'&&
   /^[0-9a-f-]{36}$/i.test(p.claimId)&&/^[A-Za-z0-9_-]{16,100}$/.test(p.key))
    {setPending(p);return;}}catch{/* discard malformed pointer */}
  setPending(null);
 },[pointerKey]);
 const financial=preview?.financialPosition;
 const actualMode=financial?g16WarrantyScenario(financial):null;
 const funded=financial?BigInt(financial.refundablePaidBackingMinor)>0n:false;
 const payout=financial?BigInt(financial.physicalRefundPossibleMinor)>0n:false;
 const priorPlan=preview?.originalEmi;
 const dueAfter=financial?BigInt(financial.originalRemainingDueAfterMinor):0n;
 const originalEmiAction=priorPlan?.activePlanId?(funded||dueAfter===0n?'CANCEL':'RESCHEDULE'):'NONE';
 const collectionMinor=useMemo(()=>{try{return fromTaka(collection);}catch{return null;}},[collection]);
 const replacementDue=financial&&collectionMinor!==null?
  BigInt(financial.replacementTotalMinor)-BigInt(financial.internalCreditPossibleMinor)-BigInt(collectionMinor):null;
 function invalidate(){
  setPreview(null);setConfirmed(false);setRefundAcknowledged(false);setReceipt(null);
 }
 function clearPending(pointer:{claimId:string;key:string}):boolean{
  if(!clearWarrantyExchangeRecoveryPointer(localStorage,pointerKey,pointer)){
   setError(bn?'রিকভারি কী মুছতে পারেনি। মূল রসিদ যাচাই করে একই কী সংরক্ষণ করুন।':
    'Recovery key could not be removed. Preserve this key and verify the original receipt.');
   return false;
  }
  setPending(null);attempt.current=null;
  return true;
 }
 async function loadPreview(){
  if(inFlight.current||pending)return;
  setBusy(true);setError('');setNotice('');invalidate();
  try{
   if(!serial.trim()||!location)throw Error('Select a replacement serial and saleable warehouse.');
   const qs=new URLSearchParams({replacementSerialNumber:serial.trim(),
    sourceLocationId:location,coveragePolicy:'NEW_SALE_TERMS'});
   if(substitute)qs.set('customerAgreedSubstituteOrUpgrade','true');
   const p=await api<Preview>(shopId,'claims/'+claim.id+'/replacement-preflight?'+qs);
   const s=g16WarrantyScenario(p.financialPosition);
   setPreview(p);setMode(s);
   setTerms(p.originalEmi.signedTerms??{frequency:'MONTHLY',firstDueOn:dhakaDate(),installmentCount:3});
   setEmiReason('');setReason('');setResolutionNote('');
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 async function checkReceipt(){
  if(!pending||inFlight.current)return;
  setBusy(true);inFlight.current=true;setError('');setNotice('');
  try{
   const r=await api<{committed:boolean;receipt?:Receipt}>(shopId,
    'claims/'+pending.claimId+'/exchange-receipt','GET',undefined,pending.key);
   if(r.committed&&r.receipt&&r.receipt.claimId===pending.claimId&&r.receipt.requestKey===pending.key){
    setReceipt(r.receipt);
    const cleared=clearPending(pending);
    onComplete();
    if(cleared)setNotice(bn?'আসল transaction receipt যাচাই হয়েছে।':'Original committed exchange receipt verified.');
   }else setError(bn?'লেনদেনের ফল নিশ্চিত নয়। ইতিহাস যাচাই না করে আবার পাঠাবেন না।':
      'The outcome is not verified. Check history before retrying.');
  }catch(e){setError((e as Error).message);}
  finally{inFlight.current=false;setBusy(false);}
 }
 async function submit(e:React.FormEvent){
  e.preventDefault();if(!preview||busy||inFlight.current)return;
  setError('');setNotice('');
  if(pending){setError('Resolve the previous exchange receipt before submitting.');return;}
  if(!financial||actualMode!==mode){
   setError('Financial quote changed; refresh the source before posting.');return;
  }
  if(!confirmed||reason.trim().length<12||
   resolutionNote.trim().length<12||
   ((originalEmiAction!=='NONE'||(replacementDue!==null&&replacementDue>0n))&&
      emiReason.trim().length<12)){
   setError('Confirm the quote and enter signed reasons (at least 12 characters).');return;
  }
  if(payout&&(!refundAcknowledged||
     !/^[0-9a-f-]{36}$/i.test(cashRefundShiftId)||
     cashRefundReason.trim().length<12||cashRefundReason.trim().length>300||
     cashRefundReference.trim().length<8||cashRefundReference.trim().length>120)){
    setError('Confirm physical customer payout, original OPEN shift and exact reference.');return;
   }
   if(collectionMinor===null||replacementDue===null||replacementDue<0n){
   setError('Collection exceeds the replacement amount or is invalid.');return;
  }
  if(funded&&(!priorPlan?.activePlanId||!priorPlan.currentRevision)){
   setError('Funded exchange requires a signed original EMI plan.');return;
  }
  if(collectionMinor!=='0'&&(!collectionConfirmed||collectionRef.trim().length<8||
     (collectionMethod==='CASH'&&!cashShiftId))){
   setError('Verify actual receipt, reference and cash shift when applicable.');return;
  }
  const agreement=priorPlan?.activePlanId?
    (originalEmiAction==='CANCEL'?
      {action:'CANCEL' as const,planId:priorPlan.activePlanId,reason:emiReason.trim()}:
      {action:'RESCHEDULE' as const,planId:priorPlan.activePlanId,terms,reason:emiReason.trim()}):
    {action:'NONE' as const};
  const body={
    replacementSerialNumber:serial.trim(),sourceLocationId:location,scenario:mode,
    ...(substitute?{customerAgreedSubstituteOrUpgrade:true as const}:{}),
    expectedFinancialPosition:Object.fromEntries(warrantyWitnessKeys.map(k=>[k,financial[k]])),
    expectedOriginalEmiRevision:priorPlan?.currentRevision??null,
    originalEmi:agreement,
    ...(replacementDue>0n?{replacementEmi:{terms,reason:emiReason.trim()}}:{}),
    ...(collectionMinor!=='0'?{actualNewCollection:{
      amountMinor:collectionMinor,method:collectionMethod,receivedOn:dhakaDate(),
      reference:collectionRef.trim(),branchId:preview.issueBranchId,
      ...(collectionMethod==='CASH'?{cashShiftId}:{}),
      ownerConfirmedActuallyReceived:true as const
    }}:{}),
    ...(payout?{cashPayout:{cashShiftId:cashRefundShiftId,
      reason:cashRefundReason.trim(),reference:cashRefundReference.trim(),
      ownerConfirmedPhysicallyDisbursed:true as const}}:{}),
     originalReturnReason:reason.trim(),resolutionNote:resolutionNote.trim(),
    ownerConfirmedExactTerms:true as const
  };
  const encoded=JSON.stringify(body),commandKey=crypto.randomUUID();
  const pointer={claimId:claim.id,key:commandKey};
  try{
   // In-memory state alone cannot recover an uncertain financial outcome
   // after a browser/Android process restart. No durable key = no POST.
   persistWarrantyExchangeBeforePost(localStorage,pointerKey,pointer);
  }catch{
   setError(bn?'এক্সচেঞ্জের রিকভারি কী সংরক্ষণ করা যায়নি। আগের লেনদেনের ইতিহাস যাচাই করুন।':
    'Could not safely store the exchange recovery key. Verify previous transaction history.');
   return;
  }
  attempt.current={body:encoded,key:commandKey};
  setPending(pointer);
  inFlight.current=true;setBusy(true);
  try{
   const r=await api<{committed:boolean;receipt:Receipt}>(shopId,
    'claims/'+claim.id+'/exchange','POST',body,commandKey);
   if(!r.committed||!r.receipt||r.receipt.requestKey!==commandKey)
    throw Error('Transaction is not confirmed. Verify the committed receipt.');
   setReceipt(r.receipt);
   const cleared=clearPending(pointer);
   onComplete();
   if(cleared)setNotice(bn?'ওয়ারেন্টি এক্সচেঞ্জ সম্পন্ন হয়েছে।':'Warranty exchange committed.');
  }catch(e){
   const status=(e as {status?:number}).status;
   // 400/422/403 are definite pre-transaction rejects. Ambiguous failures
   // retain the exact key; never silently submit a second exchange.
   if(status&&[400,401,403,404,422].includes(status))clearPending(pointer);
   setError((e as Error).message);
  }finally{inFlight.current=false;setBusy(false);}
 }
 return <section className="panel warranty-card" aria-label="Warranty exchange">
  <div className="warranty-card-head"><h2>{bn?'ওয়ারেন্টি এক্সচেঞ্জ':'Warranty exchange'}</h2>
   <button type="button" className="secondary" disabled={busy} onClick={onClose}>{bn?'বন্ধ':'Close'}</button></div>
  <p>{claim.productName} · #{claim.invoiceNumber} · {claim.serialNumber}</p>
  {pending&&<aside role="status" className="panel">
   <strong>{bn?'অসম্পূর্ণ রসিদ যাচাই':'Pending transaction verification'}</strong>
   <p>{bn?'নতুন লেনদেন চালু না করে আগের transaction-এর ফল যাচাই করুন।':
    'Do not submit another exchange until the original transaction is verified.'}</p>
   <button className="secondary" type="button" disabled={busy}
    onClick={()=>void checkReceipt()}>{bn?'রসিদ যাচাই':'Verify committed receipt'}</button>
   <p>{bn?'সার্ভার লেনদেন নিশ্চিত না করা পর্যন্ত এই রিকভারি কী মুছবেন না। প্রয়োজনে প্রশাসকের সাহায্যে মূল রসিদ যাচাই করুন।':
    'Keep this recovery key until the original transaction is verified by the server. Contact an administrator if verification remains unavailable.'}</p>
  </aside>}
  {receipt&&<div role="status" className="panel">
   <h3>{bn?'আসল লেনদেনের রসিদ':'Original transaction receipt'}</h3>
   <p>Original invoice: {receipt.originalInvoiceId}</p>
   <p>Replacement invoice: {receipt.replacementInvoiceId}</p>
   <p>Return: {receipt.originalReturnId} · Warranty event: {receipt.warrantyResolutionEventId}</p>
   <p>Internal credit: {taka(receipt.internalCreditMinor)} · Cash paid out: {taka(receipt.physicalRefundMinor)}</p>
   <p>Replacement due: {taka(receipt.replacementRemainingDueMinor)}</p>
  </div>}
  {!receipt&&<form className="warranty-form" onSubmit={e=>void submit(e)}>
   <fieldset disabled={busy||!!pending}>
    <legend>{bn?'সিরিয়াল ও লোকেশন':'Replacement serial and warehouse'}</legend>
    <label>{bn?'নতুন সিরিয়াল / IMEI':'Replacement serial / IMEI'}
     <input required maxLength={120} value={serial}
      onChange={e=>{setSerial(e.target.value);invalidate();}} /></label>
    <label>{bn?'বিক্রয়যোগ্য লোকেশন':'Saleable location'}
     <select required value={location} onChange={e=>{setLocation(e.target.value);invalidate();}}>
      <option value="">Select warehouse</option>
      {locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
     </select></label>
    <label><input type="checkbox" checked={substitute}
      onChange={e=>{setSubstitute(e.target.checked);invalidate();}}/>
      {bn?'ভিন্ন পণ্য / আপগ্রেডে গ্রাহকের সম্মতি আছে':'Customer agreed to substituted / upgraded product'}</label>
    <button className="secondary" type="button" disabled={busy||!serial||!location}
      onClick={()=>void loadPreview()}>{bn?'সঠিক আর্থিক প্রিভিউ দেখুন':'Get exact financial preview'}</button>
   </fieldset>
   {preview&&financial&&<fieldset disabled={busy||!!pending}>
    <legend>{bn?'সঠিক আর্থিক হিসাব':'Authoritative financial preview'}</legend>
    <label>{bn?'এক্সচেঞ্জের ধরন':'Exchange scenario'}
     <select value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setConfirmed(false);}}>
      <option value="EQUAL">Equal</option><option value="UPGRADE">Upgrade</option>
      <option value="DOWNGRADE">Downgrade</option>
     </select></label>
    {mode!==actualMode&&<p role="alert">The selected type does not match the actual quote ({actualMode}).</p>}
    <dl>
     <dt>Original returned value</dt><dd>{taka(financial.returnedCreditMinor)}</dd>
     <dt>Original paid-backed refund entitlement</dt><dd>{taka(financial.refundablePaidBackingMinor)}</dd>
     <dt>Original due released</dt><dd>{taka(financial.originalDueReleasedMinor)}</dd>
     <dt>Internal credit applied</dt><dd>{taka(financial.internalCreditPossibleMinor)}</dd>
     <dt>New replacement price</dt><dd>{taka(financial.replacementTotalMinor)}</dd>
     <dt>Actual cash refund required</dt><dd>{taka(financial.physicalRefundPossibleMinor)}</dd>
    </dl>
    {payout&&<fieldset>
      <legend>{bn?'প্রকৃত নগদ ফেরতের প্রমাণ':'Actual customer cash disbursement'}</legend>
      <p>{bn?'নগদ অর্থ বাস্তবে গ্রাহককে দেওয়া হলে কেবল মূল OPEN Cash Shift দিয়ে পোস্ট করুন।':
       'Post only after the exact cash amount was physically given to the customer from the OPEN shift.'}</p>
      <label>{bn?'খোলা ক্যাশ শিফটের আইডি':'Original OPEN cash shift ID'}
       <input required value={cashRefundShiftId} onChange={e=>{setCashRefundShiftId(e.target.value);setRefundAcknowledged(false);setConfirmed(false);}}/></label>
      <label>{bn?'নগদ ফেরতের কারণ':'Cash refund reason'}
       <textarea required minLength={12} maxLength={300} value={cashRefundReason}
        onChange={e=>{setCashRefundReason(e.target.value);setRefundAcknowledged(false);setConfirmed(false);}}/></label>
      <label>{bn?'নগদ প্রদানের রেফারেন্স':'Physical disbursement reference'}
       <input required minLength={8} maxLength={120} value={cashRefundReference}
        onChange={e=>{setCashRefundReference(e.target.value);setRefundAcknowledged(false);setConfirmed(false);}}/></label>
      <label><input type="checkbox" checked={refundAcknowledged}
       onChange={e=>{setRefundAcknowledged(e.target.checked);setConfirmed(false);}}/>
       {bn?'সঠিক নগদ অর্থ বাস্তবে গ্রাহককে দিয়েছি এবং মূল drawer entry অনুমোদন করছি':
        'I physically disbursed the exact customer cash and authorize the original drawer entry'}</label>
     </fieldset>}
    <label>{bn?'নতুন করে প্রকৃত অর্থ গ্রহণ (টাকা)':'Actual additional money received (BDT)'}
     <input value={collection} inputMode="decimal" onChange={e=>{setCollection(e.target.value);setCollectionConfirmed(false);setConfirmed(false);}}/></label>
    {collectionMinor!==null&&collectionMinor!=='0'&&<>
     <label>{bn?'পেমেন্ট মাধ্যম':'Payment method'}
      <select value={collectionMethod} onChange={e=>{setCollectionMethod(e.target.value as typeof collectionMethod);setCollectionConfirmed(false);setConfirmed(false);}}>
       <option value="MANUAL_BANK">Manual bank</option>
       <option value="MANUAL_MOBILE">Manual mobile</option>
       <option value="CASH">Cash shift</option>
      </select></label>
     <label>{bn?'বাস্তব অর্থপ্রাপ্তির রেফারেন্স':'Actual receipt reference'}
      <input value={collectionRef} minLength={8} maxLength={160} onChange={e=>{setCollectionRef(e.target.value);setCollectionConfirmed(false);setConfirmed(false);}}/></label>
     {collectionMethod==='CASH'&&<label>Cash shift ID
      <input value={cashShiftId} onChange={e=>{setCashShiftId(e.target.value);setCollectionConfirmed(false);setConfirmed(false);}}/></label>}
     <label><input type="checkbox" checked={collectionConfirmed} onChange={e=>{setCollectionConfirmed(e.target.checked);setConfirmed(false);}}/>
      {bn?'এই অর্থ বাস্তবে গ্রহণ করেছি':'I actually received this external payment'}</label>
    </>}
    <p>New installment due: {replacementDue===null||replacementDue<0n?'Invalid':taka(replacementDue.toString())}</p>
    <p>{bn?'পুরোনো স্বাক্ষরিত EMI সমন্বয়':'Original signed EMI adjustment'}: {originalEmiAction}</p>
    {priorPlan?.activePlanId&&<p>Plan {priorPlan.activePlanId} · revision {priorPlan.currentRevision}</p>}
    {(originalEmiAction!=='NONE'||(replacementDue!==null&&replacementDue>0n))&&<>
     <label>{bn?'EMI অনুমোদনের কারণ':'Signed EMI adjustment reason'}
      <textarea minLength={12} maxLength={300} rows={2}
       value={emiReason} onChange={e=>{setEmiReason(e.target.value);setConfirmed(false);}}/></label>
     {(originalEmiAction==='RESCHEDULE'||(replacementDue!==null&&replacementDue>0n))&&<>
      <label>{bn?'কিস্তির সময়কাল':'Installment frequency'}
       <select value={terms.frequency} onChange={e=>{setTerms({...terms,frequency:e.target.value as Terms['frequency']});setConfirmed(false);}}>
        <option value="MONTHLY">Monthly</option><option value="WEEKLY">Weekly</option>
       </select></label>
      <label>{bn?'প্রথম কিস্তি':'First due date'}
       <input type="date" value={terms.firstDueOn}
        onChange={e=>{setTerms({...terms,firstDueOn:e.target.value});setConfirmed(false);}}/></label>
      <label>{bn?'কিস্তির সংখ্যা':'Number of installments'}
       <input type="number" min={1} max={120} value={terms.installmentCount}
        onChange={e=>{setTerms({...terms,installmentCount:Number(e.target.value)});setConfirmed(false);}}/></label>
     </>}
    </>}
    <label>{bn?'পুরোনো পণ্য ফেরতের কারণ':'Original return reason'}
     <textarea required minLength={12} maxLength={300} value={reason}
      onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
    <label>{bn?'সমাধানের নোট':'Warranty resolution note'}
     <textarea required minLength={12} maxLength={300} value={resolutionNote}
      onChange={e=>{setResolutionNote(e.target.value);setConfirmed(false);}}/></label>
    <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
     {bn?'এই সঠিক হিসাব ও EMI সমন্বয় মালিক হিসেবে অনুমোদন করছি':
      'I authorize this exact quote, payment and signed EMI adjustment as owner'}</label>
    <button type="submit" className="primary" disabled={busy||!!pending||(payout&&(!refundAcknowledged||
      !/^[0-9a-f-]{36}$/i.test(cashRefundShiftId)||cashRefundReason.trim().length<12||
      cashRefundReference.trim().length<8))||
     actualMode!==mode||!confirmed||collectionMinor===null||replacementDue===null||replacementDue<0n||
     (originalEmiAction!=='NONE'||replacementDue>0n)&&emiReason.trim().length<12}>
     {busy?(bn?'প্রসেসিং…':'Processing…'):(bn?'একই লেনদেনে এক্সচেঞ্জ পোস্ট করুন':'Post one atomic exchange')}
    </button>
   </fieldset>}
  </form>}
  {error&&<div role="alert" className="alert error">{error}</div>}
  {notice&&<div role="status" className="alert success">{notice}</div>}
 </section>;
}
