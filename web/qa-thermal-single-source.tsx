/* Synthetic receipt-only parity harness. Never posts a bill or connects hardware. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useThermalReceiptRaster} from './useThermalReceiptRaster.js';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import './receipt-raster-parity.css';
const invoice:PrintableInvoice={
  number:'000015',issuedAt:'2026-11-15T12:29:00+06:00',status:'POSTED',
  storeName:'Demo',storeAddress:'Dkp road',storePhone:'01739416661',
  storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন।',
  customerName:'Sample Customer',customerPhone:'01700000000',
  totalMinor:400000,lines:[{description:'demo',quantity:'4',unitPriceMinor:100000,lineTotalMinor:400000}],
  payments:[{method:'CASH',amountMinor:400000}]
};
function Harness(){
  const [template,setTemplate]=useState<ReceiptTemplate>('pos80_modern');
  const raster=useThermalReceiptRaster(invoice,'POS80',template);
  const [lastSent,setLastSent]=useState<string|null>(null);
  return <section className="receipt-modal">
    <label>Receipt design<select id="template" value={template} onChange={e=>setTemplate(e.target.value as ReceiptTemplate)}>
      <option value="pos80_modern">Modern POS</option>
      <option value="pos80_photo_premium">Photo Premium</option>
    </select></label>
    <div className="receipt-preview format-POS80">
      {raster.src?<img id="screen-raster" className="thermal-raster-preview" src={raster.src} alt="Exact thermal raster"/>:
        <span id="rendering">{raster.error??'Rendering'}</span>}
    </div>
    <button id="send-preview-raster" disabled={!raster.ready||!raster.canvas}
      onClick={()=>setLastSent(raster.canvas!.toDataURL('image/png'))}>Simulate printer raster</button>
    {lastSent&&<img id="sent-raster" src={lastSent} alt="Same in-memory raster passed to ESC/POS"/>}
  </section>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
