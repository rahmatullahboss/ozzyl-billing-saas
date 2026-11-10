import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
const modulePath='/@fs'+process.cwd()+'/src/label-pdf.ts';
test('38x25 Brick label creates vector PDF in real Chromium with Bangla/English canvas text',async({page})=>{
  await page.goto('/');
  const encoded=await page.evaluate(async(path)=>{
    const {createProductLabelsPdf}=await import(/* @vite-ignore */ path);
    const item={id:'synthetic',name:'ইট Brick',sku:'',unitPriceMinor:1330,
      barcodeCode:'O100001',trackStock:false,stockOnHand:0};
    const options={widthMm:38,heightMm:25,gapMm:2,marginMm:1,columns:1,
      pageFormat:'ROLL' as const,dpi:203 as const,kind:'CODE128' as const,
      showTitle:true,showPrice:true,showSku:false};
    const bytes=await createProductLabelsPdf([{product:item,copies:2}],options);
    return Array.from(bytes);
  },modulePath);
  const doc=await PDFDocument.load(Uint8Array.from(encoded));
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getPage(0).getWidth()).toBeCloseTo(38*72/25.4,1);
  expect(doc.getPage(0).getHeight()).toBeCloseTo(25*72/25.4,1);
  // A single repeated product should embed only one text image, not one per page.
  const xobjs=doc.context.enumerateIndirectObjects().filter(([,obj])=>
    obj.toString().includes('/Subtype /Image'));
  expect(xobjs.length).toBeLessThanOrEqual(2);
});
