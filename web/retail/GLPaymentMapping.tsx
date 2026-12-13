import React,{useEffect,useRef,useState} from 'react';
import type {OpeningAccount} from '../../shared/gl-opening-draft.js';
import type {PaymentSlot} from '../../src/retail/gl-payment-source.js';

type MappingSlot=PaymentSlot|'SALES_REVENUE'|'SALES_TAX_PAYABLE'|'INVENTORY_ASSET'|'COGS_EXPENSE'|'SUPPLIER_AP_PAYABLE'|'SUPPLIER_REFUND_RECEIVABLE'|'SUPPLIER_RETURN_LOSS'|'SUPPLIER_RETURN_GAIN'|'SALARY_EXPENSE'|'SALARY_PAYABLE'|'SALARY_TAX_PAYABLE'|'SALARY_STATUTORY_PAYABLE'|'SALARY_ADVANCE_RECEIVABLE';
const labels:Record<MappingSlot,string>={
 RECEIVABLE:'গ্রাহক বকেয়া (Receivable)',CASH_RECORDED_CLEARING:'রেকর্ডকৃত নগদ Clearing',
 MANUAL_BANK_CLEARING:'ম্যানুয়াল ব্যাংক Clearing',MANUAL_MOBILE_CLEARING:'মোবাইল ব্যাংকিং Clearing',
 SALES_REVENUE:'বিক্রয় আয় (Revenue)',SALES_TAX_PAYABLE:'বিক্রয় কর প্রদেয় (Tax Payable)',
 INVENTORY_ASSET:'পণ্যের মজুত সম্পদ (Inventory Asset)',COGS_EXPENSE:'বিক্রীত পণ্যের খরচ (COGS Expense)',
 SUPPLIER_AP_PAYABLE:'সরবরাহকারীর পাওনা দায় (Supplier AP — Liability)',
 SUPPLIER_REFUND_RECEIVABLE:'সরবরাহকারীর কাছ থেকে ফেরত পাওনা (Refund Receivable)',
 SUPPLIER_RETURN_LOSS:'সরবরাহকারী ফেরত — মূল্য পার্থক্যের ক্ষতি (Return Loss)',
 SUPPLIER_RETURN_GAIN:'সরবরাহকারী ফেরত — মূল্য পার্থক্যের লাভ (Return Gain)',
 SALARY_EXPENSE:'বেতন ব্যয় (Salary Expense)',SALARY_PAYABLE:'বেতন প্রদেয় (Salary Payable)',SALARY_TAX_PAYABLE:'বেতন থেকে কর্তিত কর প্রদেয়',SALARY_STATUTORY_PAYABLE:'কর্তিত statutory contribution প্রদেয়',SALARY_ADVANCE_RECEIVABLE:'কর্মচারীর অগ্রিম পাওনা (Asset)'
};
const keys=Object.keys(labels) as MappingSlot[];
const extraKeys:MappingSlot[]=['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN'];
const salaryKeys:MappingSlot[]=['SALARY_EXPENSE','SALARY_PAYABLE'];
const classifiedKeys:MappingSlot[]=['SALARY_TAX_PAYABLE','SALARY_STATUTORY_PAYABLE','SALARY_ADVANCE_RECEIVABLE'];
const category=(k:MappingSlot)=>(k==='SALES_REVENUE'||k==='SUPPLIER_RETURN_GAIN')?'REVENUE':(k==='SALES_TAX_PAYABLE'||k==='SUPPLIER_AP_PAYABLE'||k==='SALARY_PAYABLE'||k==='SALARY_TAX_PAYABLE'||k==='SALARY_STATUTORY_PAYABLE')?'LIABILITY':(k==='COGS_EXPENSE'||k==='SUPPLIER_RETURN_LOSS'||k==='SALARY_EXPENSE')?'EXPENSE':'ASSET';
type Slots=Partial<Record<MappingSlot,{accountId:string;accountRevision:string}>>;
type Mapping={requestId:string;revision:string;slots:Slots};
type Reply={mode:'PAYMENT_MAPPING_CONFIG_ONLY';mapping:Mapping|null;staleSlots:MappingSlot[];
 canPostJournal:false;settlementVerified:false;supplierAdjustmentMappingSupported?:boolean;payrollMappingSupported?:boolean;classifiedPayrollMappingSupported?:boolean};
