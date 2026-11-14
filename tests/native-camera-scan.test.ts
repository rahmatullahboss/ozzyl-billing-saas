import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approvedCameraCode} from '../web/retail/native-scan-policy.js';

test('live camera accepts Ozzyl products, Smart Pack QR and checksum-valid manufacturer codes',()=>{
  assert.equal(approvedCameraCode(['O123456']), 'O123456');
  assert.equal(approvedCameraCode([' ]C0o1234567890 ']),'O1234567890');
  assert.equal(approvedCameraCode(['https://evil.test/?code=O123456','O987654']), 'O987654');
  assert.equal(approvedCameraCode(['O123456789012']), 'O123456789012');
  assert.equal(approvedCameraCode(['0123456789012']), '00123456789012');
  assert.equal(approvedCameraCode(['B0123456789ABCDEF']), 'B0123456789ABCDEF');
  assert.equal(approvedCameraCode([']Q3B0123456789ABCDEF']), 'B0123456789ABCDEF');
});
test('does not treat unrelated QR, contact, text or invalid EAN as a POS product',()=>{
  for(const values of [
    ['https://billing.ozzyl.com/api/shops/1'],
    ['0123456789013'],
    ['B0123456789ABCDEG'],
    ['BEGIN:VCARD\nFN:Someone\nEND:VCARD'],
    ['javascript:alert(1)'],
    ['O123'], ['O1234567890123'],
    ['O123456\nO654321'], [''],
    ['O'.repeat(129)]
  ])assert.equal(approvedCameraCode(values),null,JSON.stringify(values));
});
test('camera normalizes checksum-valid EAN-13 to GTIN14 before shop-scoped lookup',()=>{
  assert.equal(approvedCameraCode(['0123456789012']),'00123456789012');
  assert.equal(approvedCameraCode([']E00123456789012']),'00123456789012');
});
test('ignores invalid frames and picks first valid product when more than one is visible',()=>{
  assert.equal(approvedCameraCode(['NOT-A-PRODUCT','O333222','O444555']),'O333222');
  assert.equal(approvedCameraCode([]),null);
});
