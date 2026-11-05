import React from 'react';
import {Check, FileText, Palette} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import type {PrintPaper,ReceiptTemplate} from './StoreTools.js';

/** Only presentation data from the authorized server receipt API; no recalculation or mutations. */
export type PrintableInvoice={
  number:string;issuedAt:string;status:string;totalMinor:number;
  storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:string|null;footer:string;
  lines:{description:string;quantity:string;unitPriceMinor:number;lineTotalMinor:number}[];
  payments:{method:string;amountMinor:number}[];
};
export const invoiceStyles:{value:ReceiptTemplate;label:string;description:string;color:boolean}[]=[
  {value:'classic',label:'Classic Receipt',description:'সাদা-কালো, থার্মাল উপযোগী',color:false},
  {value:'minimal',label:'Minimal Clean',description:'কম কালি, সব কাগজে',color:false},
  {value:'modern',label:'Modern Bold',description:'স্পষ্ট টোটাল ও হেডার',color:false},
  {value:'ledger',label:'Ledger Table',description:'হিসাবের খাতা-স্টাইল',color:false},
  {value:'blue',label:'Executive Blue',description:'প্রিমিয়াম নীল ডিজাইন',color:true},
  {value:'emerald',label:'Emerald Accent',description:'সবুজ ব্র্যান্ডিং',color:true}
];
export const previewInvoice:PrintableInvoice={
  number:'000125',issuedAt:'2026-11-05T10:24:00+06:00',status:'POSTED',totalMinor:79500,
  storeName:'আপনার দোকান',storeAddress:'প্রধান সড়ক, বাংলাদেশ',storePhone:'01700-000000',
  storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন।',
  lines:[
    {description:'প্রিমিয়াম চা ৫০০ গ্রাম',quantity:'2',unitPriceMinor:28000,lineTotalMinor:56000},
    {description:'বিস্কুট',quantity:'3',unitPriceMinor:4500,lineTotalMinor:13500},
    {description:'চিনি ১ কেজি',quantity:'1',unitPriceMinor:10000,lineTotalMinor:10000}
  ],payments:[{method:'CASH',amountMinor:79500}]
};
const paidType=(s:string)=>s==='CASH'?'নগদ':s==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':'ব্যাংক';
const dateText=(value:string)=>new Date(value).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});

export function InvoicePaper({bill,template,paper}:{bill:PrintableInvoice;template:ReceiptTemplate;paper:PrintPaper}){
  const thermal=paper==='POS58'||paper==='POS80';
  return <article className={'receipt-paper invoice-paper template-'+template+(thermal?' invoice-thermal':'')} aria-label={invoiceStyles.find(x=>x.value===template)?.label+' ইনভয়েস'}>
    <div className="receipt-band"><span>SALES INVOICE</span><span>#{bill.number}</span></div>
    <header className="r-header">
      {bill.storeLogoDataUrl&&<img className="receipt-logo" src={bill.storeLogoDataUrl} alt="দোকানের লোগো"/>}
      <strong>{bill.storeName}</strong>
      {bill.storeAddress&&<p>{bill.storeAddress}</p>}
      {bill.storePhone&&<small>ফোন: {bill.storePhone}</small>}
    </header>
    <div className="r-meta"><span><small>বিল নম্বর</small><b>#{bill.number}</b></span><span><small>তারিখ ও সময়</small><b>{dateText(bill.issuedAt)}</b></span></div>
    <div className="invoice-items" role="table" aria-label="বিক্রির পণ্য">
      <div className="r-th" role="row"><span role="columnheader">পণ্য / সেবা</span><span role="columnheader">পরিমাণ</span><span role="columnheader">দর</span><span role="columnheader">মোট</span></div>
      {bill.lines.map((line,i)=><div className="r-line" role="row" key={i}>
        <span role="cell"><strong>{i+1}. {line.description}</strong></span><span role="cell">{line.quantity}</span><span role="cell">{formatBDT(line.unitPriceMinor)}</span><b role="cell">{formatBDT(line.lineTotalMinor)}</b>
      </div>)}
    </div>
    <div className="receipt-summary">
      <div className="r-total"><span>সর্বমোট</span><strong>{formatBDT(bill.totalMinor)}</strong></div>
      {bill.payments.map((payment,i)=><div className="r-pay" key={i}><span>{paidType(payment.method)}</span><strong>{formatBDT(payment.amountMinor)}</strong></div>)}
      <div className="r-pay"><span>পরিশোধিত</span><strong>{formatBDT(Number(bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n)))}</strong></div>
    </div>
    {bill.status==='VOIDED'&&<div className="voidstamp">বাতিল</div>}
    <footer className="r-footer"><span>{bill.footer||'ধন্যবাদ, আবার আসবেন।'}</span><small>Powered by Ozzyl Billing</small></footer>
  </article>;
}
export function InvoiceTemplateGallery({selected,onSelect,defaultValue,compact=false}:{
  selected:ReceiptTemplate;onSelect:(value:ReceiptTemplate)=>void;defaultValue?:ReceiptTemplate;compact?:boolean
}){
  return <section className={'invoice-gallery'+(compact?' gallery-compact':'')} aria-label="ইনভয়েস টেমপ্লেট">
    <div className="gallery-heading"><div><span className="tool-eyebrow"><Palette size={16}/>Invoice Template Studio</span><h2>বিলের ডিজাইন নির্বাচন</h2><p className="tool-muted">চারটি সাদা-কালো এবং দুটি রঙিন ডিজাইন। থার্মাল প্রিন্টে সব ডিজাইন সাদা-কালো হবে।</p></div><span className="gallery-count">৬টি ডিজাইন</span></div>
    <div className="invoice-template-grid">
      {invoiceStyles.map(item=><button key={item.value} type="button"
        className={'invoice-template-choice'+(selected===item.value?' selected':'')}
        aria-pressed={selected===item.value} aria-label={item.label+' নির্বাচন করুন'}
        onClick={()=>onSelect(item.value)}>
        <div className={'template-mini template-'+item.value} aria-hidden="true">
          <div className="mini-brand">{item.value==='blue'||item.value==='emerald'?<FileText size={13}/>:null}<b>OZZYL STORE</b></div>
          <div className="mini-caption">INVOICE · #000125</div>
          <div className="mini-line"><span>Product / Service</span><span>Amount</span></div>
          <div className="mini-line"><span>Premium Tea × 2</span><span>560.00</span></div>
          <div className="mini-line"><span>Biscuits × 3</span><span>135.00</span></div>
          <div className="mini-total">TOTAL <b>৳ 795.00</b></div>
        </div>
        <span className="template-choice-title"><strong>{item.label}</strong>{selected===item.value&&<Check size={16}/>}</span>
        <span className="template-choice-detail">{item.description}</span>
        <span className="template-choice-badges"><em>{item.color?'Color':'B&W'}</em>{defaultValue===item.value&&<em>ডিফল্ট</em>}</span>
      </button>)}
    </div>
  </section>;
}
