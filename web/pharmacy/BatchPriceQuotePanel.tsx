import React,{useEffect,useState} from 'react';
type Quote={productId:string;locationId:string;factor:string;configuredPriceMinor:string;totalMinor:string;unknownMrpQuantity:string;requiresManualReview:boolean;advisoryOnly:true;saleAllowed:false;lines:{quantity:string;unitPriceMinor:string;batchIds:string[]}[]};
const money=(v:string)=>'৳'+(BigInt(v)/100n).toString()+'.'+(BigInt(v)%100n).toString().padStart(2,'0');
export function BatchPriceQuotePanel({shopId,productId,locationId,locationName}:{shopId:string;productId:string;locationId:string;locationName:string}){
 const [quantity,setQuantity]=useState('1'),[requested,setRequested]=useState<{quantity:string}|null>(null),[quote,setQuote]=useState<Quote|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  if(requested===null)return;
  const controller=new AbortController();setBusy(true);setQuote(null);setError('');
  const params=new URLSearchParams({productId,locationId,quantity:requested.quantity});
  void fetch('/api/shops/'+encodeURIComponent(shopId)+'/pharmacy/price-quote?'+params,{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'x-ozzyl-client':'1'}})
   .then(async response=>{const result=await response.json();if(!response.ok)throw Error(result?.code??'PRICE_QUOTE_FAILED');
    if(result?.productId!==productId||result?.locationId!==locationId||result?.advisoryOnly!==true||result?.saleAllowed!==false||result?.factor!=='1'||!Array.isArray(result.lines)||!/^[0-9]+$/.test(result.configuredPriceMinor)||!/^[0-9]+$/.test(result.totalMinor)||result.lines.some((l:Quote['lines'][number])=>!/^[0-9]+$/.test(l.quantity)||!/^[0-9]+$/.test(l.unitPriceMinor)))throw Error('PRICE_QUOTE_INVALID_RESPONSE');
    if(!controller.signal.aborted)setQuote(result);
   }).catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return ()=>controller.abort();
 },[shopId,productId,locationId,requested]);
 return <section className="pharmacy-price-quote" aria-label="Batch price preview">
  <h4>ব্যাচ অনুযায়ী মূল্য / Batch price preview</h4>
  <p>{locationName} · PCS · FEFO</p>
  <p>শুধু মূল্য যাচাই; বিল, রিজার্ভেশন বা স্টক পরিবর্তন হবে না।</p>
  <label>পিস সংখ্যা / Pieces<input type="number" min={1} max={999999999} step={1} value={quantity} disabled={busy} onChange={e=>{setQuantity(e.target.value);setRequested(null);setQuote(null);setError('');}}/></label>
  <button className="secondary" type="button" disabled={busy||!(/^[1-9][0-9]{0,8}$/).test(quantity)} onClick={()=>{setRequested(null);setQuote(null);setError('');setRequested({quantity});}}>মূল্য দেখুন / Preview price</button>
  {busy&&<p role="status">Calculating…</p>}
  {error&&<p role="alert">{error}</p>}
  {quote&&<div role="status">
   <p>Configured price: {money(quote.configuredPriceMinor)} / PCS</p>
   {quote.lines.map((line,i)=><p key={i}>{line.quantity} × {money(line.unitPriceMinor)}</p>)}
   <p><strong>প্রস্তাবিত মোট / Suggested total: {money(quote.totalMinor)}</strong></p>
   {quote.requiresManualReview&&<p>Manual review required — unknown or non-saleable price evidence. Unknown MRP quantity: {quote.unknownMrpQuantity}</p>}
   <small>এটি চূড়ান্ত বিক্রয়ের অনুমোদন নয়। স্টক পরিবর্তন হলে নতুন করে যাচাই করুন।</small>
  </div>}
 </section>;
}
