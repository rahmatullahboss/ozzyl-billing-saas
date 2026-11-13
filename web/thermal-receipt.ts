import {formatBDT} from '../src/money.js';
import {getStoredLanguage,translate,type AppLanguage} from './i18n.js';
import {formatSaleQuantity,UNIT_LABEL} from '../shared/quantity-units.js';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import {resolvedTemplateForPaper,type ReceiptTemplate} from '../shared/print-profile-contract.js';
import {THERMAL_DOTS,escPosRasterStrips} from './escpos-raster.js';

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
  |{kind:'shade';y:number;height:number};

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

  if(photo){
    // These three photo-derived layouts share the authorised financial snapshot.
    // Never rasterize the mockup: it contains fictitious example amounts and people.
    const labels=photoClean?{customer:'Customer',mobile:'Mobile',receipt:'Invoice',date:'Date',cashier:'Cashier',total:'Grand Total',paid:'Paid',due:'Due',subtotal:'Subtotal',discount:'Discount',thanks:'Thank you for shopping!'}:
      photoBilingual?{customer:'গ্রাহক (Customer)',mobile:'মোবাইল (Phone)',receipt:'রসিদ নং (Receipt No)',date:'তারিখ (Date)',cashier:'ক্যাশিয়ার',total:'সর্বমোট (Total)',paid:'পরিশোধিত (Paid)',due:'বাকি (Due)',subtotal:'উপমোট',discount:'ছাড়',thanks:'ধন্যবাদ, আবার আসবেন!'}:
      {customer:'গ্রাহক',mobile:'মোবাইল',receipt:'বিল নং',date:'তারিখ',cashier:'ক্যাশিয়ার',total:'সর্বমোট',paid:'পরিশোধিত',due:'বাকি',subtotal:'উপমোট',discount:'ছাড়',thanks:'ধন্যবাদ, আবার আসবেন!'};
    const section=(name:string)=>{
      if(photoPremium){operations.push({kind:'shade',y,height:29});y+=3;put(name,18,850);y+=6;}
      else{rule();put(name,17,750);}
    };
    const gap=paper==='POS58'?5:8;
    put(bill.storeName||'OZZYL',paper==='POS58'?27:34,850,photoClean?'left':'center');
    if(bill.storeAddress){y+=2;put(bill.storeAddress,16,550,photoClean?'left':'center');}
    if(bill.storePhone)put(t('receipt.phone')+': '+bill.storePhone,16,600,photoClean?'left':'center');
    rule();
    if(photoBilingual)put('বিক্রয় রসিদ (Sales Receipt)',paper==='POS58'?20:24,850,'center');
    if(photoPremium)section('গ্রাহক তথ্য  /  লেনদেন তথ্য');
    if(bill.customerName)put(labels.customer+': '+bill.customerName,18,750);
    if(bill.customerPhone)put(labels.mobile+': '+bill.customerPhone,17,600);
    if(bill.customerAddress)put(t('receipt.address')+': '+bill.customerAddress,15,550);
    pair(labels.receipt,'#'+bill.number,18,750);
    const date=new Date(bill.issuedAt);
    put(labels.date+': '+(Number.isNaN(date.getTime())?bill.issuedAt:date.toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})),15,600);
    if(bill.cashierName)put(labels.cashier+': '+bill.cashierName,16,600);
    if(bill.payments.length)put((photoClean?'Payment':'পেমেন্ট')+': '+bill.payments.map(p=>paymentName(p.method,language)).join(', '),16,600);
    if(bill.status==='VOIDED')put(t('thermal.voided'),20,850,'center');
    section(photoClean?'ITEM  /  QTY  /  RATE  /  AMOUNT':photoBilingual?'পণ্যের নাম (Item) / পরিমাণ / মূল্য':'পণ্যের বিবরণ / পরিমাণ / মোট');
    for(const [i,line] of bill.lines.entries()){
      pair((i+1)+'. '+line.description,formatBDT(line.lineTotalMinor),paper==='POS58'?17:19,800);
      put(formatSaleQuantity(line.quantity,line.unitCode??'PCS')+' × '+formatBDT(line.unitPriceMinor)+(line.unitCode&&line.unitCode!=='PCS'?' / '+UNIT_LABEL[line.unitCode]:''),15,600);
      y+=gap;
    }
    rule();
    if(bill.discountMinor&&bill.discountMinor>0){
      pair(labels.subtotal,formatBDT((bill.subtotalMinor??bill.totalMinor-(bill.taxMinor??0))+bill.discountMinor),16,650);
      pair(labels.discount,'−'+formatBDT(bill.discountMinor),16,650);
    }
    if(bill.coupon?.appliedMinor)pair((photoClean?'Coupon':'কুপন')+': '+bill.coupon.code,'−'+formatBDT(bill.coupon.appliedMinor),16,650);
    if(bill.taxMinor&&bill.taxMinor>0)pair(t('receipt.tax'),formatBDT(bill.taxMinor),16,650);
    if(photoPremium||photoBilingual)operations.push({kind:'shade',y,height:37});
    y+=4;
    pair(labels.total,formatBDT(bill.totalMinor),paper==='POS58'?22:27,850);
    y+=4;
    const paid=bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
    pair(labels.paid,formatBDT(Number(paid)),17,750);
    const outstanding=bill.dueMinor??Math.max(0,bill.totalMinor-Number(paid));
    if(outstanding>0)pair(labels.due,formatBDT(outstanding),19,850);
    if(bill.trackedOrder&&bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED')put(t('thermal.deliveryPending'),16,750);
    if(bill.creditAdjustedMinor&&bill.creditAdjustedMinor>0)pair(t('receipt.nonCash'),formatBDT(bill.creditAdjustedMinor),16,650);
    if(bill.refundRecordedMinor&&bill.refundRecordedMinor>0)pair(t('receipt.refunds'),formatBDT(bill.refundRecordedMinor),16,650);
    rule();
    put(bill.footer||labels.thanks,18,750,'center');
    put('Powered by Ozzyl Billing',13,550,'center');
    y+=17; // Modest paper clearance; transport sends cutter feed separately.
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
  if(bill.status==='VOIDED')put(t('thermal.voided'),19,800,'center');
  if(itemized)rule();
  put(t('bill.productService'),compact?16:18,750);
  y+=compact?1:4;
  for(const [i,line] of bill.lines.entries()){
    put((i+1)+'. '+line.description,compact?17:19,700);
    pair(formatSaleQuantity(line.quantity,line.unitCode??'PCS')+' × '+formatBDT(line.unitPriceMinor)+(line.unitCode&&line.unitCode!=='PCS'?'/'+UNIT_LABEL[line.unitCode]:''),formatBDT(line.lineTotalMinor),compact?15:17,700);
    y+=compact?3:8;
  }
  rule();
  pair(t('receipt.total'),formatBDT(bill.totalMinor),paper==='POS58'?(bold?24:21):(bold?29:26),850);
  y+=bold?12:7;
  for(const payment of bill.payments)pair(paymentName(payment.method,language),formatBDT(payment.amountMinor),17,600);
  const paid=bill.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
  const due=BigInt(bill.totalMinor)-paid;
  if(bill.trackedOrder){
    if(bill.customerName)put(t('receipt.customer')+': '+bill.customerName,16);
    pair(t('thermal.paid'),formatBDT(Number(paid)),17,700);
    if(due>0n)pair(t('receipt.balance'),formatBDT(Number(due)),18,800);
    if(bill.status==='POSTED'&&bill.deliveryStage!=='FULFILLED')put(t('thermal.deliveryPending'),17,750);
  }else if(due>0n)pair(t('thermal.remaining'),formatBDT(Number(due)),18,800);
  rule();
  put(bill.footer||t('receipt.thanks'),17,600,'center');
  put('Powered by Ozzyl Billing',12,500,'center');
  y+=25;
  }
  if(y>30000)throw new Error('This receipt is too long for this Bluetooth printer. Use Print / PDF instead.');

  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=Math.ceil(y);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Canvas 2D is unavailable');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.textBaseline='alphabetic';
  for(const op of operations){
    if(op.kind==='shade'){ctx.fillStyle='#ebebeb';ctx.fillRect(margin,op.y,usable,op.height);}
    else if(op.kind==='rule'){ctx.fillStyle='#222';ctx.fillRect(margin,op.y,usable,2);}
    else {ctx.fillStyle='#111';ctx.textAlign=op.align;ctx.font=font(op.weight,op.size);ctx.fillText(op.text,op.x,op.y);}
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
