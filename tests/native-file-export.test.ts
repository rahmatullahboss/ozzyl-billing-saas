import {test} from 'node:test';
import assert from 'node:assert/strict';
import {labelPdfBase64,androidFileExportAvailable} from '../web/native-file-export.js';

test('valid PDF bytes survive binary-to-base64 conversion, including high bytes',()=>{
  const bytes=Uint8Array.from([37,80,68,70,45,10,0,127,128,255]);
  assert.deepEqual(Buffer.from(labelPdfBase64(bytes),'base64'),Buffer.from(bytes));
  assert.equal(androidFileExportAvailable(),false);
});
test('reject invalid, empty, oversized or non-PDF labels',()=>{
  assert.throws(()=>labelPdfBase64(new Uint8Array()),/মাপ/);
  assert.throws(()=>labelPdfBase64(new TextEncoder().encode('NOT A PDF!')),/PDF ডেটা/);
  assert.throws(()=>labelPdfBase64(new Uint8Array(12*1024*1024+1)),/মাপ/);
});
test('handles large valid PDF without argument overflow',()=>{
  const bytes=new Uint8Array(600000).fill(0xa5);
  bytes.set(new TextEncoder().encode('%PDF-'));
  const decoded=Buffer.from(labelPdfBase64(bytes),'base64');
  assert.equal(decoded.length,bytes.length);
  assert.equal(decoded[599999],0xa5);
});
