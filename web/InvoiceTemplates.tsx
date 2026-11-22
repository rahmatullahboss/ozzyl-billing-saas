import React from 'react';
import {originalSerialPrintLines} from '../shared/serial-invoice-print.js';
import {originalBatchPrintLines} from '../shared/pharmacy-invoice-print.js';
import {useLanguage,translate,type AppLanguage} from './i18n.js';
import {Check, FileText, Palette} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {receiptUnitDisplay,type SellingUnitInvoiceSnapshot} from './commerce/selling-unit-presentation.js';
import {receiptQrSvgPath} from './receipt-qr.js';
import './retail/refund-receipt.css';
import {PRINT_TEMPLATES,templatesForPaper,resolvedTemplateForPaper,type PrintPaper,type ReceiptTemplate,type PrintTemplateId,type LegacyReceiptTemplate} from '../shared/print-profile-contract.js';

/** Presentation-only data from the authorised invoice API. Amounts are never recalculated for posting. */
export type PrintableInvoice={
  number:string;issuedAt:string;status:string;totalMinor:number;
  trackedOrder?:boolean;customerName?:string|null;customerPhone?:string|null;customerAddress?:string|null;cashierName?:string|null;deliveryStage?:string|null;
  refund?:{amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}|null;
  refunds?:Array<{id:string;amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}>;
  creditEvents?:Array<{amountMinor:number;recordedAt:string;reason:string|null;nonCash:true}>;
  refundRecordedMinor?:number;creditAdjustedMinor?:number;adjustedTotalMinor?:number;netReceivedMinor?:number;dueMinor?:number;
  subtotalMinor?:number;taxMinor?:number;taxRateBps?:number;
  discountMinor?:number;discountMode?:'NONE'|'FIXED'|'PERCENT';discountRateBps?:number;
  coupon?:{code:string;appliedMinor:number;creditedMinor:number;remainingMinor:number;recordedAt:string}|null;
  storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:string|null;footer:string;
  lines:(SellingUnitInvoiceSnapshot&{description:string;lineTotalMinor:number})[];
  payments:{method:string;amountMinor:number}[];
};
export const invoiceStyles:{value:ReceiptTemplate;label:string;description:string;color:boolean}[]=[
  {value:'classic',label:'Timeless Classic',description:'মার্জিত, কেন্দ্রিক ব্র্যান্ড হেডার',color:false},
  {value:'minimal',label:'Nordic Minimal',description:'প্রচুর সাদা জায়গা, পরিষ্কার টাইপোগ্রাফি',color:false},
  {value:'modern',label:'Midnight Modern',description:'প্রিমিয়াম ডার্ক হেডার ও শক্তিশালী টোটাল',color:false},
  {value:'ledger',label:'Heritage Ledger',description:'ফরমাল টেবিল ও অফিসিয়াল ফিল',color:false},
  {value:'blue',label:'Corporate Blue',description:'ইন্টারন্যাশনাল ব্যবসায়িক ডিজাইন',color:true},
  {value:'emerald',label:'Emerald Signature',description:'সফট সবুজ, আধুনিক ব্র্যান্ডিং',color:true}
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
/** Uses the existing well-tested receipt families as a semantic base for the new sizes. */
function familyFor(template:PrintTemplateId):LegacyReceiptTemplate{
  if(/ledger|dense|itemized/.test(template))return 'ledger';
  if(/minimal|clean/.test(template))return 'minimal';
  if(/modern|bold|_pro$/.test(template))return 'modern';
  if(/emerald|retail/.test(template))return 'emerald';
  if(/brand|corporate|executive/.test(template))return 'blue';
  return 'classic';
}
const paperClass=(paper:PrintPaper,template:ReceiptTemplate)=>{
 const id=resolvedTemplateForPaper(paper,template);
 return 'template-'+id+' template-'+familyFor(id)+' paper-'+paper.toLowerCase();
};
const paidType=(s:string,language:AppLanguage)=>s==='CASH'?translate('orders.cash',language):s==='MANUAL_MOBILE'?translate('orders.mobileBank',language):s==='BANK'||s==='MANUAL_BANK'?translate('orders.bank',language):s;
const dateText=(value:string,language:AppLanguage)=>new Date(value).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
const amountPaid=(bill:PrintableInvoice)=>Number(bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n));
const receiptDue=(bill:PrintableInvoice)=>bill.dueMinor??Math.max(0,bill.totalMinor-amountPaid(bill));
const receiptRefunds=(bill:PrintableInvoice)=>bill.refunds??(bill.refund?[{id:'legacy',...bill.refund}]:[]);
function RefundEvidence({bill}:{bill:PrintableInvoice}){
  const {t,language}=useLanguage();
  const refunds=receiptRefunds(bill);
  if(!refunds.length && !(bill.creditAdjustedMinor??0))return null;
  return <div className="receipt-refund-evidence">
    {(bill.creditAdjustedMinor??0)>0&&<><strong>{t('receipt.creditEvidence')}: {formatBDT(bill.creditAdjustedMinor!)}</strong>
      {(bill.creditEvents??[]).map((e,i)=><small key={i}>{dateText(e.recordedAt,language)} · {formatBDT(e.amountMinor)}{e.reason?' · '+e.reason:''}</small>)}</>}
    {refunds.length>0&&<><strong>{t('receipt.refundEvidence')}: {formatBDT(bill.refundRecordedMinor??refunds.reduce((n,e)=>n+e.amountMinor,0))}</strong>
      {refunds.map(r=><small key={r.id}>{dateText(r.recordedAt,language)} · {paidType(r.method,language)} · {formatBDT(r.amountMinor)} · {r.reason}</small>)}
      <small>{t('receipt.refundNotice')}</small></>}
  </div>;
}
const invoiceStatus=(bill:PrintableInvoice,language:AppLanguage)=>{
  if(bill.status==='VOIDED')return translate('receipt.statusVoided',language);
  if(bill.status==='REFUNDED')return translate('receipt.statusRefunded',language);
  return translate(receiptDue(bill)===0?'receipt.statusPaid':bill.trackedOrder?'receipt.statusDue':'receipt.statusRecorded',language);
};
function ReceiptQr({bill}:{bill:PrintableInvoice}){
  const {viewSize,path}=receiptQrSvgPath(bill);
  return <div className="receipt-qr" style={{display:'flex',alignItems:'center',flexDirection:'column',padding:'12px 0 6px',breakInside:'avoid',pageBreakInside:'avoid'}}>
    <svg role="img" aria-label={'Invoice QR '+bill.number} viewBox={'0 0 '+viewSize+' '+viewSize}
      style={{display:'block',width:'34mm',height:'34mm',background:'#fff',shapeRendering:'crispEdges'}}>
      <rect width={viewSize} height={viewSize} fill="#fff"/>
      <path d={path} fill="#000"/>
    </svg>
    <small style={{color:'#111',fontSize:'10px'}}>Invoice QR · #{bill.number}</small>
  </div>;
}
function BrandIdentity({bill}:{bill:PrintableInvoice}){
  const {t,language}=useLanguage();
  return <div className="invoice-brand-identity">
    {bill.storeLogoDataUrl?<img className="receipt-logo" src={bill.storeLogoDataUrl} alt={t('settings.invoiceDesign')}/>:
      <div className="invoice-brand-mark" aria-hidden="true">{bill.storeName.trim().charAt(0)||'O'}</div>}
    <div className="invoice-brand-copy">
      <strong>{bill.storeName}</strong>
      {bill.storeAddress&&<p>{bill.storeAddress}</p>}
      {bill.storePhone&&<small>{t('receipt.phone')}: {bill.storePhone}</small>}
    </div>
  </div>;
}
function CustomerInvoiceInfo({bill}:{bill:PrintableInvoice}){
  const {t,language}=useLanguage();
  if(!bill.customerName&&!bill.customerPhone)return null;
  return <div className="invoice-customer-info">{bill.customerName&&<span>{t('receipt.customer')}: <strong>{bill.customerName}</strong></span>}
    {bill.customerPhone&&<span>{t('receipt.mobile')}: {bill.customerPhone}</span>}{bill.customerAddress&&<span>{t('receipt.address')}: {bill.customerAddress}</span>}</div>;
}
function ItemLines({bill}:{bill:PrintableInvoice}){
  const {t,language}=useLanguage();
  return <div className="invoice-items" role="table" aria-label={t('receipt.itemsDetail')}>
    <div className="r-th" role="row">
      <span role="columnheader">{t('bill.productService')}</span><span role="columnheader">{t('bill.quantity')}</span>
      <span role="columnheader">{t('receipt.unitPrice')}</span><span role="columnheader">{t('bill.total')}</span>
    </div>
    {bill.lines.map((line,i)=><div className="r-line" role="row" key={i}>
      <span role="cell"><strong><small className="invoice-line-index">{String(i+1).padStart(2,'0')}</small>{line.description}</strong>{line.sealedPackGroups?.map(g=><small key={g.physicalId} style={{display:'block',overflowWrap:'anywhere'}}>{g.kind} {g.physicalId} · {g.serialKeys.join(', ')}</small>)}{originalSerialPrintLines(line.originalSerials,language).map((s,j)=><small key={'serial-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}{originalBatchPrintLines(line.originalBatches,language).map((s,j)=><small key={'batch-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}</span>
      <span role="cell">{receiptUnitDisplay(line).quantity}</span><span role="cell">{receiptUnitDisplay(line).price}</span>
      <b role="cell">{formatBDT(line.lineTotalMinor)}</b>
    </div>)}
  </div>;
}
function ThermalInvoice({bill,template,paper}:{bill:PrintableInvoice;template:ReceiptTemplate;paper:PrintPaper}){
  const {t,language}=useLanguage();
  const paid=amountPaid(bill);
  const outstanding=receiptDue(bill);
  const resolved=resolvedTemplateForPaper(paper,template);
  const compact=paper==='POS58';
  const photo=resolved.includes('_photo_');
  return <article className={'receipt-paper invoice-paper '+paperClass(paper,template)+' invoice-thermal thermal-redesign'} aria-label={t('receipt.receipt')}>
    <div className="receipt-band"><span>{photo?(language==='bn'?'বিক্রয় রসিদ':'Sales Receipt'):resolved.endsWith('modern')?'POS / RECEIPT':t('receipt.saleReceipt')}</span><span>#{bill.number}</span></div>
    <header className="r-header">
      {bill.storeLogoDataUrl&&<img className="receipt-logo" src={bill.storeLogoDataUrl} alt={t('settings.invoiceDesign')}/>}
      <strong>{bill.storeName}</strong>
      {bill.storeAddress&&<p>{bill.storeAddress}</p>}
      {bill.storePhone&&<small>{t('receipt.phone')}: {bill.storePhone}</small>}
    </header>
    <div className={photo?'photo-receipt-information':''}><div className="r-meta"><span><small>{t('receipt.billNo')}</small><b>#{bill.number}</b></span>
      <span><small>{t('receipt.issueDate')}</small><b>{dateText(bill.issuedAt,language)}</b></span></div>
    <CustomerInvoiceInfo bill={bill}/>{photo&&bill.cashierName&&<div className="photo-receipt-cashier">{language==='bn'?'ক্যাশিয়ার':'Cashier'}: <strong>{bill.cashierName}</strong></div>}</div>
    <div className="invoice-items thermal-items" role="table" aria-label={t('receipt.itemsDetail')}>
      <div className="r-th" role="row">
        <span role="columnheader">{t('bill.productService')}</span>
        {photo&&!compact&&<><span role="columnheader">{t('bill.quantity')}</span><span role="columnheader">{t('receipt.unitPrice')}</span></>}
        <span role="columnheader">{t('bill.total')} (৳)</span>
      </div>
      {bill.lines.map((line,i)=><div className="r-line thermal-line" role="row" key={i}>
        {photo&&!compact?<div className="photo-item-grid">
          <span className="photo-item-name"><small>{String(i+1).padStart(2,'0')}.</small> <strong>{line.description}</strong></span>
          <span>{receiptUnitDisplay(line).quantity}</span>
          <span>{receiptUnitDisplay(line).price}</span>
          <strong>{formatBDT(line.lineTotalMinor)}</strong>
        </div>:<div className="thermal-line-main">
          <span className="thermal-item-name" role="cell">
            <small className="thermal-line-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</small>
            <strong>{line.description}</strong>
          </span>
          <strong className="thermal-line-amount" role="cell">{formatBDT(line.lineTotalMinor)}</strong>
        </div>}
        {line.sealedPackGroups?.map(g=><small key={g.physicalId} style={{display:'block',overflowWrap:'anywhere'}}>{g.kind} {g.physicalId} · {g.serialKeys.join(', ')}</small>)}
        {originalSerialPrintLines(line.originalSerials,language).map((s,j)=><small key={'serial-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}{originalBatchPrintLines(line.originalBatches,language).map((s,j)=><small key={'batch-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}
        {!photo||compact?<div className="thermal-line-sub">
          <span>{receiptUnitDisplay(line).quantity} × {receiptUnitDisplay(line).price}</span>
        </div>:null}
      </div>)}
    </div>
    <section className="receipt-summary thermal-summary" aria-label={t('receipt.paymentDetails')}>
      {!!bill.discountMinor&&<><div className="r-pay"><span>{t('receipt.subtotal')}</span><strong>{formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+(bill.discountMinor??0))}</strong></div><div className="r-pay receipt-discount"><span>{t('bill.discount')}{bill.discountMode==='PERCENT'?' ('+((bill.discountRateBps??0)/100).toFixed(2)+'%)':''}</span><strong>−{formatBDT(bill.discountMinor)}</strong></div></>}
        {bill.coupon&&<div className="r-pay receipt-coupon" data-testid="receipt-coupon">
          <span>{language==='bn'?'কুপন':'Coupon'}: <b>{bill.coupon.code}</b></span>
          <strong>−{formatBDT(bill.coupon.appliedMinor)}</strong>
        </div>}
        {bill.coupon&&bill.coupon.creditedMinor>0&&<div className="r-pay receipt-coupon-reversal">
          <span>{language==='bn'?'কুপন ছাড় ফেরত':'Coupon discount reversed'}</span>
          <strong>{formatBDT(bill.coupon.creditedMinor)}</strong>
        </div>}
        {!!bill.taxMinor&&<div className="r-pay"><span>{t('receipt.tax')} ({((bill.taxRateBps??0)/100).toFixed(2)}%)</span><strong>{formatBDT(bill.taxMinor)}</strong></div>}
      <div className="r-total"><span>{t('receipt.total')}</span><strong>{formatBDT(bill.totalMinor)}</strong></div>
      {bill.payments.map((payment,i)=><div className="r-pay" key={i}><span>{paidType(payment.method,language)}</span><strong>{formatBDT(payment.amountMinor)}</strong></div>)}
      <div className="r-pay thermal-paid"><span>{t('receipt.originalPaid')}</span><strong>{formatBDT(paid)}</strong></div>
      {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.nonCash')}</span><strong>{formatBDT(bill.creditAdjustedMinor!)}</strong></div>}
      {(bill.refundRecordedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.refunds')}</span><strong>{formatBDT(bill.refundRecordedMinor!)}</strong></div>}
      {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.adjusted')}</span><strong>{formatBDT(bill.adjustedTotalMinor??bill.totalMinor)}</strong></div>}
      {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.netReceived')}</span><strong>{formatBDT(bill.netReceivedMinor??paid)}</strong></div>}
      {outstanding>0&&<div className="r-pay thermal-due"><span>{t('receipt.balance')}</span><strong>{formatBDT(outstanding)}</strong></div>}
      {bill.trackedOrder&&bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED'&&<div className="r-pay"><span>{t('receipt.delivery')}</span><strong>{t('receipt.deliveryPending')}</strong></div>}
    </section>
    <RefundEvidence bill={bill}/>
    {bill.status==='VOIDED'&&<div className="voidstamp">{t('receipt.statusVoided')}</div>}
    <ReceiptQr bill={bill}/>
    <footer className="r-footer"><span>{bill.footer||t('receipt.thanks')}</span>
      <small>{photo?'Powered by Ozzyl Billing':compact?'OZZYL BILLING':'Powered by Ozzyl Billing'}</small></footer>
  </article>;
}
export function InvoicePaper({bill,template,paper}:{bill:PrintableInvoice;template:ReceiptTemplate;paper:PrintPaper}){
  const {t,language,number}=useLanguage();
  if(paper==='POS58'||paper==='POS80')return <ThermalInvoice bill={bill} template={template} paper={paper}/>;
  const paid=amountPaid(bill);
  return <article className={'receipt-paper invoice-paper invoice-premium '+paperClass(paper,template)}
    aria-label={(PRINT_TEMPLATES.find(x=>x.id===resolvedTemplateForPaper(paper,template))?.name||'Sales')+' '+t('receipt.invoice')}>
    <div className="receipt-band"><span>{t('receipt.salesDocument')} <span className="invoice-band-dot">/</span> OZZYL BILLING</span>
      <span className={'invoice-status '+(bill.status==='VOIDED'?'invoice-status-void':bill.status==='REFUNDED'?'refunded':'')}>{invoiceStatus(bill,language)}</span></div>
    <div className="invoice-masthead">
      <header className="r-header"><BrandIdentity bill={bill}/></header>
      <div className="invoice-document-title"><span>{t('receipt.title')}</span><strong>{t('receipt.invoice')}</strong>
        <b>#{bill.number}</b></div>
    </div>
    <div className="r-meta">
      <span><small>{t('receipt.billNo')}</small><b>#{bill.number}</b></span>
      <span><small>{t('receipt.issued')}</small><b>{dateText(bill.issuedAt,language)}</b></span>
      <span><small>{t('receipt.paymentStatus')}</small><b>{invoiceStatus(bill,language)}</b></span>
    </div>
    <CustomerInvoiceInfo bill={bill}/>
    <div className="invoice-section-title"><div><small>{t('receipt.statement')}</small><h3>{t('receipt.itemsDetail')}</h3></div>
      <span>{number(bill.lines.length)} {t('receipt.itemCount')}</span></div>
    <ItemLines bill={bill}/>
    <div className="invoice-settlement">
      <section className="invoice-payment-panel" aria-label={t('receipt.paymentDetails')}>
        <small>{t('receipt.paymentDetails')}</small><h3>{t('receipt.paymentDetails')}</h3>
        {bill.payments.length?bill.payments.map((payment,i)=><div className="invoice-payment-row" key={i}>
          <span>{paidType(payment.method,language)}</span><strong>{formatBDT(payment.amountMinor)}</strong></div>):
          <p className="invoice-payment-unavailable">{t('receipt.noPayments')}</p>}
      </section>
      <section className="receipt-summary" aria-label={t('receipt.total')}>
        {!!bill.discountMinor&&<><div className="r-pay"><span>{t('receipt.subtotal')}</span><strong>{formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+(bill.discountMinor??0))}</strong></div><div className="r-pay receipt-discount"><span>{t('bill.discount')}{bill.discountMode==='PERCENT'?' ('+((bill.discountRateBps??0)/100).toFixed(2)+'%)':''}</span><strong>−{formatBDT(bill.discountMinor)}</strong></div></>}
        {bill.coupon&&<div className="r-pay receipt-coupon" data-testid="receipt-coupon">
          <span>{language==='bn'?'কুপন':'Coupon'}: <b>{bill.coupon.code}</b></span>
          <strong>−{formatBDT(bill.coupon.appliedMinor)}</strong>
        </div>}
        {bill.coupon&&bill.coupon.creditedMinor>0&&<div className="r-pay receipt-coupon-reversal">
          <span>{language==='bn'?'কুপন ছাড় ফেরত':'Coupon discount reversed'}</span>
          <strong>{formatBDT(bill.coupon.creditedMinor)}</strong>
        </div>}
        {!!bill.taxMinor&&<div className="r-pay"><span>{t('receipt.tax')} ({((bill.taxRateBps??0)/100).toFixed(2)}%)</span><strong>{formatBDT(bill.taxMinor)}</strong></div>}
        <div className="r-total"><span>{t('receipt.total')} <small>{t('receipt.invoice')} {t('receipt.total')}</small></span>
          <strong>{formatBDT(bill.totalMinor)}</strong></div>
        <div className="r-pay"><span>{t('receipt.originalPaid')}</span><strong>{formatBDT(paid)}</strong></div>
        {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.creditEvidence')}</span><strong>{formatBDT(bill.creditAdjustedMinor!)}</strong></div>}
        {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.adjusted')}</span><strong>{formatBDT(bill.adjustedTotalMinor??bill.totalMinor)}</strong></div>}
        {(bill.refundRecordedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.refunds')}</span><strong>{formatBDT(bill.refundRecordedMinor!)}</strong></div>}
        {(bill.creditAdjustedMinor??0)>0&&<div className="r-pay"><span>{t('receipt.netReceived')}</span><strong>{formatBDT(bill.netReceivedMinor??paid)}</strong></div>}
        {receiptDue(bill)>0&&<div className="r-pay"><span>{t('receipt.balance')}</span><strong>{formatBDT(receiptDue(bill))}</strong></div>}
        {bill.trackedOrder&&bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED'&&<div className="r-pay"><span>{t('receipt.delivery')}</span><strong>{t('receipt.deliveryPending')}</strong></div>}
      </section>
    </div>
    <RefundEvidence bill={bill}/>
    {bill.status==='VOIDED'&&<div className="voidstamp">{t('receipt.statusVoided')}</div>}
    <ReceiptQr bill={bill}/>
    <footer className="r-footer"><div><span>{bill.footer||t('receipt.thanks')}</span>
      <small>{t('receipt.purchaseNote')}</small></div>
      <small>Powered by Ozzyl Billing</small></footer>
  </article>;
}
function ThermalTemplateMiniature({id,paper}:{id:PrintTemplateId;paper:PrintPaper}){
  const {t}=useLanguage();
  const is58=paper==='POS58';
  const brand=id==='pos80_brand';
  const dense=id==='pos58_dense'||id==='pos80_itemized';
  const bold=id==='pos58_bold'||id==='pos80_modern';
  const photo=id.includes('_photo_');
  return <div className={'template-mini thermal-mini template-'+id} aria-hidden="true">
    <div className="mini-band"><span>{bold?'POS / RECEIPT':t('receipt.saleReceipt')}</span><span>#{'000125'}</span></div>
    <div className="mini-hero">
      <div className="mini-brand"><b>{brand?'OZZYL STORE':is58?'MINI MART':'YOUR STORE'}</b>
        <small>{brand?'EST. 2026 • BANGLADESH':'Bangladesh · Store'}</small></div>
      {bold&&<div className="mini-title"><strong>RECEIPT</strong><span>05 NOV 2026</span></div>}
    </div>
    <div className="mini-caption">05 NOV 2026 &nbsp;•&nbsp; 10:24 AM</div>
    {photo&&<div className="mini-customer">CUSTOMER <b>Rahim</b><small>01711••••44</small></div>}
    <div className="mini-table-head"><span>ITEM</span><span>AMOUNT</span></div>
    <div className="mini-line"><span>Premium Tea <small>2 × 280</small></span><b>560</b></div>
    <div className="mini-line"><span>Biscuits <small>3 × 45</small></span><b>135</b></div>
    <div className="mini-line"><span>Sugar <small>1 × 100</small></span><b>100</b></div>
    {dense&&<div className="mini-line"><span>Milk <small>1 × 60</small></span><b>60</b></div>}
    <div className="mini-total"><span>TOTAL</span><b>৳ 795</b></div>
    <div className="mini-thanks">{photo?'ধন্যবাদ, আবার আসবেন!':'THANK YOU'}</div>
  </div>;
}
export function InvoiceTemplateGallery({paper,selected,onSelect,defaultValue,compact=false}:{
 paper:PrintPaper;selected:ReceiptTemplate;onSelect:(value:PrintTemplateId)=>void;defaultValue?:ReceiptTemplate;compact?:boolean
}){
 const {t,language,number}=useLanguage();
 const styles=templatesForPaper(paper);
 const selectedId=resolvedTemplateForPaper(paper,selected);
 const defaultId=defaultValue?resolvedTemplateForPaper(paper,defaultValue):undefined;
 return <section className={'invoice-gallery'+(compact?' gallery-compact':'')} aria-label={t('receipt.template')}>
   <div className="gallery-heading"><div><span className="tool-eyebrow"><Palette size={16}/> SIZE-AWARE INVOICE STUDIO</span>
      <h2>{paper} {t('receipt.designs')}</h2>
      <p className="tool-muted">{t('receipt.designNote')}</p>
   </div><span className="gallery-count">{number(styles.length)} {t('receipt.designCount')}</span></div>
   <div className="invoice-template-grid">
   {styles.map(item=><button key={item.id} type="button"
     className={'invoice-template-choice'+(selectedId===item.id?' selected':'')}
     aria-pressed={selectedId===item.id} aria-label={item.name+' '+t('receipt.choose')}
     onClick={()=>onSelect(item.id)}>
     {paper==='POS58'||paper==='POS80'?<ThermalTemplateMiniature id={item.id} paper={paper}/>:<div className={'template-mini template-'+item.id+' template-'+familyFor(item.id)} aria-hidden="true">
       <div className="mini-band"><span>SALES INVOICE</span><span>{paper}</span></div>
       <div className="mini-hero"><div className="mini-brand"><b>OZZYL STORE</b><small>Bangladesh · Since 2026</small></div>
          <div className="mini-title"><strong>INVOICE</strong><span>#000125</span></div></div>
       <div className="mini-caption">ISSUED ON &nbsp; 05 NOV 2026</div>
       <div className="mini-table-head"><span>DESCRIPTION</span><span>AMOUNT</span></div>
       <div className="mini-line"><span>Premium Tea × 2</span><span>560.00</span></div>
       <div className="mini-line"><span>Biscuits × 3</span><span>135.00</span></div>
       <div className="mini-line"><span>Sugar × 1</span><span>100.00</span></div>
       <div className="mini-total"><span>TOTAL</span><b>৳ 795.00</b></div>
       <div className="mini-thanks">THANK YOU FOR YOUR BUSINESS</div>
     </div>}
     <span className="template-choice-title"><strong>{item.name}</strong>{selectedId===item.id&&<Check size={16}/>}</span>
     <span className="template-choice-detail">{item.description}</span>
     <span className="template-choice-badges"><em>{item.inkMode==='MONO'?'Black & White':'Color'}</em>
       {item.recommended&&<em>Recommended</em>}{defaultId===item.id&&<em>{t('receipt.saved')}</em>}</span>
   </button>)}
   </div>
 </section>;
}
