import React from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from './i18n.js';
import {InvoicePaper,type PrintableInvoice} from './InvoiceTemplates.js';
import {templatesForPaper,type PrintPaper,type ReceiptTemplate} from '../shared/print-profile-contract.js';
import './style.css';
import './receipt-enhancements.css';
import './invoice-templates.css';
import './thermal-pos-polish.css';
import './photo-thermal-receipts.css';

const p=new URLSearchParams(location.search);
const paper=(p.get('paper')==='POS58'?'POS58':'POS80') as PrintPaper;
const template=(p.get('template')??(paper==='POS58'?'pos58_photo_premium':'pos80_photo_premium')) as ReceiptTemplate;
const due=p.get('due')==='yes';
const bill:PrintableInvoice={
  number:'000014',issuedAt:'2026-11-13T18:15:00+06:00',status:'POSTED',
  storeName:'Demo',storeAddress:'Dkp Road, Bangladesh',storePhone:'01739416661',
  storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন।',
  customerName:'Rahmatullah Zisan',customerPhone:'01711123456',
  cashierName:'Cashier QA',totalMinor:101330,
  lines:[{description:'Brick',quantity:'1',unitPriceMinor:1330,lineTotalMinor:1330},
    {description:'Demo',quantity:'1',unitPriceMinor:100000,lineTotalMinor:100000}],
  payments:[{method:'CASH',amountMinor:due?100830:101330}],
  dueMinor:due?500:0
};
function Page(){
  return <div style={{display:'grid',gap:12,maxWidth:paper==='POS58'?250:390,padding:10,margin:'auto'}}>
    <label htmlFor="photo-template">Template</label>
    <select id="photo-template" defaultValue={template} disabled>
      {templatesForPaper(paper).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
    <InvoicePaper paper={paper} template={template} bill={bill}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><Page/></LanguageProvider>);
