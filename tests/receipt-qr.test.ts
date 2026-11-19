import assert from 'node:assert/strict';
import test from 'node:test';
import {receiptQrMatrix,receiptQrPayload,receiptQrSvgPath} from '../web/receipt-qr.js';

const receipt={
  number:'INV-2026-000125',
  storeName:'Test Store',
  issuedAt:'2026-11-19T17:00:00+06:00',
  totalMinor:79500
};

test('receipt QR uses the original invoice reference, not a fabricated public URL',()=>{
  const payload=receiptQrPayload(receipt);
  assert.match(payload,/Invoice: INV-2026-000125/);
  assert.match(payload,/Store: Test Store/);
  assert.match(payload,/Total BDT: 795\.00/);
  assert.doesNotMatch(payload,/https?:\/\//);
  assert.equal(payload,receiptQrPayload(receipt));
});

test('receipt QR has printable M-level modules and a 4-module quiet zone',()=>{
  const matrix=receiptQrMatrix(receipt);
  const svg=receiptQrSvgPath(receipt);
  assert.ok(matrix.size>20);
  assert.equal(matrix.data.length,matrix.size*matrix.size);
  assert.equal(svg.viewSize,matrix.size+8);
  assert.ok(svg.path.startsWith('M'));
  const filled=Array.from(matrix.data).filter(Boolean).length;
  assert.equal(svg.path.split('z').length-1,filled);
});

test('QR payload removes embedded newlines from store name',()=>{
  const payload=receiptQrPayload({...receipt,storeName:'Store\nFake: broken'});
  assert.match(payload,/Store: Store Fake: broken/);
  assert.doesNotMatch(payload,/Store: Store\nFake:/);
});

test('203-DPI POS58/POS80 QR dots decode back to the identical Bengali invoice data',async()=>{
  const {RGBLuminanceSource,BinaryBitmap,HybridBinarizer,QRCodeReader,DecodeHintType}=await import('@zxing/library');
  const bill={...receipt,storeName:'আপনার দোকান'};
  const {size,data}=receiptQrMatrix(bill);
  for(const moduleDots of [4,5]){
    const width=(size+8)*moduleDots;
    const pixels=new Int32Array(width*width);
    pixels.fill(255);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      if(!data[y*size+x])continue;
      for(let py=0;py<moduleDots;py++)for(let px=0;px<moduleDots;px++){
        pixels[((y+4)*moduleDots+py)*width+((x+4)*moduleDots+px)]=0;
      }
    }
    const source=new RGBLuminanceSource(pixels,width,width);
    const bitmap=new BinaryBitmap(new HybridBinarizer(source));
    const hints=new Map([[DecodeHintType.PURE_BARCODE,true]]);
    assert.equal(new QRCodeReader().decode(bitmap,hints).getText(),receiptQrPayload(bill));
  }
});
