import {PDFDocument,PrintScaling,rgb,type PDFImage,type PDFPage} from 'pdf-lib';
import QRCode from 'qrcode';
import {UNIT_LABEL} from '../shared/quantity-units.js';
import {labelFit,labelSymbol,selectedLabelBarcode,validateLabelOptions,type LabelKind,type LabelOptions,type LabelProduct,type LabelQueueItem} from './labels.js';

const pt=(mm:number)=>mm*72/25.4;
const px=(mm:number)=>mm*400/25.4;
const ink=rgb(0,0,0);

/** Code 128 is drawn as vector runs, not a scaled screenshot. The bwip-js
 * SVG is the SAME pinned encoder used for the HTML fallback. Only the
 * bar geometry is consumed; unfamiliar future SVG markup fails closed.
 */
export function barcodeVectorBars(code:string,kind:Exclude<LabelKind,'QR'>,dpi:203|300){
  const symbol=labelSymbol(code,kind,dpi,12);
  const view=/viewBox="0 0 (\d+) (\d+)"/.exec(symbol.svg);
  if(!view)throw Error('Code 128 vector viewBox unavailable');
  const viewW=Number(view[1]);
  const bars:{xMm:number;widthMm:number}[]=[];
  const paths=[...symbol.svg.matchAll(/<path\s+stroke="#000000"\s+stroke-width="(\d+)"\s+d="([^"]+)"\s*\/>/g)];
  if(!paths.length)throw Error('Code 128 vector paths unavailable');
  for(const [,stroke,path] of paths){
    const width=Number(stroke);
    const segments=[...path.matchAll(/M([\d.]+)\s+[\d.]+L\1\s+[\d.]+/g)];
    if(!segments.length||segments.length!==(path.match(/M/g)||[]).length)throw Error('Unknown Code 128 geometry');
    for(const match of segments){
      const center=Number(match[1]);
      bars.push({xMm:(center-width/2)/viewW*symbol.widthMm,widthMm:width/viewW*symbol.widthMm});
    }
  }
  if(bars.length<10)throw Error('Incomplete Code 128 bars');
  return {bars,widthMm:symbol.widthMm,quietZoneMm:symbol.moduleMm*10};
}
export const code128VectorBars=(code:string,dpi:203|300)=>barcodeVectorBars(code,'CODE128',dpi);
function labelTextLines(product:LabelProduct,opts:LabelOptions){
  const amount=(product.unitPriceMinor/100).toFixed(2);
  return {name:opts.showTitle?product.name:'',
    code:selectedLabelBarcode(product,opts.kind),
    sku:opts.showSku&&product.sku?'SKU: '+product.sku:'',
    price:opts.showPrice?'Tk '+amount+(product.unitCode&&product.unitCode!=='PCS'?' / '+UNIT_LABEL[product.unitCode]:''):''};
}
/** Transparent high-resolution text overlay. Keeps Bangla glyph shaping in
 * the browser without rasterizing ANY of the scannable barcode modules.
 */
