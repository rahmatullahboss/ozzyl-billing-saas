import {useEffect,useState} from 'react';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {PrintPaper,ReceiptTemplate} from '../shared/print-profile-contract.js';
import {renderThermalReceipt} from './thermal-receipt.js';

type Raster={bill:PrintableInvoice;paper:PrintPaper;template:ReceiptTemplate;language:'bn'|'en';canvas:HTMLCanvasElement;src:string};

/**
 * One bitmap for receipt preview, browser Print/PDF, and ESC/POS transport.
 * Never show or print an older invoice/template while an async render is pending.
 */
export function useThermalReceiptRaster(bill:PrintableInvoice|null,paper:PrintPaper,template:ReceiptTemplate,language:'bn'|'en'='bn'){
  const [rendered,setRendered]=useState<Raster|null>(null);
  const [failure,setFailure]=useState<{bill:PrintableInvoice;paper:PrintPaper;template:ReceiptTemplate;language:'bn'|'en';message:string}|null>(null);
  const thermal=paper==='POS58'||paper==='POS80';
  useEffect(()=>{
    if(!bill||!thermal)return;
    let current=true;
    void renderThermalReceipt(bill,paper,template).then(canvas=>{
      const src=canvas.toDataURL('image/png');
      if(current){setRendered({bill,paper,template,language,canvas,src});setFailure(null);}
    }).catch((error:unknown)=>{
      if(current)setFailure({bill,paper,template,language,message:(error as Error).message||'Thermal preview failed'});
    });
    return ()=>{current=false;};
  },[bill,paper,template,thermal,language]);
  const valid=thermal&&rendered?.bill===bill&&rendered.paper===paper&&rendered.template===template&&rendered.language===language;
  const failed=thermal&&failure?.bill===bill&&failure.paper===paper&&failure.template===template&&failure.language===language;
  return {thermal,canvas:valid?rendered.canvas:null,src:valid?rendered.src:null,
    error:failed?failure.message:null,ready:valid};
}
