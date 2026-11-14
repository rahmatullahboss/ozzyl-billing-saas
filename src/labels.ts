import {code128,ean8,ean13,upca,drawingSVG} from '@bwip-js/generic';
import {SCANNABLE_INTERNAL_BARCODE,manufacturerBarcode} from '../shared/barcode-standards.js';
import QRCode from 'qrcode';
import {UNIT_LABEL} from '../shared/quantity-units.js';

export type LabelKind='CODE128'|'QR'|'EAN8'|'EAN13'|'UPCA';
export type LabelPageFormat='ROLL'|'A4'|'A5';
export type LabelOptions={
  widthMm:number;heightMm:number;gapMm:number;marginMm:number;columns:number;
  pageFormat:LabelPageFormat;dpi:203|300;kind:LabelKind;
  showTitle:boolean;showPrice:boolean;showSku:boolean;
};
export type LabelProduct={id:string;name:string;sku:string;unitPriceMinor:number;barcodeCode:string;manufacturerBarcodes?:string[];trackStock:boolean;stockOnHand:number;unitCode?:import('../shared/quantity-units.js').UnitCode};
export type LabelQueueItem={product:LabelProduct;copies:number};
export const LABEL_PRESETS=[
  {widthMm:38,heightMm:25},{widthMm:40,heightMm:30},{widthMm:50,heightMm:25},
  {widthMm:50,heightMm:30},{widthMm:50,heightMm:50},{widthMm:60,heightMm:40},{widthMm:100,heightMm:50}
] as const;
export const defaultLabelOptions:LabelOptions={
  widthMm:38,heightMm:25,gapMm:2,marginMm:1,columns:1,pageFormat:'ROLL',dpi:203,
  kind:'CODE128',showTitle:true,showPrice:true,showSku:false
};
export function validateLabelOptions(o:LabelOptions){
  if(!Number.isFinite(o.widthMm)||o.widthMm<20||o.widthMm>150)throw Error('প্রস্থ ২০–১৫০ মিমি হতে হবে');
  if(!Number.isFinite(o.heightMm)||o.heightMm<15||o.heightMm>150)throw Error('উচ্চতা ১৫–১৫০ মিমি হতে হবে');
  if(!Number.isFinite(o.gapMm)||o.gapMm<0||o.gapMm>15)throw Error('ফাঁক ০–১৫ মিমি হতে হবে');
  if(!Number.isFinite(o.marginMm)||o.marginMm<0||o.marginMm>12)throw Error('মার্জিন ০–১২ মিমি হতে হবে');
  if(!Number.isInteger(o.columns)||o.columns<1||o.columns>8)throw Error('কলাম ১–৮ হতে হবে');
  if(!['ROLL','A4','A5'].includes(o.pageFormat))throw Error('কাগজের ধরন সঠিক নয়');
  if(o.dpi!==203&&o.dpi!==300)throw Error('২০৩ বা ৩০০ DPI নির্বাচন করুন');
  if(!['CODE128','QR','EAN8','EAN13','UPCA'].includes(o.kind))throw Error('কোডের ধরন সঠিক নয়');
  if(o.pageFormat==='ROLL'&&o.columns!==1)throw Error('থার্মাল রোলের জন্য এক কলাম নির্বাচন করুন');
  const sheetW=o.pageFormat==='A4'?210:o.pageFormat==='A5'?148:0;
  if(sheetW>0&&o.columns*o.widthMm+(o.columns-1)*o.gapMm>sheetW-10)
    throw Error('শিটের নির্ধারিত কলামে লেবেলগুলো ফিট হচ্ছে না');
  if(o.widthMm-2*o.marginMm<16||o.heightMm-2*o.marginMm<10)
    throw Error('মার্জিন কমান অথবা বড় লেবেল নিন');
}
function svgDimensions(svg:string){
  const r=/viewBox="0 0 ([0-9]+) ([0-9]+)"/.exec(svg);
  if(!r)throw Error('বারকোড তৈরি করা যায়নি');
  return {width:Number(r[1]),height:Number(r[2])};
}
export function selectedLabelBarcode(item:LabelProduct,kind:LabelKind):string{
  if(kind==='CODE128'||kind==='QR')return item.barcodeCode;
  const code=item.manufacturerBarcodes?.find(raw=>manufacturerBarcode(raw)?.format===kind);
  if(!code)throw Error('এই পণ্যে '+kind+' বারকোড নেই; Code 128 নির্বাচন করুন অথবা পণ্যের আসল কোড সেভ করুন');
  return code;
}
export function labelSymbol(code:string,kind:LabelKind,dpi:203|300,barHeightMm=10){
  if(kind==='CODE128'||kind==='QR'){
    if(!SCANNABLE_INTERNAL_BARCODE.test(code))throw Error('ইন্টারনাল বারকোড সঠিক নয়');
  }else if(manufacturerBarcode(code)?.format!==kind){
    throw Error('ম্যানুফ্যাকচারারের '+kind+' বারকোড বা চেক ডিজিট সঠিক নয়');
  }
  if(kind!=='QR'){
    // BWIPP/Code 128 determines the checksum. 10 narrow modules of padding on BOTH sides.
    // 203 dpi => 2 printer dots/module; 300 dpi => 3 printer dots/module.
    // Render at EXACT integer-dot scale. Never resample a 2-dot SVG to 1.5 dots.
    const moduleDots=dpi===203?2:3;
    const encoder=kind==='EAN8'?ean8:kind==='EAN13'?ean13:kind==='UPCA'?upca:code128;
    const bcid=kind==='EAN8'?'ean8':kind==='EAN13'?'ean13':kind==='UPCA'?'upca':'code128';
    const raw=encoder({bcid,text:code,scale:moduleDots,height:12,paddingwidth:10,includetext:false},drawingSVG());
    const dims=svgDimensions(raw);
    const moduleMm=(moduleDots/dpi)*25.4;
    const widthMm=(dims.width/moduleDots)*moduleMm;
    const svg=raw.replace('<svg viewBox=',`<svg shape-rendering="crispEdges" width="${widthMm.toFixed(4)}mm" height="${barHeightMm.toFixed(2)}mm" viewBox=`);
    return {svg,widthMm,heightMm:barHeightMm,quietZoneModules:10,moduleMm,modules:dims.width/moduleDots};
  }
  const qr=QRCode.create(code,{errorCorrectionLevel:'M'});
  const n=qr.modules.size;
  const quiet=4;
  const moduleMm=(dpi===203?4/203:6/300)*25.4;
  const physicalMm=(n+quiet*2)*moduleMm;
  const parts:string[]=[];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.modules.get(x,y))parts.push(`M${x+quiet} ${y+quiet}h1v1h-1z`);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+8} ${n+8}" width="${physicalMm.toFixed(4)}mm" height="${physicalMm.toFixed(4)}mm" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path fill="#000000" d="${parts.join('')}"/></svg>`;
  return {svg,widthMm:physicalMm,heightMm:physicalMm,quietZoneModules:quiet,moduleMm,modules:n+8};
}
export function labelFit(item:LabelProduct,o:LabelOptions){
  validateLabelOptions(o);
  const usableW=o.widthMm-2*o.marginMm;
  const usableH=o.heightMm-2*o.marginMm;
  const barMaxHeight=usableH-(o.showTitle?3.2:0)-(o.showPrice?3.0:0)-(o.showSku&&item.sku?2.7:0)-4.0-1.4;
  const barHeight=o.kind==='QR'?undefined:Math.min(13,barMaxHeight);
  const symbol=labelSymbol(selectedLabelBarcode(item,o.kind),o.kind,o.dpi,Math.max(1,barHeight??10));
  const requiredH=o.kind==='QR'?symbol.heightMm:9;
  const fits=symbol.widthMm<=usableW+0.0001&&barMaxHeight>=requiredH;
  const reason=!fits?(symbol.widthMm>usableW
    ?`স্ক্যান-উপযোগী কোডের প্রস্থ ${symbol.widthMm.toFixed(1)} মিমি; ${usableW.toFixed(1)} মিমি জায়গায় ফিট হচ্ছে না। বড় লেবেল নিন।`
    :`কোডের উচ্চতার জন্য পর্যাপ্ত জায়গা নেই; বড় লেবেল নিন বা নাম/দাম বাদ দিন।`):'';
  return {...symbol,requiredH,usableW,usableH,fits,reason};
}
export function escapeHtml(text:string){return text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));}
export function renderLabel(item:LabelProduct,o:LabelOptions){
  const geometry=labelFit(item,o);
  if(!geometry.fits)throw Error(geometry.reason);
  const title=o.showTitle?`<div class="product-title">${escapeHtml(item.name)}</div>`:'';
  const price=o.showPrice?`<div class="product-price">Tk ${(item.unitPriceMinor/100).toFixed(2)}${item.unitCode&&item.unitCode!=='PCS'?' / '+escapeHtml(UNIT_LABEL[item.unitCode]):''}</div>`:'';
  const sku=o.showSku&&item.sku?`<div class="product-sku">SKU: ${escapeHtml(item.sku)}</div>`:'';
  return `<div class="label">${title}<div class="symbol" style="height:${geometry.heightMm.toFixed(3)}mm;width:${geometry.widthMm.toFixed(3)}mm">${geometry.svg}</div><div class="human-code">${escapeHtml(selectedLabelBarcode(item,o.kind))}</div>${sku}${price}</div>`;
}
export function printJobHtml(items:LabelQueueItem[],o:LabelOptions){
  validateLabelOptions(o);
  const count=items.reduce((s,item)=>s+item.copies,0);
  if(count<1||count>5000)throw Error('একবারে ১–৫০০০টি লেবেল প্রিন্ট করা যাবে');
  for(const item of items){
    if(!Number.isInteger(item.copies)||item.copies<0)throw Error('লেবেল সংখ্যা পূর্ণসংখ্যা হতে হবে');
    if(item.copies)labelFit(item.product,o).fits||(()=>{throw Error(labelFit(item.product,o).reason)})();
  }
  const labels=items.flatMap(({product,copies})=>Array.from({length:copies},()=>renderLabel(product,o)));
  const onRoll=o.pageFormat==='ROLL';
  const paperW=o.pageFormat==='A4'?210:148;
  const paperH=o.pageFormat==='A4'?297:210;
  const rows=Math.floor((paperH-10+o.gapMm)/(o.heightMm+o.gapMm));
  if(!onRoll&&rows<1)throw Error('নির্বাচিত লেবেল শিটে ফিট হচ্ছে না');
  const perPage=onRoll?1:rows*o.columns;
  const sheets:string[]=[];
  for(let i=0;i<labels.length;i+=perPage) {
    const body=labels.slice(i,i+perPage).join('');
    sheets.push(onRoll?body:`<section class="sheet">${body}</section>`);
  }
  const pageRule=onRoll?`${o.widthMm}mm ${o.heightMm}mm`:o.pageFormat;
  const bodyStyles=onRoll?
    `.label{break-after:page;page-break-after:always}.label:last-child{break-after:auto;page-break-after:auto}`:
    `.sheet{box-sizing:border-box;width:${paperW}mm;height:${paperH}mm;padding:5mm;display:grid;grid-template-columns:repeat(${o.columns},${o.widthMm}mm);grid-auto-rows:${o.heightMm}mm;gap:${o.gapMm}mm;align-content:start;justify-content:start;break-after:page;page-break-after:always}.sheet:last-child{break-after:auto;page-break-after:auto}`;
  return `<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>Ozzyl Barcode Labels — ${count}</title><style>
@page{size:${pageRule};margin:0}
html,body{margin:0;padding:0;background:white;color:#000;font-family:Arial,Helvetica,sans-serif}
*{box-sizing:border-box}
.label{width:${o.widthMm}mm;height:${o.heightMm}mm;padding:${o.marginMm}mm;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.2mm;background:#fff;color:#000;outline:0.1mm solid #ddd;outline-offset:-0.1mm;break-inside:avoid;page-break-inside:avoid}
.symbol{flex:none;max-width:none;overflow:visible;display:block}
.symbol svg{display:block;max-width:none;shape-rendering:crispEdges}
.product-title{max-width:100%;height:3mm;font-size:7pt;font-weight:700;line-height:3mm;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;text-align:center}
.product-price{font-size:7pt;line-height:2.8mm;height:2.8mm}
.product-sku{font-size:6pt;line-height:2.4mm;height:2.4mm;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.human-code{font-family:monospace;font-size:8pt;font-weight:bold;line-height:3.5mm;height:3.5mm;white-space:nowrap;letter-spacing:0.25mm}
${bodyStyles}
@media screen{body{background:#eee}.sheet{background:white;margin:8mm auto;box-shadow:0 3px 9px #bbb}.label{background:white}}
@media print{.label{outline:0}}
</style></head><body>${sheets.join('')}</body></html>`;
}