function renderTextOverlay(product:LabelProduct,opts:LabelOptions,barTop:number,barHeight:number):Promise<Uint8Array|null>{
  if(typeof document==='undefined')return Promise.resolve(null);
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(px(opts.widthMm));
  canvas.height=Math.ceil(px(opts.heightMm));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Printer label text canvas unavailable');
  const painter=ctx;
  const lines=labelTextLines(product,opts);
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillStyle='#000';
  function draw(text:string,yMm:number,sizeMm:number,bold:boolean){
    if(!text)return;
    painter.font=`${bold?'bold ':''}${px(sizeMm)}px Arial, sans-serif`;
    const max=px(opts.widthMm-2*opts.marginMm);
    let val=text;
    while(val.length>1&&painter.measureText(val).width>max)val=val.slice(0,-2)+'…';
    painter.fillText(val,px(opts.widthMm/2),px(yMm));
  }
  if(lines.name)draw(lines.name,opts.marginMm+1.55,2.35,true);
  const below=barTop+barHeight;
  draw(lines.code,below+1.75,2.55,true);
  if(lines.sku)draw(lines.sku,below+4.1,1.8,false);
  if(lines.price)draw(lines.price,opts.heightMm-opts.marginMm-1.35,2.25,false);
  return new Promise((resolve,reject)=>canvas.toBlob(async blob=>{
    if(!blob)return reject(Error('Printer label text rendering failed'));
    resolve(new Uint8Array(await blob.arrayBuffer()));
  },'image/png'));
}
function drawVectorSymbol(page:PDFPage,product:LabelProduct,opts:LabelOptions,
  xMm:number,yBottomMm:number,barTop:number,barHeight:number){
  const geometry=labelFit(product,opts);
  if(!geometry.fits)throw Error(geometry.reason);
  const symX=xMm+(opts.widthMm-geometry.widthMm)/2;
  const symY=yBottomMm+opts.heightMm-barTop-barHeight;
  if(opts.kind!=='QR'){
    const {bars,widthMm}=barcodeVectorBars(selectedLabelBarcode(product,opts.kind),opts.kind,opts.dpi);
    if(Math.abs(widthMm-geometry.widthMm)>0.001)throw Error('Barcode geometry disagreement');
    for(const bar of bars){
      // HMS-tested heat-bleed compensation: 0.02 mm inset on each run edge.
      const width=bar.widthMm-0.04;
      if(width<=0)throw Error('Code 128 module below printable width');
      page.drawRectangle({x:pt(symX+bar.xMm+0.02),y:pt(symY),
        width:pt(width),height:pt(barHeight),color:ink});
    }
  }else{
    const qr=QRCode.create(product.barcodeCode,{errorCorrectionLevel:'M'});
    const module=geometry.moduleMm;
    for(let row=0;row<qr.modules.size;row++)for(let col=0;col<qr.modules.size;col++){
      if(!qr.modules.get(col,row))continue;
      page.drawRectangle({x:pt(symX+(col+4)*module),
        y:pt(symY+(qr.modules.size+3-row)*module),
        width:pt(module),height:pt(module),color:ink});
    }
  }
}
async function appendLabel(pdf:PDFDocument,page:PDFPage,item:LabelProduct,opts:LabelOptions,
  xMm:number,yBottomMm:number,textCache:Map<string,PDFImage>){ 
  const fit=labelFit(item,opts);
  if(!fit.fits)throw Error(fit.reason);
  const barHeight=fit.heightMm;
  const barTop=opts.marginMm+(opts.showTitle?3.35:0)+0.2;
  if(barTop+barHeight+3.5>opts.heightMm-opts.marginMm-(opts.showPrice?2.7:0)-(opts.showSku&&item.sku?2.2:0)){
    throw Error('Barcode and label text do not fit without overlap');
  }
  drawVectorSymbol(page,item,opts,xMm,yBottomMm,barTop,barHeight);
  // Every physical copy of one product reuses the same embedded PNG, saving
  // memory on 100s/1000s of roll labels. The barcode remains pure vector.
  const key=JSON.stringify([labelTextLines(item,opts),barTop,barHeight]);
  let png=textCache.get(key);
  if(!png){
    const text=await renderTextOverlay(item,opts,barTop,barHeight);
    if(text){
      png=await pdf.embedPng(text);
      textCache.set(key,png);
    }
  }
  if(png)page.drawImage(png,{x:pt(xMm),y:pt(yBottomMm),
    width:pt(opts.widthMm),height:pt(opts.heightMm)});
}
/** Native vector PDF: one physical label per page on roll, exact sheet grid for A4/A5.
 * PDF viewer gets a no-scaling preference, but the user must ALSO print at 100%.
 */
export async function createProductLabelsPdf(items:LabelQueueItem[],opts:LabelOptions):Promise<Uint8Array>{
  validateLabelOptions(opts);
  const count=items.reduce((sum,item)=>sum+item.copies,0);
  if(count<1||count>5000)throw Error('একবারে ১–৫০০০টি লেবেল প্রিন্ট করা যাবে');
  for(const item of items){
    if(!Number.isInteger(item.copies)||item.copies<0)throw Error('লেবেল সংখ্যা পূর্ণসংখ্যা হতে হবে');
    if(item.copies&&!labelFit(item.product,opts).fits)throw Error(labelFit(item.product,opts).reason);
  }
  const pdf=await PDFDocument.create();
  pdf.setTitle('Ozzyl Billing - vector product labels');
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const roll=opts.pageFormat==='ROLL';
  const paperW=roll?opts.widthMm:opts.pageFormat==='A4'?210:148;
  const paperH=roll?opts.heightMm:opts.pageFormat==='A4'?297:210;
  const rows=roll?1:Math.floor((paperH-10+opts.gapMm)/(opts.heightMm+opts.gapMm));
  const perPage=roll?1:rows*opts.columns;
  if(rows<1)throw Error('লেবেল কাগজে ফিট হচ্ছে না');
  let index=0;
  const textCache=new Map<string,PDFImage>();
  let page:PDFPage|undefined;
  for(const {product,copies} of items)for(let i=0;i<copies;i++){
    if(index%perPage===0)page=pdf.addPage([pt(paperW),pt(paperH)]);
    const position=index%perPage;
    const col=roll?0:position%opts.columns;
    const row=roll?0:Math.floor(position/opts.columns);
    const xMm=roll?0:5+col*(opts.widthMm+opts.gapMm);
    const yBottomMm=roll?0:paperH-5-opts.heightMm-row*(opts.heightMm+opts.gapMm);
    await appendLabel(pdf,page!,product,opts,xMm,yBottomMm,textCache);
    index++;
  }
  return await pdf.save();
}
