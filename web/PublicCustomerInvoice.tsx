import React,{useEffect,useState} from 'react';
import {InvoicePaper,type PrintableInvoice} from './InvoiceTemplates.js';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import {createCustomerInvoicePdf} from './customer-invoice-pdf.js';
import {androidFileExportAvailable,shareAndroidTicketPdf} from './native-file-export.js';
import type {CustomerPublicInvoice} from '../src/customer-invoice-routes.js';
import './customer-public-invoice.css';

const words={
  bn:{title:'ডিজিটাল ইনভয়েস',loading:'ইনভয়েস যাচাই করা হচ্ছে…',invalid:'লিংকটি অবৈধ, মেয়াদোত্তীর্ণ অথবা বাতিল।',
  print:'প্রিন্ট',pdf:'PDF ডাউনলোড',error:'PDF তৈরি করা যায়নি; প্রিন্ট থেকে PDF সংরক্ষণ করুন।',current:'বর্তমান পেমেন্ট অবস্থা',
  original:'বিক্রয়ের সময় অগ্রিম',unknown:'আলাদাভাবে সংরক্ষিত নয়',collected:'মোট জমা',refunded:'ফেরত',
  credit:'সমন্বয়',applied:'অভ্যন্তরীণ এক্সচেঞ্জ ক্রেডিট',released:'এক্সচেঞ্জ ক্রেডিট ফেরত',due:'বকেয়া',emi:'কিস্তির সময়সূচি',privacy:'ইনভয়েস লিংকটি ব্যক্তিগত।',
  number:'কিস্তি',date:'তারিখ',amount:'পরিমাণ',paid:'পরিশোধিত',status:'অবস্থা',method:'পেমেন্ট পদ্ধতি'},
  en:{title:'Digital invoice',loading:'Verifying invoice…',invalid:'This link is invalid, expired or revoked.',
  print:'Print',pdf:'Download PDF',error:'PDF failed; choose Save as PDF from Print.',current:'Current payment status',
  original:'Original down payment',unknown:'Not separately recorded',collected:'Total collected',refunded:'Refunded',
  credit:'Adjustments',applied:'Internal exchange credit applied',released:'Internal exchange credit released',due:'Outstanding',emi:'Installment schedule',privacy:'This invoice link is private.',
  number:'Installment',date:'Date',amount:'Amount',paid:'Paid',status:'Status',method:'Payment method'}
} as const;
const money=(n:number,lang:'bn'|'en')=>new Intl.NumberFormat(lang==='bn'?'bn-BD':'en-BD',{
  style:'currency',currency:'BDT'}).format(n/100);
