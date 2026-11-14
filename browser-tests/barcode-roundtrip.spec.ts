import {test,expect} from '@playwright/test';
import {PNG} from 'pngjs';
import {BinaryBitmap,HybridBinarizer,MultiFormatReader,RGBLuminanceSource,DecodeHintType,BarcodeFormat} from '@zxing/library';
import {labelSymbol,printJobHtml,defaultLabelOptions} from '../src/labels.js';

function decodePng(buffer:Buffer,kind:BarcodeFormat):string{
  const png=PNG.sync.read(buffer);
  const pixels=new Int32Array(png.width*png.height);
  for(let i=0;i<pixels.length;i++){
    const k=i*4;
    pixels[i]=((png.data[k+3]<<24)|(png.data[k]<<16)|(png.data[k+1]<<8)|png.data[k+2])|0;
  }
  const source=new RGBLuminanceSource(pixels,png.width,png.height);
  const hints=new Map<DecodeHintType,unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS,[kind]);
  hints.set(DecodeHintType.TRY_HARDER,true);
  const reader=new MultiFormatReader();
  reader.setHints(hints);
  return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}
test('Vector labels survive Chrome rasterization and decode Code 128 at 203/300 DPI and QR',async({browser})=>{
  const context=await browser.newContext({deviceScaleFactor:3,viewport:{width:720,height:480}});
  const page=await context.newPage();
  try{
    const code='O100001';
    for(const dpi of [203,300] as const){
      const symbol=labelSymbol(code,'CODE128',dpi,14);
      await page.setContent(`<html><body style="margin:0;background:white"><div id="symbol" style="display:inline-block;padding:5mm;background:white">${symbol.svg}</div></body></html>`);
      const img=await page.locator('#symbol').screenshot({scale:'device'});
      expect(decodePng(img,BarcodeFormat.CODE_128)).toBe(code);
    }
    const qr=labelSymbol(code,'QR',203);
    await page.setContent(`<html><body style="margin:0;background:white"><div id="symbol" style="display:inline-block;padding:4mm;background:white">${qr.svg}</div></body></html>`);
    expect(decodePng(await page.locator('#symbol').screenshot({scale:'device'}),BarcodeFormat.QR_CODE)).toBe(code);
    // Larger 100x50 mm preset must also retain a precise PDF MediaBox.
    await page.setContent(printJobHtml([{product:{id:'synthetic',name:'পণ্য',sku:'',unitPriceMinor:0,barcodeCode:code,trackStock:true,stockOnHand:1},copies:1}],{...defaultLabelOptions,widthMm:100,heightMm:50}));
    const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const match=/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(pdf.toString('latin1'));
    expect(match).not.toBeNull();
    expect(Math.abs(Number(match![1])-100*72/25.4)).toBeLessThan(2);
    expect(Math.abs(Number(match![2])-50*72/25.4)).toBeLessThan(2);
  }finally{await context.close();}
});

test('Smart Pack QR remains scan-decodable after Chrome rasterization at 203 and 300 DPI',async({browser})=>{
  const context=await browser.newContext({deviceScaleFactor:3,viewport:{width:640,height:480}});
  const page=await context.newPage();
  const boxCode='B0123456789ABCDEF';
  try{
    for(const dpi of [203,300] as const){
      const symbol=labelSymbol(boxCode,'QR',dpi);
      await page.setContent(`<html><body style="margin:0;background:white"><div id="symbol" style="display:inline-block;padding:4mm;background:white">${symbol.svg}</div></body></html>`);
      const png=await page.locator('#symbol').screenshot({scale:'device'});
      expect(decodePng(png,BarcodeFormat.QR_CODE)).toBe(boxCode);
    }
  }finally{await context.close();}
});
test('Manufacturer EAN/UPC label prints decode from the same 203/300 DPI SVG as PDF',async({browser})=>{
  const context=await browser.newContext({deviceScaleFactor:203/96,viewport:{width:720,height:480}});
  const page=await context.newPage();
  try{
    for(const dpi of [203,300] as const){
      for(const [kind,code,format] of [
        ['EAN13','4006381333931',BarcodeFormat.EAN_13],
        ['EAN8','96385074',BarcodeFormat.EAN_8],
        ['UPCA','036000291452',BarcodeFormat.UPC_A]
      ] as const){
        const symbol=labelSymbol(code,kind,dpi,14);
        await page.setContent(`<html><body style="margin:0;background:white"><div id="symbol" style="display:inline-block;padding:5mm;background:white">${symbol.svg}</div></body></html>`);
        const actual=decodePng(await page.locator('#symbol').screenshot({scale:'device'}),format);
        expect(actual).toBe(code);
      }
    }
  }finally{await context.close();}
});
test('38x25 Code 128 is decodable from Chrome rasterization at 203 thermal-printer DPI',async({browser})=>{
  const context=await browser.newContext({deviceScaleFactor:203/96,viewport:{width:600,height:450}});
  const page=await context.newPage();
  try{
    const code='O100001';
    const product={id:'synthetic',name:'Brick',sku:'',unitPriceMinor:1330,barcodeCode:code,trackStock:false,stockOnHand:0};
    await page.setContent(printJobHtml([{product,copies:1}],defaultLabelOptions));
    const raster=await page.locator('.label').screenshot({scale:'device'});
    expect(decodePng(raster,BarcodeFormat.CODE_128)).toBe(code);
  }finally{await context.close();}
});
