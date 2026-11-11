import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeClassicPrinterChunk,hasNativeClassicPrinter} from '../web/native-classic-printer.js';

test('Android Classic packet keeps binary ESC/POS bytes exactly',()=>{
  const source=Uint8Array.from([0x1b,0x40,0x00,0x0a,0xff]);
  assert.deepEqual(Buffer.from(encodeClassicPrinterChunk(source),'base64'),Buffer.from(source));
  assert.equal(hasNativeClassicPrinter(),false);
});
test('Bluetooth Classic rejects empty and oversized write packets',()=>{
  assert.throws(()=>encodeClassicPrinterChunk(new Uint8Array(0)),/1–4096/);
  assert.throws(()=>encodeClassicPrinterChunk(new Uint8Array(4097)),/1–4096/);
  assert.equal(Buffer.from(encodeClassicPrinterChunk(new Uint8Array(4096)),'base64').length,4096);
});
