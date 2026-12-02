import {formatBDT} from '../src/money.js';
import {getStoredLanguage,translate,type AppLanguage} from './i18n.js';
import {receiptUnitDisplay} from './commerce/selling-unit-presentation.js';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import {originalSerialPrintLines} from '../shared/serial-invoice-print.js';
import {originalBatchPrintLines} from '../shared/pharmacy-invoice-print.js';
import {resolvedTemplateForPaper,type ReceiptTemplate} from '../shared/print-profile-contract.js';
import {THERMAL_DOTS,escPosRasterStrips} from './escpos-raster.js';
import {receiptQrMatrix} from './receipt-qr.js';

type Paper='POS58'|'POS80';
export type ReceiptCutMode='OFF'|'PARTIAL'|'FULL';

/** Standard ESC/POS GS V: full cut (m=0), partial cut (m=1). */
export function receiptCutCommand(mode:ReceiptCutMode):Uint8Array|null{
  if(mode==='OFF')return null;
  if(mode==='FULL')return Uint8Array.from([0x1d,0x56,0x00]);
  if(mode==='PARTIAL')return Uint8Array.from([0x1d,0x56,0x01]);
  throw new Error('Unsupported receipt cut mode');
}
type DrawOp=
  |{kind:'text';text:string;x:number;y:number;size:number;weight:number;align:CanvasTextAlign}
  |{kind:'rule';y:number}
  |{kind:'frame';y:number;height:number;thickness:number}
  |{kind:'shade';y:number;height:number}
  |{kind:'qr';y:number;moduleDots:number;size:number;data:Uint8Array};

const FONT="'Hind Siliguri', 'Noto Sans Bengali', sans-serif";
const paymentName=(method:string,language:AppLanguage)=>method==='CASH'?translate('orders.cash',language):method==='MANUAL_MOBILE'?translate('orders.mobileBank',language):method==='MANUAL_BANK'?translate('orders.bank',language):translate('receipt.paymentDetails',language);

function wrappedText(ctx:CanvasRenderingContext2D,value:string,maxWidth:number):string[]{
  const text=value.trim();
  if(!text)return [];
  const out:string[]=[];
  for(const paragraph of text.split(/\r?\n/)){
    const words=paragraph.split(/\s+/).filter(Boolean);
    if(!words.length){out.push(' ');continue;}
    let line='';
    for(const word of words){
      const candidate=line?line+' '+word:word;
      if(ctx.measureText(candidate).width<=maxWidth){line=candidate;continue;}
      if(line){out.push(line);line='';}
      let fragment='';
      // Keep Bengali vowel signs and conjuncts together when wrapping.
      const graphemes=typeof Intl.Segmenter==='function'
        ?Array.from(new Intl.Segmenter('bn',{granularity:'grapheme'}).segment(word),part=>part.segment)
        :Array.from(word);
      for(const ch of graphemes){
        const next=fragment+ch;
        if(fragment&&ctx.measureText(next).width>maxWidth){out.push(fragment);fragment=ch;}
        else fragment=next;
      }
      line=fragment;
    }
    if(line)out.push(line);
  }
  return out;
}

/**
 * Bengali-friendly raster receipt, built only from the authorized server invoice response.
 * The thermal output is intentionally black-and-white irrespective of on-screen template.
 */
