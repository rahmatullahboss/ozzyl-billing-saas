import React,{useEffect,useRef,useState} from 'react';
import {takaToMinor} from '../src/money.js';
import type {BatchPriceSuggestion} from './pharmacy-batch-draft-split.js';
const money=(minor:string)=>{const n=BigInt(minor);return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');};

type BatchPriceLine={quantity:string;unitPriceMinor:string;batchIds:string[]};
type PriceQuote=BatchPriceSuggestion & {
 productId:string;locationId:string;sellingUnitId:string|null;factor:string;
 configuredPriceMinor:string;totalMinor:string;unknownMrpQuantity:string;
 requiresPriceChange:boolean;mixedPrice:boolean;requiresManualReview:boolean;
 advisoryOnly:true;saleAllowed:false;
 lines:BatchPriceLine[];
 allocations:{batchId:string;expiresOn:string;quantity:string;baseUnits:string;ceilingMinor:string|null;suggestedUnitPriceMinor:string}[];
};

/** A separate read-only cashier aid. It never writes an invoice or adjusts price. */
export function PharmacyBatchPricePreview({shopId,productId,locationId,quantity,sellingUnitId,price,disabled=false,language='bn',onApply}:{
 shopId:string;productId:string;locationId:string;quantity:string;sellingUnitId?:string;price:string;disabled?:boolean;language?:string;onApply?:(quote:BatchPriceSuggestion)=>void;
}){
 const [quote,setQuote]=useState<PriceQuote|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const serial=useRef(0);
 const fingerprint=[shopId,productId,locationId,quantity,sellingUnitId??'',price].join('|');
 const [confirmedFor,setConfirmedFor]=useState<string|null>(null);
 useEffect(()=>{serial.current++;setQuote(null);setError('');setLoading(false);setConfirmedFor(null);},[fingerprint]);
 async function preview(){
  const run=++serial.current;setLoading(true);setQuote(null);setError('');
  try{
   const requested=takaToMinor(price);
   if(!Number.isSafeInteger(requested)||requested<=0||requested>10000000000)throw Error('INVALID_REQUESTED_PRICE');
   const p=new URLSearchParams({productId,locationId,quantity,requestedUnitPriceMinor:String(requested),...(sellingUnitId?{sellingUnitId}:{})});
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/pharmacy/price-quote?'+p.toString(),{
    method:'GET',credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
   const data=await response.json().catch(()=>({}));
   if(run!==serial.current)return;
   if(!response.ok)throw Error(typeof data.code==='string'?data.code:'QUOTE_UNAVAILABLE');
   if(data.advisoryOnly!==true||data.saleAllowed!==false||data.productId!==productId||
     data.locationId!==locationId||data.sellingUnitId!==(sellingUnitId??null)||
     data.configuredPriceMinor!==String(requested)||
     !Array.isArray(data.allocations)||!Array.isArray(data.lines)||data.lines.length>100||
     !/^\d{1,12}$/.test(String(data.totalMinor))||
     data.lines.some((l:BatchPriceLine)=>!/^\d{1,12}$/.test(String(l.unitPriceMinor))||
       !/^[1-9]\d{0,8}$/.test(String(l.quantity))||!Array.isArray(l.batchIds)))
    throw Error('QUOTE_UNTRUSTED');
   setQuote(data as PriceQuote);setConfirmedFor(fingerprint);
  }catch(e){if(run===serial.current)setError(e instanceof Error?e.message:'QUOTE_UNAVAILABLE');}
  finally{if(run===serial.current)setLoading(false);}
 }
 const fresh=confirmedFor===fingerprint&&quote!==null;
 return <details className="pharmacy-batch-price-preview" data-testid="pharmacy-batch-price-preview">
  <summary>{language==='bn'?'Pharmacy ব্যাচের মূল্য যাচাই (Owner)':'Pharmacy batch pricing (Owner)'}</summary>
  <button type="button" disabled={disabled||loading||!/^[1-9]\d{0,8}$/.test(quantity)}
   onClick={()=>void preview()}>{loading?(language==='bn'?'যাচাই হচ্ছে…':'Checking…'):
    (language==='bn'?'FEFO ব্যাচের দাম দেখুন':'Check FEFO batch prices')}</button>
  {error&&<small role="alert">{language==='bn'?'ব্যাচ মূল্য যাচাই হয়নি: ':'Batch quote unavailable: '}{error}</small>}
  {fresh&&<div role="status">
   <strong>{language==='bn'?'শুধু মূল্য-পরামর্শ · বিল নয়':'Price guidance only · not a sale'}</strong>
   <p>{language==='bn'?'সম্ভাব্য মোট: ':'Suggested total: '}{money(quote.totalMinor)}
     {quote.mixedPrice?(language==='bn'?' · একাধিক ব্যাচ মূল্য':' · mixed batch prices'):''}</p>
   <ul>{quote.lines.map((line,i)=><li key={i}>{line.quantity} × {money(line.unitPriceMinor)}
     {' · '}{language==='bn'?'ব্যাচ':'batches'}: {line.batchIds.map(id=>id.slice(0,8)).join(', ')}</li>)}</ul>
   {onApply&&!disabled&&!sellingUnitId&&!quote.requiresManualReview&&quote.unknownMrpQuantity==='0'&&
     quote.lines.length>0&&quote.lines.length<=50&&
     <button type="button" onClick={()=>onApply(quote)}>{language==='bn'?'প্রস্তাবিত দাম ও লাইন ড্রাফটে বসান':'Apply suggested split to draft'}</button>}
   {quote.requiresPriceChange&&<p role="alert">{language==='bn'?'বর্তমান দামে সব ব্যাচ বিক্রি করা যাবে না। সংশ্লিষ্ট ব্যাচের সীমা মেনে সঠিক বিলের লাইন নির্ধারণ করুন।':'Current price may exceed a batch limit. Review invoice lines before checkout.'}</p>}
   {quote.requiresManualReview&&<p role="alert">{language==='bn'?'কিছু ব্যাচের MRP অজানা বা মূল্য শূন্য; ম্যানুয়াল যাচাই প্রয়োজন।':'Unknown batch MRP or zero suggestion; manual review required.'}</p>}
   <small>{language==='bn'?'এটি বর্তমান ইনপুট মূল্যের ভিত্তিতে সীমিত পরামর্শ; অন্য ইউনিট/ডিসকাউন্ট বা ডেলিভারির মূল্য-অনুমোদন নয়। স্টক সংরক্ষণ করে না। বিল দেওয়ার সময় সার্ভার আবার প্রকৃত FEFO ব্যাচ ও দাম যাচাই করবে।':'This advice caps your entered draft price; it is not a discount or delivery authorization. No stock is reserved. Canonical FEFO checks again at checkout.'}</small>
  </div>}
 </details>;
}
