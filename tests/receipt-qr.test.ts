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
