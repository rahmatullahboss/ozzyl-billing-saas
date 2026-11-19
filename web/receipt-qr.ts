import QRCode from 'qrcode';
import type {PrintableInvoice} from './InvoiceTemplates.js';

type ReceiptReference=Pick<PrintableInvoice,'number'|'storeName'|'issuedAt'|'totalMinor'>;

/**
 * Printable, offline-safe invoice reference. This is NOT an authenticated
 * public invoice URL or payment QR. Do not include customer/phone data.
 */
export function receiptQrPayload(bill:ReceiptReference):string{
  const singleLine=(value:string,max:number)=>value.replace(/[\r\n\t]+/g,' ').trim().slice(0,max);
  return [
    'Ozzyl Billing Receipt',
    'Store: '+singleLine(bill.storeName||'Ozzyl Billing',100),
    'Invoice: '+singleLine(bill.number,80),
    'Issued: '+singleLine(bill.issuedAt,40),
    'Total BDT: '+(bill.totalMinor/100).toFixed(2)
  ].join('\n');
}

export function receiptQrMatrix(bill:ReceiptReference){
  const qr=QRCode.create(receiptQrPayload(bill),{errorCorrectionLevel:'M'});
  return {size:qr.modules.size,data:qr.modules.data};
}

/** Four-module quiet zone; one path rather than thousands of React rects. */
export function receiptQrSvgPath(bill:ReceiptReference){
  const {size,data}=receiptQrMatrix(bill);
  const cells:string[]=[];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    if(data[y*size+x])cells.push('M'+(x+4)+' '+(y+4)+'h1v1h-1z');
  }
  return {viewSize:size+8,path:cells.join('')};
}