export async function renderThermalReceipt(bill:PrintableInvoice,paper:Paper,template?:ReceiptTemplate):Promise<HTMLCanvasElement>{
  const language=getStoredLanguage();
  const t=(key:Parameters<typeof translate>[0])=>translate(key,language);
  const style=resolvedTemplateForPaper(paper,template);
  const compact=style==='pos58_compact'||style==='pos58_dense';
  const bold=style==='pos58_bold'||style==='pos80_modern';
  const minimal=style==='pos58_minimal';
  const brand=style==='pos80_brand';
  const itemized=style==='pos80_itemized'||style==='pos58_dense';
  const photo=style.includes('_photo_');
  const photoPremium=style.endsWith('_photo_premium');
  const photoClean=style.endsWith('_photo_clean');
  const photoBilingual=style.endsWith('_photo_bilingual');
  if(typeof document==='undefined')throw new Error('Browser canvas is required');
  if(document.fonts?.ready)await document.fonts.ready;
  const width=THERMAL_DOTS[paper],margin=paper==='POS58'?19:24;
  const usable=width-margin*2;
  const measuringContext=document.createElement('canvas').getContext('2d');
  if(!measuringContext)throw new Error('Canvas is not available');
  const measure:CanvasRenderingContext2D=measuringContext;
  const operations:DrawOp[]=[];
  let y=24;
  const font=(weight:number,size:number)=>weight+' '+size+'px '+FONT;
  function put(value:string,size=19,weight=500,align:CanvasTextAlign='left',maxWidth=usable){
    measure.font=font(weight,size);
    const lines=wrappedText(measure,value,maxWidth);
    const lineHeight=size+(compact?5:8);
    for(const line of lines){operations.push({kind:'text',text:line,x:align==='right'?width-margin:align==='center'?width/2:margin,y:y+size,size,weight,align});y+=lineHeight;}
  }
  function rule(){y+=5;operations.push({kind:'rule',y});y+=15;}
  function pair(left:string,right:string,size=19,weight=600){
    measure.font=font(weight,size);
    const rightWidth=measure.measureText(right).width;
    if(rightWidth>usable*.58){put(left,size,500,'left');put(right,size,weight,'right');return;}
    const leftWidth=Math.max(42,usable-rightWidth-15);
    const lines=wrappedText(measure,left,leftWidth);
    const h=(size+8)*Math.max(lines.length,1);
    for(let i=0;i<lines.length;i++)operations.push({kind:'text',text:lines[i],x:margin,y:y+size+(size+8)*i,size,weight:500,align:'left'});
    operations.push({kind:'text',text:right,x:width-margin,y:y+size,size,weight,align:'right'});
    y+=h;
  }

  // The authorized receipt snapshot is the sole authority for adjustments.
  // Preserve the original sale and distinguish recorded refunds from transfers.
  const refunds=bill.refunds??(bill.refund?[bill.refund]:[]);
  const refundAmount=bill.refundRecordedMinor??Number(refunds.reduce((sum,r)=>sum+BigInt(r.amountMinor),0n));
  const discountRate=bill.discountMode==='PERCENT'&&typeof bill.discountRateBps==='number'
    ?' ('+(bill.discountRateBps/100).toFixed(2)+'%)':'';
  function adjustmentEvidence(size:number){
    const credit=bill.creditAdjustedMinor??0;
    if(credit>0){
      pair(t('receipt.nonCash'),formatBDT(credit),size,700);
      for(const event of bill.creditEvents??[]){
        put(formatBDT(event.amountMinor)+(event.reason?' · '+event.reason:''),size,500);
      }
    }
    if(refundAmount>0){
      pair(t('receipt.refundEvidence'),formatBDT(refundAmount),size,750);
      for(const event of refunds){
        const date=new Date(event.recordedAt);
        put((Number.isNaN(date.getTime())?event.recordedAt:date.toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}))+' · '+paymentName(event.method,language)+' · '+formatBDT(event.amountMinor),size,600);
        if(event.reason)put(event.reason,size,500);
      }
      put(t('receipt.refundNotice'),size,650);
    }
    if((credit>0||refundAmount>0)&&typeof bill.netReceivedMinor==='number')
      pair(t('receipt.netReceived'),formatBDT(bill.netReceivedMinor),size,750);
    if(bill.status==='REFUNDED')put(t('receipt.statusRefunded'),size+2,850,'center');
  }

  if(photo){
    // These three photo-derived layouts share the authorised financial snapshot.
    // Never rasterize the mockup: it contains fictitious example amounts and people.
    const labels=photoClean?{customer:'Customer',mobile:'Mobile',receipt:'Invoice',date:'Date',cashier:'Cashier',total:'Grand Total',paid:'Paid',due:'Due',subtotal:'Subtotal',discount:'Discount',thanks:'Thank you for shopping!'}:
      photoBilingual?{customer:'গ্রাহক (Customer)',mobile:'মোবাইল (Phone)',receipt:'রসিদ নং (Receipt No)',date:'তারিখ (Date)',cashier:'ক্যাশিয়ার',total:'সর্বমোট (Total)',paid:'পরিশোধিত (Paid)',due:'বাকি (Due)',subtotal:'উপমোট',discount:'ছাড়',thanks:'ধন্যবাদ, আবার আসবেন!'}:
      {customer:'গ্রাহক',mobile:'মোবাইল',receipt:'বিল নং',date:'তারিখ',cashier:'ক্যাশিয়ার',total:'সর্বমোট',paid:'পরিশোধিত',due:'বাকি',subtotal:'উপমোট',discount:'ছাড়',thanks:'ধন্যবাদ, আবার আসবেন!'};
    // A 203-DPI physical printer has 8 dots per millimetre. The old 15–19px
    // canvas text was only ~2mm tall, much smaller than the HTML preview.
    // Size by actual printer dots, not the phone viewport CSS pixels.
    const is58=paper==='POS58';
    const sz={brand:is58?31:41,info:is58?19:23,meta:is58?18:21,
      heading:is58?20:24,item:is58?21:25,rate:is58?18:21,
      total:is58?29:36,paid:is58?20:23,footer:is58?20:23,credit:is58?15:17};
    function frame(content:()=>void,thickness=2){
      const startIndex=operations.length,startY=y;
      y+=12;
      content();
      y+=12;
      // Insert before text: crisp ESC/POS-safe border remains visible after the
      // monochrome threshold unlike the previous #ebebeb light gray shading.
      operations.splice(startIndex,0,{kind:'frame',y:startY,height:y-startY,thickness});
    }
    const section=(name:string)=>{
      y+=4;
      if(photoPremium)frame(()=>put(name,sz.heading,850),2);
      else {rule();put(name,sz.heading,800);y+=3;}
    };
    const gap=is58?9:13;
    put(bill.storeName||'OZZYL',sz.brand,850,photoClean?'left':'center');
    if(bill.storeAddress){y+=4;put(bill.storeAddress,sz.info,650,photoClean?'left':'center');}
    if(bill.storePhone)put(t('receipt.phone')+': '+bill.storePhone,sz.info,700,photoClean?'left':'center');
    y+=6;
    rule();
    if(photoBilingual){put('বিক্রয় রসিদ (Sales Receipt)',sz.heading+2,850,'center');y+=6;}
    if(photoPremium)section('গ্রাহক তথ্য');
    const customerBlock=()=>{
      if(bill.customerName)put(labels.customer+': '+bill.customerName,sz.info,750);
      if(bill.customerPhone)put(labels.mobile+': '+bill.customerPhone,sz.meta,700);
      if(bill.customerAddress)put(t('receipt.address')+': '+bill.customerAddress,sz.meta,650);
    };
    if(photoPremium)frame(customerBlock,2);
    else customerBlock();
    y+=6;
    if(photoPremium)section('লেনদেন তথ্য');
    pair(labels.receipt,'#'+bill.number,sz.meta,800);
    const date=new Date(bill.issuedAt);
    put(labels.date+': '+(Number.isNaN(date.getTime())?bill.issuedAt:date.toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})),sz.meta,700);
    if(bill.cashierName)put(labels.cashier+': '+bill.cashierName,sz.meta,700);
    if(bill.payments.length)put((photoClean?'Payment':'পেমেন্ট')+': '+bill.payments.map(p=>paymentName(p.method,language)).join(', '),sz.meta,700);
    y+=4;
    if(bill.status==='VOIDED')put(t('thermal.voided'),20,850,'center');
    section(photoClean?'ITEM / QTY × RATE / TOTAL':photoBilingual?'পণ্যের নাম (Item) / পরিমাণ / মূল্য':'পণ্যের বিবরণ / পরিমাণ / মোট');
    for(const [i,line] of bill.lines.entries()){
      pair((i+1)+'. '+line.description,formatBDT(line.lineTotalMinor),sz.item,850);
      y+=3;
      put(receiptUnitDisplay(line).quantity+' × '+receiptUnitDisplay(line).price,sz.rate,700);
      for(const s of originalSerialPrintLines(line.originalSerials,language))put(s,sz.rate,550);
      for(const s of originalBatchPrintLines(line.originalBatches,language))put(s,sz.rate,550);
      y+=gap;
    }
    rule();
    if(bill.discountMinor&&bill.discountMinor>0){
      pair(labels.subtotal,formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+bill.discountMinor),sz.meta,700);
      pair(labels.discount+discountRate,'−'+formatBDT(bill.discountMinor),sz.meta,700);
    }
    if(bill.coupon?.appliedMinor)pair((photoClean?'Coupon':'কুপন')+': '+bill.coupon.code,'−'+formatBDT(bill.coupon.appliedMinor),sz.meta,700);
    if(bill.taxMinor&&bill.taxMinor>0)pair(t('receipt.tax'),formatBDT(bill.taxMinor),sz.meta,700);
    y+=6;
    const mainTotal=()=>pair(labels.total,formatBDT(bill.totalMinor),sz.total,850);
    if(photoPremium||photoBilingual)frame(mainTotal,photoBilingual?3:2);
    else {rule();mainTotal();rule();}
    y+=6;
    const paid=bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
    pair(labels.paid,formatBDT(Number(paid)),sz.paid,800);
    const outstanding=bill.dueMinor??Math.max(0,bill.totalMinor-Number(paid));
    if(outstanding>0)pair(labels.due,formatBDT(outstanding),sz.paid+1,850);
    if(bill.trackedOrder&&bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED')put(t('thermal.deliveryPending'),sz.meta,750);
    adjustmentEvidence(sz.meta);
    rule();
    put(bill.footer||labels.thanks,sz.footer,800,'center');
    y+=4;
    put('Powered by Ozzyl Billing',sz.credit,650,'center');
    y+=20; // A little paper clearance without a long blank tail.
  }else if(style==='pos80_modern'){
    // The Modern POS screenshot used to be rendered by HTML only. Classic SPP
    // silently printed a different 16px legacy layout without customer details.
    // Render a high-contrast modern 203 DPI bitmap for BOTH preview and printer.
    const heading=22,body=22;
    pair('POS / RECEIPT','#'+bill.number,19,850);
    rule();
    y+=12;
    put(bill.storeName||'OZZYL',43,850);
    if(bill.storeAddress)put(bill.storeAddress,21,650);
    if(bill.storePhone)put(t('receipt.phone')+': '+bill.storePhone,21,700);
    y+=12;
    rule();
    pair(t('receipt.billNo'),'#'+bill.number,20,800);
    const date=new Date(bill.issuedAt);
    put(t('thermal.date')+': '+(Number.isNaN(date.getTime())?bill.issuedAt:date.toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})),20,650);
    if(bill.cashierName)put('ক্যাশিয়ার: '+bill.cashierName,20,650);
    if(bill.customerName||bill.customerPhone||bill.customerAddress){
      y+=11;
      rule();
      if(bill.customerName)put(t('receipt.customer')+': '+bill.customerName,22,750);
      if(bill.customerPhone)put('মোবাইল: '+bill.customerPhone,21,650);
      if(bill.customerAddress)put(t('receipt.address')+': '+bill.customerAddress,20,600);
    }
    y+=10;
    rule();
    pair(t('bill.productService'),t('bill.total')+' (৳)',heading,850);
    rule();
    for(const [i,line] of bill.lines.entries()){
      pair(String(i+1).padStart(2,'0')+'  '+line.description,formatBDT(line.lineTotalMinor),25,850);
      y+=3;
      const unitDisplay=receiptUnitDisplay(line);
      put(unitDisplay.quantity+' × '+unitDisplay.price,20,650);
      if(unitDisplay.conversion)put(unitDisplay.conversion,18,550);
      for(const s of originalSerialPrintLines(line.originalSerials,language))put(s,18,550);
      for(const s of originalBatchPrintLines(line.originalBatches,language))put(s,18,550);
      y+=12;
    }
    if(bill.discountMinor&&bill.discountMinor>0){
      rule();
      pair(t('receipt.subtotal'),formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+bill.discountMinor),body,650);
      pair(t('bill.discount')+discountRate,'−'+formatBDT(bill.discountMinor),body,700);
    }
    if(bill.coupon?.appliedMinor)pair('কুপন: '+bill.coupon.code,'−'+formatBDT(bill.coupon.appliedMinor),body,700);
    if(bill.taxMinor&&bill.taxMinor>0)pair(t('receipt.tax'),formatBDT(bill.taxMinor),body,650);
    y+=8;
    const top=y;
    y+=15;
    pair(t('receipt.total'),formatBDT(bill.totalMinor),37,850);
    y+=16;
    operations.push({kind:'frame',y:top,height:y-top,thickness:3});
    y+=14;
    for(const payment of bill.payments)pair(paymentName(payment.method,language),formatBDT(payment.amountMinor),23,750);
    const paid=bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
    pair(t('receipt.originalPaid'),formatBDT(Number(paid)),22,700);
    const due=bill.dueMinor??Math.max(0,bill.totalMinor-Number(paid));
    if(due>0)pair(t('receipt.balance'),formatBDT(due),23,800);
    adjustmentEvidence(21);
    if(bill.trackedOrder&&bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED')put(t('thermal.deliveryPending'),21,750);
    if(bill.status==='VOIDED')put(t('thermal.voided'),24,850,'center');
    y+=12;
    rule();
    put(bill.footer||t('receipt.thanks'),22,700,'center');
    y+=4;
    put('Powered by Ozzyl Billing',17,600,'center');
    y+=18;
  }else{
  if(brand)rule();
  put(bill.storeName||'OZZYL',paper==='POS58'?(bold?29:compact?23:26):(brand?34:bold?32:29),bold||brand?850:750,minimal||bold?'left':'center');
  y+=compact?1:5;
  if(bill.storeAddress)put(bill.storeAddress,compact?14:16,500,minimal||bold?'left':'center');
  if(bill.storePhone)put(t('receipt.phone')+': '+bill.storePhone,compact?14:16,500,minimal||bold?'left':'center');
  if(brand)rule();
  rule();
  pair(t('receipt.billNo'),'#'+bill.number,18,750);
  const date=new Date(bill.issuedAt);
  put(t('thermal.date')+': '+(Number.isNaN(date.getTime())?bill.issuedAt:date.toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})),16);
  // Customer identity belongs on the receipt whenever it was supplied, not only on tracked-order or photo templates.
  if(bill.customerName||bill.customerPhone||bill.customerAddress){
    y+=compact?2:4;
    if(bill.customerName)put(t('receipt.customer')+': '+bill.customerName,compact?14:16,650);
    if(bill.customerPhone)put(t('common.phone')+': '+bill.customerPhone,compact?14:16,600);
    if(bill.customerAddress)put(t('receipt.address')+': '+bill.customerAddress,compact?13:15,550);
  }
  if(bill.status==='VOIDED')put(t('thermal.voided'),19,800,'center');
  if(itemized)rule();
  put(t('bill.productService'),compact?16:18,750);
  y+=compact?1:4;
  for(const [i,line] of bill.lines.entries()){
    put((i+1)+'. '+line.description,compact?17:19,700);
    pair(receiptUnitDisplay(line).quantity+' × '+receiptUnitDisplay(line).price,formatBDT(line.lineTotalMinor),compact?15:17,700);
    for(const s of originalSerialPrintLines(line.originalSerials,language))put(s,compact?15:17,550);
      for(const s of originalBatchPrintLines(line.originalBatches,language))put(s,compact?15:17,550);
    y+=compact?3:8;
  }
  if(bill.discountMinor&&bill.discountMinor>0){
    pair(t('receipt.subtotal'),formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+bill.discountMinor),compact?15:17,650);
    const discountLabel=t('bill.discount')+discountRate;
    pair(discountLabel,'−'+formatBDT(bill.discountMinor),compact?15:17,700);
  }
  if(bill.coupon?.appliedMinor)pair((language==='bn'?'কুপন':'Coupon')+': '+bill.coupon.code,'−'+formatBDT(bill.coupon.appliedMinor),compact?15:17,700);
  if(bill.taxMinor&&bill.taxMinor>0)pair(t('receipt.tax'),formatBDT(bill.taxMinor),compact?15:17,650);
  rule();
  pair(t('receipt.total'),formatBDT(bill.totalMinor),paper==='POS58'?(bold?24:21):(bold?29:26),850);
  y+=bold?12:7;
  for(const payment of bill.payments)pair(paymentName(payment.method,language),formatBDT(payment.amountMinor),17,600);
  const paid=bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
  const due=bill.dueMinor===undefined?BigInt(bill.totalMinor)-paid:BigInt(bill.dueMinor);
  if(bill.trackedOrder){
    pair(t('thermal.paid'),formatBDT(Number(paid)),17,700);
    if(due>0n)pair(t('receipt.balance'),formatBDT(Number(due)),18,800);
    if(bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED')put(t('thermal.deliveryPending'),17,750);
  }else if(due>0n)pair(t('thermal.remaining'),formatBDT(Number(due)),18,800);
  adjustmentEvidence(compact?15:17);
  rule();
  put(bill.footer||t('receipt.thanks'),17,600,'center');
  put('Powered by Ozzyl Billing',12,500,'center');
  y+=25;
  }
  // Draw the same scannable QR in the preview, Web print, USB and Bluetooth
  // ESC/POS raster; do not rely on model-specific native QR commands.
  const qr=receiptQrMatrix(bill);
  const moduleDots=paper==='POS58'?4:5;
  const qrDots=(qr.size+8)*moduleDots; // Includes 4 white modules on each side.
  if(qrDots>usable)throw new Error('Receipt QR exceeds printer width');
  y+=12;
  put(language==='bn'?'বিলের তথ্য স্ক্যান করুন':'Scan receipt details',paper==='POS58'?15:18,650,'center');
  y+=8;
  operations.push({kind:'qr',y,moduleDots,size:qr.size,data:qr.data});
  y+=qrDots+14;
  if(y>30000)throw new Error('This receipt is too long for this Bluetooth printer. Use Print / PDF instead.');

  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=Math.ceil(y);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Canvas 2D is unavailable');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.textBaseline='alphabetic';
  for(const op of operations){
    if(op.kind==='shade'){ctx.fillStyle='#ebebeb';ctx.fillRect(margin,op.y,usable,op.height);}
    else if(op.kind==='frame'){
      ctx.strokeStyle='#050505';ctx.lineWidth=op.thickness;
      ctx.strokeRect(margin-8,op.y+1,usable+16,Math.max(4,op.height-2));
    }
    else if(op.kind==='rule'){ctx.fillStyle='#101010';ctx.fillRect(margin,op.y,usable,2);}
    else if(op.kind==='qr'){
      const qrDots=(op.size+8)*op.moduleDots;
      const left=Math.floor((width-qrDots)/2)+4*op.moduleDots;
      const top=op.y+4*op.moduleDots;
      ctx.fillStyle='#000000';
      for(let row=0;row<op.size;row++)for(let col=0;col<op.size;col++){
        if(op.data[row*op.size+col])ctx.fillRect(left+col*op.moduleDots,top+row*op.moduleDots,op.moduleDots,op.moduleDots);
      }
    }
    else {ctx.fillStyle='#050505';ctx.textAlign=op.align;ctx.font=font(op.weight,op.size);ctx.fillText(op.text,op.x,op.y);}
  }
  return canvas;
}

export function* receiptEscPosCommands(canvas:HTMLCanvasElement,cutMode:ReceiptCutMode='OFF'):Generator<Uint8Array>{
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Unable to read receipt bitmap');
  yield Uint8Array.from([0x1b,0x40]); // ESC @ init
  yield* escPosRasterStrips(ctx.getImageData(0,0,canvas.width,canvas.height),48);
  yield Uint8Array.from([0x0a,0x0a,0x0a]); // Move past the print head before the optional cutter.
  const cutter=receiptCutCommand(cutMode);
  if(cutter)yield cutter; // Never cut when disabled or when this printer lacks a cutter.
}
