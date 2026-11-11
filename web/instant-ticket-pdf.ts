import {PDFDocument} from 'pdf-lib';
import type {PrintPaper} from '../shared/print-profile-contract.js';

/** Bitmap PDF preserves Bengali conjuncts exactly as rendered in the existing POS raster pipeline. */
export async function instantTicketPdf(canvas:HTMLCanvasElement,paper:PrintPaper):Promise<Uint8Array>{
  if(!Number.isSafeInteger(canvas.width)||!Number.isSafeInteger(canvas.height)||
     canvas.width<1||canvas.width>2400||canvas.height<1||canvas.height>6000)
    throw new Error('Invalid ticket canvas dimensions');
  const mm=72/25.4;
  const fixedPage:Record<'A4'|'A5'|'LETTER',[number,number]>={
    A4:[210*mm,297*mm],A5:[148*mm,210*mm],LETTER:[612,792]
  };
  const thermal=paper==='POS58'||paper==='POS80';
  const width=thermal?(paper==='POS58'?58:80)*mm:fixedPage[paper as 'A4'|'A5'|'LETTER']?.[0];
  if(!width)throw new Error('Unknown print paper size');
  const margin=thermal?4*mm:20*mm;
  const imageWidth=thermal?width-2*margin:Math.min(width-2*margin,80*mm);
  const imageHeight=canvas.height/canvas.width*imageWidth;
  const height=thermal?Math.max(imageHeight+2*margin,70*mm):fixedPage[paper as 'A4'|'A5'|'LETTER']?.[1];
  if(!height||height>2000||(!thermal&&imageHeight>height-2*margin))throw new Error('Ticket exceeds the paper size');
  const doc=await PDFDocument.create();
  const page=doc.addPage([width,height]);
  const bitmap=await doc.embedPng(canvas.toDataURL('image/png'));
  page.drawImage(bitmap,{x:(width-imageWidth)/2,y:height-margin-imageHeight,
    width:imageWidth,height:imageHeight});
  const data=await doc.save();
  if(data.byteLength>12*1024*1024)throw new Error('Ticket PDF exceeds 12 MiB');
  return data;
}
