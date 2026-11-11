import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {instantTicketPdf} from '../web/instant-ticket-pdf.js';
import {labelPdfBase64,androidFileExportAvailable} from '../web/native-file-export.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';

const PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9dHvwAAAAASUVORK5CYII=';
const canvas=(height=650)=>({width:576,height,toDataURL:()=>`data:image/png;base64,${PNG}`}) as unknown as HTMLCanvasElement;
const near=(value:number,expected:number)=>assert.ok(Math.abs(value-expected)<.6,`${value} != ${expected}`);

test('reuse browser-raster PNG for true-size PDF: POS58, POS80, A4, A5 and Letter',async()=>{
  for(const paper of ['POS58','POS80','A5','A4','LETTER'] as PrintPaper[]){
    const bytes=await instantTicketPdf(canvas(),paper);
    const pdf=await PDFDocument.load(bytes);
    const page=pdf.getPage(0);
    near(page.getWidth(),paper==='POS58'?58*72/25.4:paper==='POS80'?80*72/25.4:paper==='A5'?148*72/25.4:paper==='A4'?210*72/25.4:612);
    if(paper==='POS58'||paper==='POS80')assert.ok(page.getHeight()>180);
    else near(page.getHeight(),paper==='A5'?210*72/25.4:paper==='A4'?297*72/25.4:792);
    assert.equal(pdf.getPageCount(),1);
    assert.deepEqual(Buffer.from(labelPdfBase64(bytes),'base64'),Buffer.from(bytes));
  }
  assert.equal(androidFileExportAvailable(),false);
});

test('fail closed on invalid/oversized or impossible-to-fit ticket',async()=>{
  await assert.rejects(instantTicketPdf(canvas(7000),'POS80'),/dimensions/);
  await assert.rejects(instantTicketPdf({width:0,height:10,toDataURL:()=>''} as unknown as HTMLCanvasElement,'A4'),/dimensions/);
  await assert.rejects(instantTicketPdf(canvas(5200),'A5'),/exceeds the paper/);
});
