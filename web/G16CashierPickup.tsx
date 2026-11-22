import React,{useEffect,useRef,useState} from 'react';
import {orderApi,dhakaDate,newOrderKey,OrderRequestError} from './order-delivery-api.js';
import {useLanguage} from './i18n.js';
type Line={invoiceId:string;invoiceNumber:string;invoiceLineId:string;description:string;locationName:string;remainingQuantity:string};
type Body={branchId:string;handedOverOn:string;items:{invoiceLineId:string;quantity:string}[]};
export default function G16CashierPickup({shopId,active}:{shopId:string;active:boolean}){
 const {language}=useLanguage(),bn=language==='bn';
 const [branches,setBranches]=useState<{id:string;name:string}[]>([]),[branch,setBranch]=useState('');
 const [ready,setReady]=useState<boolean|null>(null),[lines,setLines]=useState<Line[]>([]);
 const [selected,setSelected]=useState(''),[qty,setQty]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [refresh,setRefresh]=useState(0);
 const attempt=useRef<{key:string;invoiceId:string;body:Body}|null>(null),inFlight=useRef(false);
 const locked=busy||!!attempt.current;
 useEffect(()=>{let live=true;setReady(null);setBranches([]);setBranch('');setError('');
   void orderApi<{cashierRemotePickupReady?:boolean;locations:{branchId:string|null;branchName?:string;active:boolean;branchActive?:boolean;kind:string}[]}>(shopId,'/inventory-locations')
   .then(r=>{if(!live)return;setReady(r.cashierRemotePickupReady===true);setBranches([...new Map(r.locations.filter(l=>l.branchId&&l.active&&l.branchActive!==false&&l.kind==='SALEABLE').map(l=>[l.branchId!,{id:l.branchId!,name:l.branchName??l.branchId!}])).values()]);})
   .catch(e=>{if(live){setReady(false);setError((e as Error).message);}});
   return()=>{live=false;};},[shopId]);
 useEffect(()=>{let live=true;setLines([]);setSelected('');setQty({});
   if(ready&&branch&&active)void orderApi<{branchId:string;items:Line[]}>(shopId,'/branch-pickups?branchId='+encodeURIComponent(branch))
     .then(r=>{if(live){if(r.branchId!==branch)throw Error('Pickup branch mismatch');setLines(r.items);}}).catch(e=>{if(live)setError((e as Error).message);});
   return()=>{live=false;};},[shopId,ready,branch,active,refresh]);
 async function submit(e:React.FormEvent){
   e.preventDefault();if(inFlight.current||!active)return;inFlight.current=true;setBusy(true);setError('');setNotice('');
   try{
     if(!attempt.current){
       const selectedLines=lines.filter(l=>l.invoiceId===selected);
       const items=selectedLines.filter(l=>Number(qty[l.invoiceLineId])>0).map(l=>({invoiceLineId:l.invoiceLineId,quantity:qty[l.invoiceLineId]}));
       if(!items.length||items.some(i=>!/^[1-9][0-9]{0,6}$/.test(i.quantity)||Number(i.quantity)>Number(selectedLines.find(l=>l.invoiceLineId===i.invoiceLineId)?.remainingQuantity)))
         throw Error(bn?'সঠিক হস্তান্তরের পরিমাণ দিন।':'Enter valid pickup quantities.');
       attempt.current={key:newOrderKey(),invoiceId:selected,body:{branchId:branch,handedOverOn:dhakaDate(),items}};
     }
     const a=attempt.current;
     const r=await orderApi<{invoiceId:string;branchId:string;handoverId:string;items:Body['items']}>(shopId,'/branch-pickups/'+encodeURIComponent(a.invoiceId)+'/handovers',{method:'POST',body:a.body,key:a.key});
     if(r.invoiceId!==a.invoiceId||r.branchId!==a.body.branchId||!r.handoverId||JSON.stringify(r.items)!==JSON.stringify(a.body.items))throw Error('Original pickup receipt not verified');
     attempt.current=null;setNotice(bn?'হস্তান্তর সংরক্ষিত হয়েছে।':'Pickup recorded.');setRefresh(n=>n+1);
   }catch(e){
     if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==409)attempt.current=null;
     setError((e as Error).message);
   }finally{setBusy(false);inFlight.current=false;}
 }
 const orders=[...new Map(lines.map(l=>[l.invoiceId,l.invoiceNumber])).entries()];
 return <section className="retail-section">
   <div className="heading"><div><h1>{bn?'শাখা থেকে পণ্য হস্তান্তর':'Branch pickup'}</h1><p>{bn?'শুধু অনুমোদিত শাখার রিজার্ভ করা পণ্য। টাকা গ্রহণ বা রিফান্ড এখানে করা হয় না।':'Only reserved stock in your authorized branches. No collection or refund here.'}</p></div></div>
   {ready===false&&<p role="alert">{bn?'Pickup সুবিধা সক্রিয় নয়।':'Pickup is not enabled.'}</p>}
   {ready&&<form onSubmit={submit}>
     <label>{bn?'হস্তান্তরের শাখা':'Pickup branch'}<select disabled={locked||!active} value={branch} onChange={e=>{setBranch(e.target.value);setError('');setNotice('');}}><option value="">{bn?'শাখা নির্বাচন করুন':'Select branch'}</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
     <button type="button" disabled={locked||!branch} onClick={()=>setRefresh(n=>n+1)}>{bn?'রিফ্রেশ':'Refresh'}</button>
     <label>{bn?'অর্ডার নম্বর':'Order number'}<select disabled={locked||!active} value={selected} onChange={e=>{setSelected(e.target.value);setQty({});}}><option value="">{bn?'অর্ডার নির্বাচন করুন':'Select order'}</option>{orders.map(([id,n])=><option key={id} value={id}>{n.padStart(6,'0')}</option>)}</select></label>
     {branch&&orders.length===0&&<p>{bn?'কোনো অনুমোদিত রিজার্ভ নেই।':'No authorized reservations.'}</p>}
     {lines.filter(l=>l.invoiceId===selected).map(l=><label key={l.invoiceLineId}>{l.description} — {l.locationName} ({bn?'বাকি':'Remaining'} {l.remainingQuantity})<input type="number" min="0" max={l.remainingQuantity} step="1" disabled={locked||!active} value={qty[l.invoiceLineId]??''} onChange={e=>setQty(v=>({...v,[l.invoiceLineId]:e.target.value}))}/></label>)}
     <button type="submit" className="primary" disabled={!active||busy||(!selected&&!attempt.current)}>{attempt.current?(bn?'আগের অনুরোধ পুনরায় যাচাই':'Retry original pickup'):(bn?'হস্তান্তর নিশ্চিত করুন':'Confirm pickup')}</button>
   </form>}
   {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
