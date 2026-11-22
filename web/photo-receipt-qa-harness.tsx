/* Synthetic-only browser QA harness, not imported by the production app. */
import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {LanguageProvider} from './i18n.js';
import {InvoicePaper,type PrintableInvoice} from './InvoiceTemplates.js';
import type {PrintPaper,ReceiptTemplate} from '../shared/print-profile-contract.js';

let root:Root|null=null;
const sample:PrintableInvoice={
  number:'000014',issuedAt:'2026-11-13T18:48:00+06:00',status:'POSTED',
  storeName:'Demo',storeAddress:'Dkp Road, Bangladesh',storePhone:'01739000000',
  storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন!',
  customerName:'Synthetic Customer Long Name',customerPhone:'01700000000',
  customerAddress:'Example Road, Bangladesh',cashierName:'Cashier QA',
  totalMinor:101330,
  lines:[{description:'Brick',quantity:'1',unitPriceMinor:1330,lineTotalMinor:1330},
    {description:'Demo',quantity:'1',unitPriceMinor:100000,lineTotalMinor:100000}],
  payments:[{method:'CASH',amountMinor:101330}]
};
export function mountPhotoReceipt(paper:PrintPaper,template:ReceiptTemplate,due=0,originalBatches?:PrintableInvoice['lines'][number]['originalBatches']){
  let host=document.querySelector<HTMLElement>('#photo-thermal-test-root');
  if(!host){
    host=document.createElement('div');
    host.id='photo-thermal-test-root';
    document.body.replaceChildren(host);
  }
  if(!root)root=createRoot(host);
  const bill={...sample,dueMinor:due,lines:sample.lines.map((l,i)=>i===1&&originalBatches?{...l,originalBatches}:l),
    payments:[{method:'CASH',amountMinor:sample.totalMinor-due}]};
  root.render(
    <LanguageProvider>
      <section className={'receipt-preview format-'+paper}>
        <InvoicePaper bill={bill} paper={paper} template={template}/>
      </section>
    </LanguageProvider>);
}
