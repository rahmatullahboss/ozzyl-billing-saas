import React from 'react';
import {originalSerialPrintLines} from '../shared/serial-invoice-print.js';
import {originalBatchPrintLines} from '../shared/pharmacy-invoice-print.js';
import {formatBDT} from '../src/money.js';
import {sellingQuantityLabel,remainingSellingQuantity} from './selling-unit-display.js';
import type {TrackedOrderDetailResponse} from '../shared/order-delivery-contract.js';
import {paymentReceiptAtEvent,handoverReceiptAtEvent} from '../shared/order-print-history.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import './tracked-orders.css';
import {useLanguage} from './i18n.js';

export type TrackedPrintMode='invoice'|'payment'|'handover';
export function TrackedOrderPrint({detail,mode='invoice',eventId,shopName,paper='POS80'}:{
  detail:TrackedOrderDetailResponse;mode?:TrackedPrintMode;eventId?:string;shopName:string;paper?:PrintPaper
}){
  const {t,language}=useLanguage();
  const {order}=detail;
  const receipt=mode==='payment'?paymentReceiptAtEvent(detail,eventId??''):null;
  const delivery=mode==='handover'?handoverReceiptAtEvent(detail,eventId??''):null;
  const payment=receipt?.payment;
  const handover=delivery?.handover;
  if((mode==='payment'&&!receipt)||(mode==='handover'&&!delivery))
    return <div className="print-only tracked-print-only" role="alert">{t('voucher.missing')}</div>;
  const title=t(mode==='payment'?'voucher.paymentTitle':mode==='handover'?'voucher.handoverTitle':'voucher.title');
  const roll=paper==='POS58'||paper==='POS80';
  const pageSize=roll?(paper==='POS58'?'58mm auto':'80mm auto'):paper;
  const contentWidth=paper==='POS58'?'58mm':paper==='POS80'?'80mm':paper==='A5'?'138mm':paper==='A4'?'190mm':'196mm';
  const printCss='@media print{@page{size:'+pageSize+';margin:'+(roll?'0':paper==='A5'?'5mm':'10mm')+'}html,body{width:'+contentWidth+'!important}.tracked-print-only.print-only{width:'+contentWidth+'!important;max-width:'+contentWidth+'!important}}';
  return <><style>{printCss}</style><div className="print-only tracked-print-only">
    <article className="tracked-voucher">
      <header><strong>{shopName}</strong><h2>{title}</h2><small>{t('receipt.billNo')}: {order.invoiceNumber}</small></header>
      <div className="tracked-voucher-line"><span>{t('receipt.customer')}</span><b>{order.customerName}</b></div>
      <div className="tracked-voucher-line"><span>{t('receipt.mobile')}</span><span>{order.customerPhone}</span></div>
      {mode==='payment'&&payment?<React.Fragment>
        <div className="tracked-voucher-line"><span>{t('voucher.receiptNo')}</span><small>{payment.id.slice(0,12)}</small></div>
        <div className="tracked-voucher-line"><span>{t('voucher.collectionDate')}</span><span>{payment.receivedOn}</span></div>
        <div className="tracked-voucher-line"><span>{t('voucher.method')}</span><span>{payment.method}</span></div>
        {payment.reference&&<div className="tracked-voucher-line"><span>{t('voucher.reference')}</span><span>{payment.reference}</span></div>}
        <div className="tracked-voucher-line"><span>{t('voucher.before')}</span><span>{formatBDT(receipt!.earlierMinor)}</span></div>
        <div className="tracked-voucher-line"><span>{t('voucher.now')}</span><strong>{formatBDT(payment.amountMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>{t('thermal.paid')}</span><strong>{formatBDT(receipt!.paidAtEventMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>{t('voucher.after')}</span><strong>{formatBDT(receipt!.dueAfterEventMinor)}</strong></div>
      </React.Fragment>:mode==='handover'&&handover?<React.Fragment>
        <div className="tracked-voucher-line"><span>{t('voucher.noteNo')}</span><small>{handover.id.slice(0,12)}</small></div>
        <div className="tracked-voucher-line"><span>{t('voucher.handoverDate')}</span><span>{handover.handedOverOn}</span></div>
        <div className="tracked-voucher-line"><span>{t('voucher.recipient')}</span><span>{handover.recipientName||order.customerName}</span></div>
        <table><thead><tr><th>{t('voucher.product')}</th><th>{t('voucher.deliveredNow')}</th><th>{t('voucher.remainAfter')}</th></tr></thead><tbody>
          {delivery!.items.map(item=>{const sold=order.lineItems.find(l=>l.id===item.invoiceLineId);return <tr key={item.invoiceLineId}><td>{item.description}{originalSerialPrintLines(sold?.originalSerials,language,handover.id).map((s,j)=><small key={j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}{originalBatchPrintLines(sold?.originalBatches,language,handover.id).map((s,j)=><small key={'batch-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}</td><td>{sellingQuantityLabel({quantity:item.quantity,unitCode:sold?.unitCode,sellingUnitCode:sold?.sellingUnitCode})}</td><td>{sellingQuantityLabel({quantity:item.remainingQuantity,unitCode:sold?.unitCode,sellingUnitCode:sold?.sellingUnitCode})}</td></tr>;})}
        </tbody></table>
        {handover.note&&<p>{handover.note}</p>}
        <p>{t('voucher.deliveryDisclaimer')}</p>
      </React.Fragment>:<React.Fragment>
        <table><thead><tr><th>{t('bill.productService')}</th><th>{t('bill.quantity')}</th><th>{t('voucher.price')}</th></tr></thead><tbody>
          {order.lineItems.map(l=><tr key={l.id}><td>{l.description}{l.sealedPackGroups?.map(g=><small key={g.physicalId} style={{display:'block',overflowWrap:'anywhere'}}>{g.kind} {g.physicalId} · {g.serialKeys.join(', ')}</small>)}{originalSerialPrintLines(l.originalSerials,language).map((s,j)=><small key={j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}{originalBatchPrintLines(l.originalBatches,language).map((s,j)=><small key={'batch-'+j} style={{display:'block',overflowWrap:'anywhere'}}>{s}</small>)}</td><td>{sellingQuantityLabel(l)}</td><td>{formatBDT(l.lineTotalMinor)}</td></tr>)}
        </tbody></table>
        {order.discountMinor>0&&<><div className="tracked-voucher-line"><span>{t('receipt.subtotal')}</span><strong>{formatBDT(order.totalMinor+order.discountMinor)}</strong></div><div className="tracked-voucher-line"><span>{t('bill.discount')}{order.discountMode==='PERCENT'?' ('+(order.discountRateBps/100).toFixed(2)+'%)':''}</span><strong>−{formatBDT(order.discountMinor)}</strong></div></>}
        {order.status==='VOIDED'&&<p className="tracked-cancelled">{t('voucher.memoVoided')}</p>}
        <div className="tracked-voucher-line"><span>{t('voucher.grandTotal')}</span><strong>{formatBDT(order.totalMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>{t('voucher.totalPaid')}</span><strong>{formatBDT(order.receivedMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>{t('receipt.balance')}</span><strong>{formatBDT(order.dueMinor)}</strong></div>
        <div className="tracked-voucher-line"><span>{t('receipt.delivery')}</span><strong>{t(order.status==='VOIDED'?'receipt.statusVoided':order.deliveryStatus==='DELIVERED'?'voucher.completed':order.deliveryStatus==='PARTIAL'?'voucher.partial':order.deliveryStatus==='NOT_REQUIRED'?'voucher.notApplicable':'orders.due')}</strong></div>
        {order.expectedDeliveryOn&&<div className="tracked-voucher-line"><span>{t('voucher.expected')}</span><span>{order.expectedDeliveryOn}</span></div>}
        {order.lineItems.some(l=>l.requiresDelivery)&&<table><thead><tr><th>{t('voucher.product')}</th><th>{t('voucher.delivered')}</th><th>{t('orders.due')}</th></tr></thead><tbody>
          {order.lineItems.filter(l=>l.requiresDelivery).map(l=>{const remaining=remainingSellingQuantity(l.quantity,l.deliveredQuantity);return <tr key={l.id}><td>{l.description}</td><td>{sellingQuantityLabel({...l,quantity:l.deliveredQuantity})}</td><td>{sellingQuantityLabel({...l,quantity:remaining})}</td></tr>;})}
        </tbody></table>}
      </React.Fragment>}
      <footer>Ozzyl Billing · {t('voucher.thanks')}</footer>
    </article>
  </div></>;
}
