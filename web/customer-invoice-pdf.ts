import {PDFDocument} from 'pdf-lib';
import type {CustomerPublicInvoice} from '../src/customer-invoice-routes.js';
import {originalBatchPrintLines} from '../shared/pharmacy-invoice-print.js';

export type InvoicePdfLine={label:string;value?:string;kind:'title'|'heading'|'normal'|'item'|'divider'};
const cash=(v:number,lang:'bn'|'en')=>new Intl.NumberFormat(lang==='bn'?'bn-BD':'en-BD',{
  style:'currency',currency:'BDT'
}).format(v/100);
/** Pure, complete financial source projection. Do not recalculate due or paid. */
export function customerInvoicePdfLines(doc:CustomerPublicInvoice,lang:'bn'|'en'):InvoicePdfLine[]{
  const bn=lang==='bn';
  const title=(label:string):InvoicePdfLine=>({label,kind:'title'});
  const h=(label:string):InvoicePdfLine=>({label,kind:'heading'});
  const text=(label:string,value?:string):InvoicePdfLine=>({label,value,kind:'normal'});
  const item=(label:string,value:string):InvoicePdfLine=>({label,value,kind:'item'});
  const lines:InvoicePdfLine[]=[
    title(doc.invoice.storeName||'Ozzyl Billing'),
    text(bn?'ডিজিটাল ইনভয়েস':'Digital invoice','#'+doc.invoice.number),
    text(bn?'বিক্রয়ের তারিখ':'Issued',new Date(doc.invoice.issuedAt).toISOString().slice(0,10)),
    text(bn?'গ্রাহক':'Customer',doc.invoice.customerName??'—'),
    text(bn?'মূল ইনভয়েসের অবস্থা':'Original invoice status',doc.invoice.status),
    h(bn?'মূল বিক্রয়ের বিবরণ':'Original sale items')
  ];
  for(const line of doc.invoice.lines){
    lines.push(item(line.description+' × '+line.quantity,cash(line.lineTotalMinor,lang)));
    for(const detail of originalBatchPrintLines(line.originalBatches,lang))lines.push(text(detail));
  }
  lines.push(h(bn?'মূল ইনভয়েস':'Original invoice'),
    text(bn?'মূল মোট':'Original total',cash(doc.original.totalMinor,lang)),
    text(bn?'প্রথম অগ্রিম':'Original down payment',
      doc.original.initialPaidMinor===null?(bn?'পৃথক প্রমাণ নেই':'Not separately recorded'):
        cash(doc.original.initialPaidMinor,lang)),
    h(bn?'বর্তমান রেকর্ড':'Current recorded position'),
    text(bn?'অবস্থা':'Status',doc.current.status),
    text(bn?'বাস্তব আদায়':'Recorded collection',cash(doc.current.collectedMinor,lang)),
    text(bn?'রিফান্ড রেকর্ড':'Recorded refunds',cash(doc.current.refundedMinor,lang)),
    text(bn?'রিটার্ন সমন্বয়':'Return credit adjustments',cash(doc.current.creditMinor,lang)),
    text(bn?'অভ্যন্তরীণ এক্সচেঞ্জ ক্রেডিট':'Internal exchange credit applied',
      cash(doc.current.internalCreditAppliedMinor,lang)),
    text(bn?'ফেরত এক্সচেঞ্জ ক্রেডিট':'Internal exchange credit released',
      cash(doc.current.internalCreditReleasedMinor,lang)),
    text(bn?'বর্তমান বকেয়া':'Current outstanding',cash(doc.current.outstandingMinor,lang)),
    h(bn?'আদায়ের ইতিহাস':'Recorded payment timeline')
  );
  for(const p of doc.current.payments){
    lines.push(item((p.receivedAt?p.receivedAt.slice(0,10):(bn?'মূল বিক্রয়':'Original sale'))+
      ' · '+p.method,cash(p.amountMinor,lang)));
  }
  if(!doc.current.payments.length)lines.push(text(bn?'পেমেন্ট রেকর্ড নেই':'No payment events'));
  if(doc.installments.length){
    lines.push(h(bn?'কিস্তির সময়সূচি (সার্ভার)':'Server installment schedule'));
    for(const x of doc.installments){
      lines.push(item('#'+x.number+' · '+x.dueOn+' · '+x.status,
        cash(x.amountMinor,lang)+' / '+cash(x.paidMinor,lang)+' / '+cash(x.remainingMinor,lang)));
    }
    lines.push(text(bn?'কলামের অর্থ: নির্ধারিত / পরিশোধিত / বাকি':'Columns: scheduled / paid / remaining'));
  }
  lines.push({label:'Ozzyl Billing · '+(bn?'ব্যক্তিগত ডিজিটাল ইনভয়েস':'Private digital invoice'),kind:'divider'});
  return lines;
}
function wrapText(ctx:CanvasRenderingContext2D,text:string,maxWidth:number):string[]{
  const output:string[]=[];
  let current='';
  for(const segment of text.split(/\s+/)){
    const next=current?current+' '+segment:segment;
    if(ctx.measureText(next).width>maxWidth&&current){
      output.push(current);current=segment;
    }else current=next;
    if(output.length>12)break;
  }
  if(current)output.push(current);
  return output;
}
/** Multi-page A4 bitmap PDF preserves Bengali conjuncts without embedding fonts. */
export async function createCustomerInvoicePdf(doc:CustomerPublicInvoice,lang:'bn'|'en'):Promise<Uint8Array>{
  const width=1240,height=1754,margin=84,lineHeight=43;
  const pdf=await PDFDocument.create();
  let canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  let ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Canvas unavailable');
  let y=margin;
  function prepare(){
    ctx!.fillStyle='#fff';ctx!.fillRect(0,0,width,height);
    ctx!.fillStyle='#132b38';ctx!.textBaseline='top';
  }
  prepare();
  async function flush(){
    if(pdf.getPageCount()>=20)throw Error('Statement exceeds 20 A4 pages');
    const image=await pdf.embedPng(canvas.toDataURL('image/png'));
    const page=pdf.addPage([595.28,841.89]);
    page.drawImage(image,{x:0,y:0,width:595.28,height:841.89});
    canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Canvas unavailable');
    y=margin;prepare();
  }
  const lines=customerInvoicePdfLines(doc,lang);
  for(const line of lines){
    const heading=line.kind==='title'||line.kind==='heading';
    const size=line.kind==='title'?40:line.kind==='heading'?29:24;
    ctx.font=(heading?'bold ':'')+size+'px "Hind Siliguri",sans-serif';
    const content=wrapText(ctx,line.label,line.value?width-margin*2-300:width-margin*2);
    const needed=Math.max(1,content.length)*lineHeight+(heading?16:3);
    if(y+needed>height-margin)await flush();
    ctx.font=(heading?'bold ':'')+size+'px "Hind Siliguri",sans-serif';
    ctx.fillStyle=heading?'#124d5c':'#1b2f3c';
    for(const part of content){
      ctx.fillText(part,margin,y);
      y+=lineHeight;
    }
    if(line.value){
      ctx.font='bold 23px "Hind Siliguri",sans-serif';
      const values=wrapText(ctx,line.value,300);
      const oldY=y-content.length*lineHeight;
      values.forEach((v,i)=>ctx!.fillText(v,width-margin-ctx!.measureText(v).width,
        oldY+i*lineHeight));
      y=Math.max(y,oldY+values.length*lineHeight);
    }
    if(heading)y+=16;
    else y+=3;
  }
  await flush();
  const data=await pdf.save();
  if(data.byteLength>12*1024*1024)throw Error('PDF exceeds 12 MiB');
  return data;
}
