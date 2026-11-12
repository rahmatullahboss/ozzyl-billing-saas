import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from '../web/i18n.js';
import {G11CouponManager} from '../web/G11CouponManager.js';
import {G11CouponCheckoutField,type G11CheckoutQuote} from '../web/G11CouponCheckoutField.js';
import {InvoicePaper,previewInvoice} from '../web/InvoiceTemplates.js';
const uuid=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const shop=uuid(1);
function Page(){
  const params=new URLSearchParams(window.location.search);
  const role=params.get('role')??'owner';
  const [customer,setCustomer]=useState<string|null>(uuid(2));
  const [quantity,setQuantity]=useState('1');
  const [tax,setTax]=useState(false);
  const [manual,setManual]=useState(false);
  const [code,setCode]=useState('');
  const [quote,setQuote]=useState<G11CheckoutQuote|null>(null);
  const lines=[{description:'Synthetic product',quantity,unitPriceMinor:10000}];
  const signature=JSON.stringify({shop,customer,lines,tax,manual});
  return <div style={{maxWidth:760,margin:'auto',padding:8}}>
    {params.get('receipt')==='yes'?
      <InvoicePaper bill={{...previewInvoice,coupon:{
        code:'QA-SAVE',appliedMinor:1000,creditedMinor:1000,
        remainingMinor:0,recordedAt:'2026-11-12T00:00:00Z'
      },discountMinor:1000}} template="classic"
        paper={params.get('paper')==='A4'?'A4':'POS80'}/>:
      <>
        <G11CouponManager shopId={shop} owner={role==='owner'}/>
        <button type="button" onClick={()=>setQuantity('2')}>QA change cart</button>
        <button type="button" onClick={()=>setCustomer(null)}>QA remove customer</button>
        <button type="button" onClick={()=>setTax(true)}>QA enable tax</button>
        <button type="button" onClick={()=>setManual(true)}>QA manual discount</button>
        <G11CouponCheckoutField shopId={shop} customerId={customer}
          lines={lines} signature={signature}
          subtotalMinor={Number(quantity)*10000}
          manualDiscountActive={manual} taxEnabled={tax}
          locked={false} code={code}
          onCode={x=>{setCode(x);setQuote(null);}}
          quote={quote} onQuote={setQuote}/>
        <output data-testid="qa-effective-coupon">{quote?.signature===signature?
          quote.discountMinor:'NONE'}</output>
      </>
    }
  </div>;
}
createRoot(document.getElementById('root')!).render(
  <LanguageProvider><Page/></LanguageProvider>);
