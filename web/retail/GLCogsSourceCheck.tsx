import React,{useState} from 'react';
type Proof={mode:'COGS_SOURCE_ADMISSION_ONLY';status:'SOURCE_VERIFIED'|'BLOCKED';
 invoiceId:string;sourceCostMinor:string|null;lineCount:number;eventCount:number;
 blockers:string[];invoiceJournalConfirmed:false;canPostJournal:false;
 inventoryLedgerReconciled:false;returnsCovered:false};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function taka(s:string){
 if(!/^(0|[1-9][0-9]*)$/.test(s))return '—';
 const n=BigInt(s);return '৳'+(n/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',')+
   '.'+(n%100n).toString().padStart(2,'0');
}
export function GLCogsSourceCheck({shopId}:{shopId:string}){
 const [id,setId]=useState(''),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[result,setResult]=useState<Proof|null>(null);
 async function check(){
  if(!uuid.test(id)||busy)return;
  setBusy(true);setResult(null);setError('');
  try{
   const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+
     '/accounting/cogs-source/'+encodeURIComponent(id),{credentials:'same-origin'});
   if(!r.ok)throw Error(r.status===403?'Owner permission নেই।':
      'Original COGS evidence পড়া যায়নি (HTTP '+r.status+')');
   const data=await r.json() as Proof;
   if(data.mode!=='COGS_SOURCE_ADMISSION_ONLY'||data.invoiceId!==id||
      !['SOURCE_VERIFIED','BLOCKED'].includes(data.status)||
      data.canPostJournal!==false||data.invoiceJournalConfirmed!==false||
      data.inventoryLedgerReconciled!==false||data.returnsCovered!==false||
      !Array.isArray(data.blockers)||
      data.status==='SOURCE_VERIFIED'&&(
        data.blockers.length!==0||data.sourceCostMinor===null||!/^[1-9][0-9]*$/.test(data.sourceCostMinor))||
      data.status==='BLOCKED'&&data.sourceCostMinor!==null)
      throw Error('COGS source proof অসম্পূর্ণ। কোনো Cost অনুমান করা হয়নি।');
   setResult(data);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="Original COGS source check">
  <details>
   <summary>Inventory COGS — Original Source Check</summary>
   <p className="g17-fiscal-note">কেবল মূল Sale stock movement, original purchase/GRN অথবা opening cost evidence যাচাই।
    যাচাই না হলে শূন্য Cost বসানো হবে না। এটিতে Journal Posting বা Inventory Ledger পরিবর্তন হয় না।</p>
   <label>Invoice ID (UUID)
    <input aria-label="COGS invoice ID" value={id} maxLength={36} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
     onChange={e=>{setId(e.target.value.trim().toLowerCase());setResult(null);setError('');}}/>
   </label>
   <div className="g17-fiscal-actions">
    <button type="button" disabled={!uuid.test(id)||busy} onClick={()=>void check()}>
     {busy?'যাচাই হচ্ছে…':'Verify Original COGS Source'}
    </button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {result&&<div aria-label="COGS proof result">
    <p role="status">{result.status==='SOURCE_VERIFIED'?'Original source evidence মিলেছে':'Original source evidence অসম্পূর্ণ'}</p>
    {result.sourceCostMinor!==null&&<p>যাচাইকৃত Source Cost: {taka(result.sourceCostMinor)}</p>}
    <p>Invoice Lines: {result.lineCount} · Stock Movements: {result.eventCount}</p>
    {result.blockers.length>0&&<p>কারণ: {result.blockers.join(', ')}</p>}
    <p className="g17-fiscal-note">Invoice Journal নিশ্চিত নয় · Inventory Ledger reconcile হয়নি ·
     Return accounting অন্তর্ভুক্ত নয় · Journal Posting: OFF</p>
   </div>}
  </details>
 </section>;
}
