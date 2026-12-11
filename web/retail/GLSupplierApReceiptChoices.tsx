import React,{useEffect,useRef,useState} from 'react';
import './gl-fiscal-calendar.css';
type Cursor={beforeAt:string;beforeId:string};
type Receipt={receiptId:string;receivedAt:string;originalMinor:string};
type Reply={mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY';items:Receipt[];
 nextCursor:Cursor|null;journalPostingEnabled:false;
 bankSettlementVerified:false;canPostJournal:false};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const integer=/^(0|[1-9][0-9]*)$/;
function valid(r:Reply){
 if(r.mode!=='SUPPLIER_AP_RECEIPT_CHOICES_READONLY'||
  r.journalPostingEnabled!==false||r.bankSettlementVerified!==false||
  r.canPostJournal!==false||!Array.isArray(r.items)||r.items.length>20)return false;
 const ids=new Set<string>();
 for(const item of r.items){
  if(!uuid.test(item.receiptId)||ids.has(item.receiptId)||
   !integer.test(item.originalMinor)||BigInt(item.originalMinor)>9007199254740991n||
   typeof item.receivedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(item.receivedAt)||
   !Number.isFinite(Date.parse(item.receivedAt)))return false;
  ids.add(item.receiptId);
 }
 if(r.nextCursor!==null&&(!r.nextCursor||r.items.length!==20||
  r.nextCursor.beforeId!==r.items[19].receiptId||
  r.nextCursor.beforeAt!==r.items[19].receivedAt))return false;
 return true;
}
const taka=(minor:string)=>'৳'+(BigInt(minor)/100n).toLocaleString('bn-BD')+
 '.'+(BigInt(minor)%100n).toString().padStart(2,'0');
export function GLSupplierApReceiptChoices({shopId,onSelect}:{
 shopId:string;onSelect:(receiptId:string)=>void
}){
 const [items,setItems]=useState<Receipt[]|null>(null);
 const [next,setNext]=useState<Cursor|null>(null);
 const [page,setPage]=useState(1),[busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[shopId]);
 async function load(cursor:Cursor|null,index:number){
  controller.current?.abort();
  const ac=new AbortController();controller.current=ac;
  setBusy(true);setError('');setItems(null);setNext(null);
  try{
   const q=new URLSearchParams();
   if(cursor){q.set('beforeAt',cursor.beforeAt);q.set('beforeId',cursor.beforeId)}
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/supplier-ap-receipts'+(q.size?'?'+q.toString():''),{
    credentials:'same-origin',headers:{Accept:'application/json'},signal:ac.signal
   });
   if(!response.ok)throw Error(response.status===403?'Owner permission প্রয়োজন':
    'Receipt তালিকা পাওয়া যায়নি (HTTP '+response.status+')');
   const value=await response.json() as Reply;
   if(!valid(value))throw Error('Receipt তালিকার source proof অসম্পূর্ণ।');
   if(ac.signal.aborted)return;
   setItems(value.items);setNext(value.nextCursor);setPage(index);
  }catch(e){
   if(!ac.signal.aborted)setError((e as Error).message);
  }finally{
   if(!ac.signal.aborted)setBusy(false);
  }
 }
 return <section className="gl05bn-picker" role="group" aria-label="Supplier AP receipt choices">
  <div className="g17-fiscal-actions">
   <button type="button" disabled={busy} onClick={()=>void load(null,1)}>
    {busy?'Receipts লোড হচ্ছে…':'Find recent Supplier Receipts'}
   </button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {items!==null&&<div aria-label="Supplier AP receipt selection">
   {items.length===0?<p role="status">এই দোকানে এই পৃষ্ঠায় কোনো Supplier Purchase Receipt নেই।</p>:
    <><p className="g17-fiscal-note">পৃষ্ঠা {page} · শুধু recorded purchase source। Receipt বাছাই করলে verification নিজে থেকে হবে না।</p>
     <ul className="gl05bn-receipt-list">
      {items.map(item=><li key={item.receiptId}>
       <div><strong>Receipt …{item.receiptId.slice(-8)}</strong>
        <small>{new Date(item.receivedAt).toLocaleDateString('bn-BD')} · Original {taka(item.originalMinor)}</small></div>
       <button type="button" className="secondary"
        aria-label={'Use receipt '+item.receiptId}
        onClick={()=>onSelect(item.receiptId)}>Select</button>
      </li>)}
     </ul></>}
   <div className="g17-fiscal-actions">
    {page>1&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>void load(null,1)}>Newest receipts</button>}
    {next&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>void load(next,page+1)}>Older receipts</button>}
   </div>
   <p className="g17-fiscal-note">Bank settlement: NOT VERIFIED · Journal Posting: OFF।</p>
  </div>}
 </section>;
}
