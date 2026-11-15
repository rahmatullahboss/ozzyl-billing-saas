import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeClassicPrinterChunk,hasNativeClassicPrinter,classicReceiptPrintKey,requiresClassicReprintConfirmation} from '../web/native-classic-printer.js';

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
test('same Classic invoice on the same printer requires explicit consent before another copy',()=>{
  const bill={number:'000015',issuedAt:'2026-11-15T12:29:00+06:00',storeName:'Demo'};
  const first=classicReceiptPrintKey(bill,'AA:BB:CC:DD:EE:FF');
  assert.ok(first);
  assert.equal(requiresClassicReprintConfirmation(null,first),false);
  // Only after the transport confirms all packets does the UI mark it sent.
  assert.equal(requiresClassicReprintConfirmation(first,first),true);
  assert.equal(requiresClassicReprintConfirmation(first,classicReceiptPrintKey({...bill,number:'000016'},'AA:BB:CC:DD:EE:FF')),false);
  assert.equal(requiresClassicReprintConfirmation(first,classicReceiptPrintKey(bill,'00:11:22:33:44:55')),false);
  assert.equal(classicReceiptPrintKey(bill,null),null);
  assert.equal(classicReceiptPrintKey(undefined,'AA:BB:CC:DD:EE:FF'),null);
  assert.equal(classicReceiptPrintKey(bill,'aa:bb:cc:dd:ee:ff'),first);
});
