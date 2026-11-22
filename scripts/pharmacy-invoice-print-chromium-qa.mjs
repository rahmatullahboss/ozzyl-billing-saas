// Synthetic Chromium-only receipt rendering. No DB, provider, or printer access.
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {PRINT_TEMPLATES} from '../shared/print-profile-contract.js';
let server,browser;
try{
 server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
 await server.listen();
 const address=server.httpServer.address();
 assert.equal(address.address,'127.0.0.1');
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto('http://127.0.0.1:'+address.port+'/qa-thermal-single-source.html');
 const result=await page.evaluate(async templates=>{
   const {renderThermalReceipt}=await import('/thermal-receipt.ts');
   const bill={number:'QA-01',issuedAt:'2026-11-22T10:00:00+06:00',status:'POSTED',storeName:'Synthetic pharmacy',storeAddress:'',storePhone:'',storeLogoDataUrl:null,footer:'',totalMinor:500,lines:[{description:'Synthetic medicine',quantity:'5',unitPriceMinor:100,lineTotalMinor:500}],payments:[{method:'CASH',amountMinor:500}]};
   const withBatch={...bill,lines:[{...bill.lines[0],originalBatches:[
     {batchNumber:'LOT-A',expiresOn:'2027-01-10',manufacturer:'Maker-A',soldBase:'3',handoverId:null},
     {batchNumber:'LOT-B',expiresOn:'2027-02-20',manufacturer:'Maker-B',soldBase:'2',handoverId:null}
   ]}]};
   const proto=CanvasRenderingContext2D.prototype,original=proto.fillText;
   const results=[];
   let text=[];
   proto.fillText=function(value,...args){text.push(String(value));return original.call(this,value,...args)};
   try{
    for(const language of ['bn','en']){
     localStorage.setItem('ozzyl.billing.ui.language',language);
     for(const template of templates){
      const baseline=await renderThermalReceipt(bill,template.paperSize,template.id);
      text=[];
      const printed=await renderThermalReceipt(withBatch,template.paperSize,template.id);
      const full=text.join(' ');
      results.push({id:template.id,language,width:printed.width,baseline:baseline.height,height:printed.height,
        exact:['LOT-A','LOT-B','2027-01-10','2027-02-20','Maker-A','Maker-B'].every(v=>full.includes(v)),
        quantity:full.includes(language==='bn'?'3 পিস':'3 pcs')&&full.includes(language==='bn'?'2 পিস':'2 pcs'),
        rasterChanged:baseline.toDataURL()!==printed.toDataURL()});
     }
    }
   }finally{proto.fillText=original}
   return results;
 },PRINT_TEMPLATES.filter(t=>t.printerType==='THERMAL').map(t=>({id:t.id,paperSize:t.paperSize})));
 for(const r of result){
   assert.ok(r.exact&&r.quantity&&r.rasterChanged&&r.height>r.baseline,JSON.stringify(r));
   console.log('PHARMACY_PRINT_PASS',r.id,r.language,r.width,r.height);
 }
 assert.equal(result.length,28);
 console.log(JSON.stringify({status:'PHARMACY_THERMAL_CHROMIUM_PASS',groups:result.length,device:false}));
 let pageGroups=0;
 const pageTemplates=PRINT_TEMPLATES.filter(t=>t.paperSize==='A4'||t.paperSize==='A5');
 for(const language of ['bn','en']){
   await page.evaluate(lang=>localStorage.setItem('ozzyl.billing.ui.language',lang),language);
   await page.reload();
   for(const template of pageTemplates){
     await page.evaluate(async t=>{
       const {mountPhotoReceipt}=await import('/photo-receipt-qa-harness.tsx');
       mountPhotoReceipt(t.paperSize,t.id,0,[{batchNumber:'PAGE-LOT',expiresOn:'2027-01-10',manufacturer:'Page-Maker',soldBase:'1',handoverId:null}]);
     },{paperSize:template.paperSize,id:template.id});
     const paper=page.locator('#photo-thermal-test-root .receipt-paper');
     await paper.getByText(language==='bn'?'মূল ব্যাচ: PAGE-LOT · মেয়াদ: 2027-01-10 · 1 পিস':'Original batch: PAGE-LOT · Expiry: 2027-01-10 · 1 pcs',{exact:true}).waitFor();
     assert.ok((await paper.innerText()).includes('Page-Maker'));
     assert.ok(await paper.getByText('PAGE-LOT',{exact:false}).count()===1);
     pageGroups++;console.log('PHARMACY_PAGE_PASS',template.id,language);
   }
 }
 assert.equal(pageGroups,16);
 console.log(JSON.stringify({status:'PHARMACY_PAGE_CHROMIUM_PASS',groups:pageGroups,device:false}));
 const pdfProof=await page.evaluate(async()=>{
   const {createCustomerInvoicePdf}=await import('/customer-invoice-pdf.ts');
   const sample={invoice:{number:'QA-123',issuedAt:'2026-11-22T10:00:00+06:00',status:'POSTED',storeName:'Synthetic pharmacy',customerName:'Synthetic customer',lines:[{description:'Synthetic medicine',quantity:'4',lineTotalMinor:400,originalBatches:[{batchNumber:'PDF-LOT-A',expiresOn:'2027-01-10',manufacturer:'PDF-Maker-A',soldBase:'3'},{batchNumber:'PDF-LOT-B',expiresOn:'2027-02-20',manufacturer:'PDF-Maker-B',soldBase:'1'}]}]},original:{totalMinor:400,initialPaidMinor:400},current:{status:'POSTED',collectedMinor:400,refundedMinor:0,creditMinor:0,internalCreditAppliedMinor:0,internalCreditReleasedMinor:0,outstandingMinor:0,payments:[]},installments:[]};
   const proto=CanvasRenderingContext2D.prototype,original=proto.fillText;
   const results=[];let text=[];
   proto.fillText=function(value,...args){text.push(String(value));return original.call(this,value,...args)};
   try{
     for(const lang of ['bn','en']){
       text=[];const bytes=await createCustomerInvoicePdf(sample,lang);
       results.push({lang,bytes:bytes.length,validHeader:String.fromCharCode(...bytes.slice(0,5))==='%PDF-',exact:['PDF-LOT-A','PDF-LOT-B','PDF-Maker-A','PDF-Maker-B','2027-01-10','2027-02-20',lang==='bn'?'3 পিস':'3 pcs',lang==='bn'?'1 পিস':'1 pcs'].every(value=>text.join(' ').includes(value))});
     }
   }finally{proto.fillText=original}
   return results;
 });
 for(const proof of pdfProof){assert.ok(proof.validHeader&&proof.exact&&proof.bytes>0,JSON.stringify(proof));console.log('PHARMACY_DIGITAL_PDF_PASS',proof.lang,proof.bytes);}
 assert.equal(pdfProof.length,2);
}finally{await browser?.close();await server?.close()}
