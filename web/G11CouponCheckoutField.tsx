import React,{useEffect,useState} from 'react';
import {formatBDT} from '../src/money.js';
import {useLanguage} from './i18n.js';
import './g11-coupon-checkout.css';
export type G11CheckoutLine=Readonly<{
  description:string;quantity:string;unitPriceMinor:number;productId?:string;
}>;
export type G11CheckoutQuote=Readonly<{
  code:string;discountMinor:number;subtotalMinor:number;signature:string;
}>;
type Props={
  shopId:string;customerId:string|null;lines:G11CheckoutLine[];
  signature:string;subtotalMinor:number|null;manualDiscountActive:boolean;
  taxEnabled:boolean;locked:boolean;
  code:string;onCode:(x:string)=>void;
  quote:G11CheckoutQuote|null;onQuote:(x:G11CheckoutQuote|null)=>void;
};
export function G11CouponCheckoutField(props:Props){
  const {language}=useLanguage(),bn=language==='bn';
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    setEnabled(false);setError('');
    const controller=new AbortController();
    void fetch('/api/shops/'+encodeURIComponent(props.shopId)+'/g11/coupons/status',{
      credentials:'same-origin',signal:controller.signal,cache:'no-store',
      headers:{'x-ozzyl-client':'1','accept':'application/json'}
    }).then(async r=>{
      if(!r.ok)throw Error('unavailable');
      return await r.json() as {postingEnabled:boolean};
    }).then(x=>{if(!controller.signal.aborted)setEnabled(x.postingEnabled);})
      .catch(()=>{if(!controller.signal.aborted)setEnabled(false);});
    return()=>controller.abort();
  },[props.shopId]);
  if(!enabled)return null;
  const applied=props.quote?.signature===props.signature&&
    props.quote.code===props.code?props.quote:null;
  const ready=props.customerId&&props.subtotalMinor&&props.subtotalMinor>0&&
    !props.manualDiscountActive&&!props.taxEnabled;
  async function apply(){
    if(busy||!ready)return;
    setBusy(true);setError('');props.onQuote(null);
    try{
      const r=await fetch('/api/shops/'+encodeURIComponent(props.shopId)+'/g11/coupons/quote',{
        method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},
        body:JSON.stringify({customerId:props.customerId,
          couponCode:props.code,lines:props.lines})
      });
      const data=await r.json().catch(()=>null) as {
        code?:string;message?:string;eligible?:boolean;discountMinor?:string;
        subtotalMinor?:number;notFinal?:boolean
      }|null;
      if(!r.ok)throw Error(data?.message??'Coupon preview failed');
      if(!data?.eligible||data.notFinal!==true||
        data.code!==props.code||data.subtotalMinor!==props.subtotalMinor)
        throw Error(bn?'কুপন বর্তমান বিলে প্রযোজ্য নয়':'Coupon is not valid for this cart');
      const discount=Number(data.discountMinor);
      if(!Number.isSafeInteger(discount)||discount<=0||
        discount>=props.subtotalMinor!)throw Error('Invalid coupon discount');
      props.onQuote({code:props.code,discountMinor:discount,
        subtotalMinor:props.subtotalMinor!,signature:props.signature});
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="g11-coupon-checkout">
    <label htmlFor="g11-coupon-code">{bn?'কুপন কোড':'Coupon code'}</label>
    <div className="g11-coupon-checkout-line">
      <input id="g11-coupon-code" value={props.code} maxLength={32}
        placeholder="SHOP2026" disabled={props.locked||busy}
        onChange={e=>{setError('');props.onQuote(null);
          props.onCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,''));}}/>
      <button className="secondary" type="button" disabled={props.locked||busy||
        !ready||!(/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(props.code))}
        onClick={()=>void apply()}>{busy?(bn?'যাচাই হচ্ছে':'Checking'):
          (bn?'প্রয়োগ করুন':'Apply')}</button>
      {props.code&&<button className="secondary" type="button"
        disabled={props.locked||busy}
        onClick={()=>{props.onQuote(null);props.onCode('');setError('');}}>
        {bn?'মুছুন':'Clear'}</button>}
    </div>
    {!ready&&<small>{bn?
      'কুপন ব্যবহার করতে বিদ্যমান গ্রাহক নির্বাচন করুন, ম্যানুয়াল ছাড় বন্ধ রাখুন এবং Tax OFF রাখুন।':
      'Select an existing customer, remove manual discount and use tax-OFF checkout.'}</small>}
    {error&&<small role="alert" className="g11-coupon-error">{error}</small>}
    {applied&&<p role="status" className="g11-coupon-applied">
      {bn?'সম্ভাব্য ছাড়':'Estimated discount'}: {formatBDT(applied.discountMinor)}
      <small> · {bn?'বিল কনফার্মের সময় সার্ভার আবার যাচাই করবে।':
        'The server will verify again when posting.'}</small>
    </p>}
  </div>;
}
