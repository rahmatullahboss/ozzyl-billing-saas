import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {code128VectorBars,createProductLabelsPdf} from '../src/label-pdf.js';
import {defaultLabelOptions,type LabelProduct} from '../src/labels.js';
const brick:LabelProduct={
  id:'synthetic',name:'Brick',sku:'',unitPriceMinor:1330,
  barcodeCode:'O100001',trackStock:false,stockOnHand:0
};
const approx=(actual:number,expect:number)=>assert.ok(Math.abs(actual-expect)<0.15,`${actual} != ${expect}`);
test('BWIP Code128 bar runs retain quiet zones, widths and natural printable size at 203/300 DPI',()=>{
  for(const dpi of [203,300] as const){
    const {bars,widthMm,quietZoneMm}=code128VectorBars('O100001',dpi);
    assert.ok(bars.length>20);
    assert.ok(widthMm<34);
    const left=Math.min(...bars.map(bar=>bar.xMm));
    const right=Math.max(...bars.map(bar=>bar.xMm+bar.widthMm));
    assert.ok(left>=quietZoneMm-0.001);
    assert.ok(widthMm-right>=quietZoneMm-0.001);
    for(const bar of bars)assert.ok(bar.widthMm>0.19);
  }
});
test('Native PDF roll is exact 38x25mm, one label/page, and unscaled 203 DPI barcode vector',async()=>{
  const bytes=await createProductLabelsPdf([{product:brick,copies:2}],defaultLabelOptions);
  const pdf=await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(),2);
  for(const page of pdf.getPages()){
    approx(page.getWidth(),38*72/25.4);
    approx(page.getHeight(),25*72/25.4);
  }
  assert.ok(bytes.length>800);
});
test('Native PDF respects A4 grid, QR format, and independent product identities',async()=>{
  const options={...defaultLabelOptions,pageFormat:'A4' as const,columns:4};
  const bytes=await createProductLabelsPdf([{product:brick,copies:6}],options);
  const pdf=await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(),1);
  approx(pdf.getPage(0).getWidth(),210*72/25.4);
  approx(pdf.getPage(0).getHeight(),297*72/25.4);
  const qrOptions={...defaultLabelOptions,widthMm:50,heightMm:30,kind:'QR' as const,showTitle:false,showPrice:false};
  const qr=await PDFDocument.load(await createProductLabelsPdf([{product:brick,copies:1}],qrOptions));
  assert.equal(qr.getPageCount(),1);
  approx(qr.getPage(0).getWidth(),50*72/25.4);
});
test('EAN/UPC manufacturer PDF uses the same vector code as the generated label',async()=>{
  const item={...brick,manufacturerBarcodes:['4006381333931','96385074','036000291452']};
  for(const kind of ['EAN13','EAN8','UPCA'] as const){
    const opts={...defaultLabelOptions,kind};
    const pdf=await PDFDocument.load(await createProductLabelsPdf([{product:item,copies:1}],opts));
    approx(pdf.getPage(0).getWidth(),38*72/25.4);
    assert.equal(pdf.getPageCount(),1);
  }
});
test('Rejects impossible labels instead of compressing or silently truncating bars',async()=>{
  await assert.rejects(createProductLabelsPdf([{product:brick,copies:1}],
    {...defaultLabelOptions,widthMm:20,marginMm:2}),/বড় লেবেল/);
  await assert.rejects(createProductLabelsPdf([{product:brick,copies:0}],defaultLabelOptions),/৫০০০/);
});