const stable=(slots:Slots)=>JSON.stringify(keys.map(k=>[k,slots[k]?.accountId??null,slots[k]?.accountRevision??null]));
function proof(r:Reply){
 if(r.mode!=='PAYMENT_MAPPING_CONFIG_ONLY'||r.canPostJournal!==false||r.settlementVerified!==false||
   !Array.isArray(r.staleSlots)||r.mapping!==null&&(!/^[1-9][0-9]{0,15}$/.test(r.mapping?.revision)||!r.mapping?.slots))
   throw Error('সার্ভারের Mapping প্রমাণ পাওয়া যায়নি। আবার লোড করুন।');
 return r;
}
export function GLPaymentMapping({shopId,accounts}:{shopId:string;accounts:OpeningAccount[]}){
 const [opened,setOpened]=useState(false),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false);
 const [revision,setRevision]=useState('0'),[slots,setSlots]=useState<Slots>({}),[saved,setSaved]=useState<Slots>({});
 const [supplierAdjustmentMappingSupported,setSupplierAdjustmentMappingSupported]=useState(false);
  const [payrollMappingSupported,setPayrollMappingSupported]=useState(false);
 const [classifiedPayrollMappingSupported,setClassifiedPayrollMappingSupported]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[refresh,setRefresh]=useState(0);
 const retry=useRef<{requestId:string;key:string}|null>(null);
 const visibleKeys=keys.filter(k=>(supplierAdjustmentMappingSupported||!extraKeys.includes(k))&&(payrollMappingSupported||!salaryKeys.includes(k))&&(classifiedPayrollMappingSupported||!classifiedKeys.includes(k)));
 const candidates=(k:MappingSlot)=>accounts.filter(a=>a.kind===category(k)&&a.active);
 const stale=visibleKeys.filter(k=>slots[k]&&!candidates(k).some(a=>a.id===slots[k]!.accountId&&a.revision===slots[k]!.accountRevision));
 const ids=Object.values(slots).map(s=>s!.accountId);
 const dirty=stable(slots)!==stable(saved);
  // Only persisted references count. An unsaved draft never constitutes
  // supplier accounting admission or independent bank settlement.
  const supplierRequired:MappingSlot[]=['INVENTORY_ASSET','SUPPLIER_AP_PAYABLE',
   'CASH_RECORDED_CLEARING',...(supplierAdjustmentMappingSupported?extraKeys:[])];
  const supplierUnconfigured=supplierRequired.filter(k=>{
   const v=saved[k];
   return !v||!candidates(k).some(a=>a.id===v.accountId&&a.revision===v.accountRevision);
  });
  const supplierConfigured=supplierRequired.length-supplierUnconfigured.length;

 async function call(method:'GET'|'PUT',body?:unknown,signal?:AbortSignal){
  const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/all-account-mapping',{
    method,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    body:body===undefined?undefined:JSON.stringify(body),signal});
  if(!r.ok)throw Error(r.status===409?'Mapping বা Account revision পরিবর্তিত হয়েছে। আবার লোড করুন।':'Mapping লোড বা সেভ করা যায়নি (HTTP '+r.status+')');
  return proof(await r.json() as Reply);
 }
 useEffect(()=>{
  if(!opened)return;
  const ac=new AbortController();
  setLoaded(false);setError('');setNotice('');retry.current=null;setSupplierAdjustmentMappingSupported(false);setPayrollMappingSupported(false);setClassifiedPayrollMappingSupported(false);
  void call('GET',undefined,ac.signal).then(r=>{
   if(ac.signal.aborted)return;
   setRevision(r.mapping?.revision??'0');setSlots(r.mapping?.slots??{});setSaved(r.mapping?.slots??{});
   setSupplierAdjustmentMappingSupported(r.supplierAdjustmentMappingSupported===true);setPayrollMappingSupported(r.payrollMappingSupported===true);setClassifiedPayrollMappingSupported(r.classifiedPayrollMappingSupported===true);setLoaded(true);
  }).catch(e=>{if(!ac.signal.aborted)setError(String(e.message??e));});
  return()=>ac.abort();
 },[opened,refresh,shopId]);
 async function save(){
  if(!loaded||busy||!dirty||stale.length||new Set(ids).size!==ids.length)return;
  const key=revision+':'+stable(slots);
  if(retry.current?.key!==key)retry.current={key,requestId:crypto.randomUUID()};
  const requestId=retry.current.requestId;
  setBusy(true);setError('');setNotice('');
  try{
   const adjustments=supplierAdjustmentMappingSupported?{
    SUPPLIER_REFUND_RECEIVABLE:slots.SUPPLIER_REFUND_RECEIVABLE??null,
    SUPPLIER_RETURN_LOSS:slots.SUPPLIER_RETURN_LOSS??null,
    SUPPLIER_RETURN_GAIN:slots.SUPPLIER_RETURN_GAIN??null
   }:{};
   const r=await call('PUT',{requestId,expectedRevision:Number(revision),slots:{...slots,
    SUPPLIER_AP_PAYABLE:slots.SUPPLIER_AP_PAYABLE??null,...adjustments,...(payrollMappingSupported?{SALARY_EXPENSE:slots.SALARY_EXPENSE??null,SALARY_PAYABLE:slots.SALARY_PAYABLE??null}:{}),...(classifiedPayrollMappingSupported?{SALARY_TAX_PAYABLE:slots.SALARY_TAX_PAYABLE??null,SALARY_STATUTORY_PAYABLE:slots.SALARY_STATUTORY_PAYABLE??null,SALARY_ADVANCE_RECEIVABLE:slots.SALARY_ADVANCE_RECEIVABLE??null}:{})}});
   if(!r.mapping||r.mapping.requestId!==requestId||r.mapping.revision!==String(BigInt(revision)+1n)||stable(r.mapping.slots)!==stable(slots))
     throw Error('সেভের নির্ভরযোগ্য প্রমাণ পাওয়া যায়নি। একই অনুরোধ পুনরায় চেষ্টা করুন বা লোড করুন।');
   setRevision(r.mapping.revision);setSaved(r.mapping.slots);setSlots(r.mapping.slots);retry.current=null;
   setNotice('Account Mapping সেভ হয়েছে। কোনো Journal বা Balance তৈরি হয়নি।');
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-opening-draft" aria-label="Payment Account Mapping settings">
  <details onToggle={e=>{if(e.currentTarget.open)setOpened(true);}}>
   <summary>Payment, Sales, Inventory & Supplier AP Account Mapping — Settings</summary>
   <p className="g17-note">পেমেন্ট, বিক্রয় আয়, কর, Inventory, COGS ও Supplier AP-এর জন্য সঠিক শ্রেণির সক্রিয় Account বেছে নিন। Supplier AP আলাদা Liability account হতে হবে; শুধু mapping করলেই Payable Journal বা Bank Payment তৈরি হয় না। গ্রাহক বকেয়ার Account একই থাকবে। খালি রাখলে সেটি অনির্ধারিত। Clearing মানে রেকর্ডকৃত পেমেন্ট, ব্যাংক বা হাতে নগদ যাচাই নয়।</p>
   {payrollMappingSupported&&<p className="g17-note">Salary Expense ও Salary Payable-এর জন্য আলাদা Account নির্বাচন করুন। এটি কেবল mapping; Salary journal-এর জন্য Payroll-এ পৃথক Owner review ও confirmation প্রয়োজন।</p>}
    {supplierAdjustmentMappingSupported&&<p className="g17-note">Supplier Refund-এর জন্য আলাদা Asset account ও Return Gain/Loss-এর জন্য Revenue/Expense account নির্বাচন করুন। কোনো Journal স্বয়ংক্রিয়ভাবে পোস্ট হবে না।</p>}
   {error&&<p role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   {opened&&!loaded&&!error&&<p>Mapping লোড হচ্ছে…</p>}
   {loaded&&<div className="g17-note" role="group" aria-label="Supplier AP mapping readiness">
     <p><strong>Supplier AP mapping প্রস্তুতি: {supplierConfigured}/{supplierRequired.length} saved account যাচাইকৃত।</strong></p>
     {supplierUnconfigured.length>0&&<p>সেটআপ বাকি / account revision অকার্যকর: {supplierUnconfigured.map(k=>labels[k]).join(' · ')}।</p>}
     {supplierUnconfigured.length===0&&<p>প্রয়োজনীয় account reference সংরক্ষিত আছে; এটি কেবল Configuration, আর্থিক posting-এর অনুমোদন নয়।</p>}
     {!supplierAdjustmentMappingSupported&&<p>Supplier Return Gain/Loss ও Refund Receivable mapping এখনো database-এ সমর্থিত নয়।</p>}
     <p>বাস্তব Supplier receipt, journal source reconciliation, অনুমোদিত Return Gain/Loss policy এবং স্বাধীন bank/payment evidence যাচাই না হওয়া পর্যন্ত <strong>Journal Posting: OFF</strong>।</p>
    </div>}
    {loaded&&<div className="g17-form">
    {visibleKeys.map(k=><label key={k}>{labels[k]}
     <select aria-label={'Payment mapping '+k} value={slots[k]?.accountId??''} disabled={busy}
      onChange={e=>{const a=candidates(k).find(a=>a.id===e.target.value);setSlots(old=>{
       const next={...old};if(a)next[k]={accountId:a.id,accountRevision:a.revision};else delete next[k];return next;});
       setNotice('');}}>
      <option value="">অনির্ধারিত</option>
      {slots[k]&&!candidates(k).some(a=>a.id===slots[k]!.accountId)&&<option value={slots[k]!.accountId}>নিষ্ক্রিয় বা অনুপস্থিত Account</option>}
      {candidates(k).map(a=><option key={a.id} value={a.id} disabled={visibleKeys.some(other=>other!==k&&slots[other]?.accountId===a.id)}>{a.code} — {a.name}</option>)}
     </select>
     {stale.includes(k)&&<button type="button" className="secondary" disabled={busy} onClick={()=>{const a=candidates(k).find(a=>a.id===slots[k]?.accountId);setSlots(old=>{const next={...old};if(a)next[k]={accountId:a.id,accountRevision:a.revision};else delete next[k];return next;});}}>Account revision পুনরায় নির্বাচন</button>}
    </label>)}
    <p className="g17-note">নির্ধারিত: {ids.length}/{visibleKeys.length} · Revision: {revision} · Journal Posting: OFF</p>
    <div className="g17-actions"><button type="button" disabled={!dirty||busy||stale.length>0||new Set(ids).size!==ids.length} onClick={()=>void save()}>Mapping Save</button>
    <button type="button" className="secondary" disabled={busy} onClick={()=>{setSlots({});setNotice('');}}>Clear mapping</button></div>
   </div>}
   {opened&&<button type="button" className="secondary" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Reload Mapping</button>}
  </details>
 </section>;
}
