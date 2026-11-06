import React from 'react';
import {formatBDT} from '../src/money.js';
import type {TrackedOrderDetailResponse} from '../shared/order-delivery-contract.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import './tracked-orders.css';

export type TrackedPrintMode='invoice'|'payment'|'handover';
export function TrackedOrderPrint({detail,mode='invoice',eventId,shopName,paper='POS80'}:{
  detail:TrackedOrderDetailResponse;mode?:TrackedPrintMode;eventId?:string;shopName:string;paper?:PrintPaper
}){
  const {order,payments,handovers}=detail;
  const payment=payments.find(p=>p.id===eventId);
  const handover=handovers.find(h=>h.id===eventId);
  const index=payment?payments.findIndex(p=>p.id===payment.id):-1;
  const earlier=index<0?0:payments.slice(0,index).reduce((sum,p)=>sum+p.amountMinor,0);
  const paidAtEvent=earlier+(payment?.amountMinor??0);
  const title=mode==='payment'?'টাকা গ্রহণের রসিদ':mode==='handover'?'পণ্য হস্তান্তর চালান':'বিল / মেমো';
  const roll=paper==='POS58'||paper==='POS80';
  const pageSize=roll?(paper==='POS58'?'58mm auto':'80mm auto'):paper;
  const contentWidth=paper==='POS58'?'58mm':paper==='POS80'?'80mm':paper==='A5'?'138mm':paper==='A4'?'190mm':'196mm';
  const printCss='@media print{@page{size:'+pageSize+';margin:'+(roll?'0':paper==='A5'?'5mm':'10mm')+'}html,body{width:'+contentWidth+'!important}.tracked-print-only.print-only{width:'+contentWidth+'!important;max-width:'+contentWidth+'!important}}';
  return <><style>{printCss}</style><div className="print-only tracked-print-only">
    <article className="tracked-voucher">
      <header><strong>{shopName}</strong><h2>{title}</h2><small>বিল নং: {order.invoiceNumber}</small></header>
      <div className="tracked-voucher-line"><span>গ্রাহক</span><b>{order.customerName}</b></div>
      <div className="tracked-voucher-line"><span>মোবাইল</span><span>{order.customerPhone}</span></div>
      {mode==='payment'&&payment?<React.Fragment>
        <div className="tracked-voucher-line"><span>রসিদ নম্বর</span><small>{payment.id.slice(0,12)}</small></div>
        <div className="tracked-voucher-line"><span>আদায়ের তারিখ</span><span>{payment.receivedOn}</span></div>
        <div className="tracked-voucher-line"><span>পদ্ধতি</span><span>{payment.method}</span></div>
        {payment.reference&&<div className="tracked-voucher-line"><span>রেফারেন্স</span><span>{payment.reference}</span></div>}
        <div className="tracked-voucher-line"><span>আগে পরিশোধ</span><span>{formatBDT(earlier)}</span></div>
        <div className="tracked-voucher-line"><span>এখন গ্রহণ</span><strong>{formatBDT(payment.amountMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>মোট পরিশোধ</span><strong>{formatBDT(paidAtEvent)}</strong></div>
        <div className="tracked-voucher-line"><span>এই রসিদের পর বাকি</span><strong>{formatBDT(order.totalMinor-paidAtEvent)}</strong></div>
      </React.Fragment>:mode==='handover'&&handover?<React.Fragment>
        <div className="tracked-voucher-line"><span>চালান নম্বর</span><small>{handover.id.slice(0,12)}</small></div>
        <div className="tracked-voucher-line"><span>হস্তান্তরের তারিখ</span><span>{handover.handedOverOn}</span></div>
        <div className="tracked-voucher-line"><span>গ্রহণকারী</span><span>{handover.recipientName||order.customerName}</span></div>
        <table><thead><tr><th>পণ্য</th><th>এইবার দেওয়া</th></tr></thead><tbody>
          {handover.items.map(item=><tr key={item.invoiceLineId}><td>{order.lineItems.find(l=>l.id===item.invoiceLineId)?.description||'পণ্য'}</td><td>{item.quantity}</td></tr>)}
        </tbody></table>
        {handover.note&&<p>{handover.note}</p>}
        <p>এটি শুধু পণ্য হস্তান্তরের চালান, টাকা গ্রহণের রসিদ নয়।</p>
      </React.Fragment>:<React.Fragment>
        <table><thead><tr><th>পণ্য / সেবা</th><th>পরিমাণ</th><th>মূল্য</th></tr></thead><tbody>
          {order.lineItems.map(l=><tr key={l.id}><td>{l.description}</td><td>{l.quantity}</td><td>{formatBDT(l.lineTotalMinor)}</td></tr>)}
        </tbody></table>
        {order.discountMinor>0&&<><div className="tracked-voucher-line"><span>মূল মূল্য</span><strong>{formatBDT(order.totalMinor+order.discountMinor)}</strong></div><div className="tracked-voucher-line"><span>ডিসকাউন্ট{order.discountMode==='PERCENT'?' ('+(order.discountRateBps/100).toFixed(2)+'%)':''}</span><strong>−{formatBDT(order.discountMinor)}</strong></div></>}
        <div className="tracked-voucher-line"><span>মোট বিল</span><strong>{formatBDT(order.totalMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>এ পর্যন্ত পরিশোধ</span><strong>{formatBDT(order.receivedMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>বাকি টাকা</span><strong>{formatBDT(order.dueMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>পণ্য ডেলিভারি</span><strong>{order.deliveryStatus==='DELIVERED'?'সম্পূর্ণ':order.deliveryStatus==='PARTIAL'?'আংশিক':order.deliveryStatus==='NOT_REQUIRED'?'প্রযোজ্য নয়':'বাকি'}</strong></div>
        {order.expectedDeliveryOn&&<div className="tracked-voucher-line"><span>সম্ভাব্য ডেলিভারি</span><span>{order.expectedDeliveryOn}</span></div>}
        {order.lineItems.some(l=>l.requiresDelivery)&&<table><thead><tr><th>পণ্য</th><th>দেওয়া</th><th>বাকি</th></tr></thead><tbody>
          {order.lineItems.filter(l=>l.requiresDelivery).map(l=><tr key={l.id}><td>{l.description}</td><td>{l.deliveredQuantity}</td><td>{Math.max(0,Number(l.quantity)-Number(l.deliveredQuantity)).toFixed(3).replace(/\.?0+$/,'')}</td></tr>)}
        </tbody></table>}
      </React.Fragment>}
      <footer>Ozzyl Billing · ধন্যবাদ</footer>
    </article>
  </div></>;
}