export function PublicCustomerInvoice(){
  const {language}=useLanguage(),t=words[language];
  const [doc,setDoc]=useState<CustomerPublicInvoice|null>(null);
  const [failed,setFailed]=useState(false),[pdfError,setPdfError]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{
    const parts=window.location.pathname.split('/');
    const shopId=parts.length===3&&parts[1]==='invoice'?parts[2]:'';
    const capability=window.location.hash.slice(1);
    // Remove the sensitive bearer from visible browser history immediately.
    if(capability&&window.history.replaceState)window.history.replaceState(null,'',window.location.pathname);
    if(!shopId||capability.length!==43){setFailed(true);return;}
    const controller=new AbortController();
    void fetch('/api/public/customer-invoices/'+encodeURIComponent(shopId)+'/view',{
      method:'POST',headers:{'Content-Type':'application/json','x-ozzyl-client':'1'},
      body:JSON.stringify({token:capability}),credentials:'omit',cache:'no-store',
      referrerPolicy:'no-referrer',signal:controller.signal
    }).then(async r=>{
      if(!r.ok)throw new Error('Unavailable');
      const body=await r.json() as CustomerPublicInvoice;
      if(!controller.signal.aborted)setDoc(body);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[]);
  async function download(){
    if(!doc||busy)return;setBusy(true);setPdfError(false);
    try{
      const raw=await createCustomerInvoicePdf(doc,language);
      const bytes=new Uint8Array(new ArrayBuffer(raw.byteLength));bytes.set(raw);
      if(androidFileExportAvailable())await shareAndroidTicketPdf(bytes);
      else{
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        const a=document.createElement('a');a.href=url;a.download='invoice-'+doc.invoice.number+'.pdf';
        document.body.append(a);a.click();a.remove();
        window.setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
    }catch{setPdfError(true);}finally{setBusy(false);}
  }
  return <main className="customer-public-invoice">
    <header className="customer-invoice-topbar"><strong>Ozzyl Billing</strong><LanguageSwitcher compact/></header>
    {!doc?<section role={failed?'alert':'status'} className="customer-invoice-state">
      {failed?t.invalid:t.loading}</section>:<>
      <div className="customer-invoice-actions"><h1>{t.title}</h1>
        <div><button disabled={busy} onClick={()=>{if(androidFileExportAvailable())void download();else window.print();}}>
          {androidFileExportAvailable()?language==='bn'?'প্রিন্ট / PDF শেয়ার':'Print / share PDF':t.print}</button>
        <button disabled={busy} onClick={()=>void download()}>{busy?'…':androidFileExportAvailable()?
          language==='bn'?'PDF শেয়ার':'Share PDF':t.pdf}</button></div>
      </div>
      {pdfError&&<p role="alert">{t.error}</p>}
      <div className="customer-invoice-paper">
        <InvoicePaper bill={doc.invoice as unknown as PrintableInvoice} template="classic" paper="A4"/>
      </div>
      <section className="customer-invoice-status">
        <h2>{t.current} — {doc.current.status}</h2>
        <dl>
          <div><dt>{t.original}</dt><dd>{doc.original.initialPaidMinor===null?t.unknown:money(doc.original.initialPaidMinor,language)}</dd></div>
          <div><dt>{t.collected}</dt><dd>{money(doc.current.collectedMinor,language)}</dd></div>
          <div><dt>{t.refunded}</dt><dd>{money(doc.current.refundedMinor,language)}</dd></div>
          <div><dt>{t.credit}</dt><dd>{money(doc.current.creditMinor,language)}</dd></div>
          {doc.current.internalCreditAppliedMinor>0&&<div><dt>{t.applied}</dt><dd>{money(doc.current.internalCreditAppliedMinor,language)}</dd></div>}
          {doc.current.internalCreditReleasedMinor>0&&<div><dt>{t.released}</dt><dd>{money(doc.current.internalCreditReleasedMinor,language)}</dd></div>}
          <div><dt>{t.due}</dt><dd>{money(doc.current.outstandingMinor,language)}</dd></div>
        </dl>
        {doc.current.payments.length>0&&<div className="customer-invoice-table-scroll"><table><thead><tr><th>{t.method}</th><th>{t.date}</th><th>{t.amount}</th></tr></thead><tbody>{doc.current.payments.map((p,i)=><tr key={i}><td>{p.method}</td><td>{p.receivedAt?new Date(p.receivedAt).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}):t.original}</td><td>{money(p.amountMinor,language)}</td></tr>)}</tbody></table></div>}
      </section>
      {doc.installments.length>0&&<section className="customer-invoice-status">
        <h2>{t.emi}</h2><div className="customer-invoice-table-scroll">
          <table><thead><tr><th>{t.number}</th><th>{t.date}</th><th>{t.amount}</th>
            <th>{t.paid}</th><th>{t.due}</th><th>{t.status}</th></tr></thead>
            <tbody>{doc.installments.map(r=><tr key={r.number}><td>{r.number}</td><td>{r.dueOn}</td>
            <td>{money(r.amountMinor,language)}</td><td>{money(r.paidMinor,language)}</td>
            <td>{money(r.remainingMinor,language)}</td><td>{r.status}</td></tr>)}</tbody></table>
        </div>
      </section>}
      <footer className="customer-invoice-footer">{t.privacy}</footer>
    </>}
  </main>;
}
