import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gtinCheckDigit,manufacturerBarcode,normalizeRetailScan,validatedManufacturerBarcodes} from '../shared/barcode-standards.js';
test('Known GTIN checksum and leading-zero UPC/EAN canonical identity',()=>{
  assert.equal(gtinCheckDigit('400638133393'),1);
  assert.deepEqual(manufacturerBarcode('4006381333931'),{code:'4006381333931',gtin14:'04006381333931',format:'EAN13'});
  assert.equal(normalizeRetailScan('036000291452'),normalizeRetailScan('0036000291452'));
  assert.equal(normalizeRetailScan(']E0036000291452'),normalizeRetailScan('036000291452'));
  assert.equal(manufacturerBarcode('96385074')?.format,'EAN8');
  assert.equal(normalizeRetailScan(']C0O100001'),'O100001');
  assert.equal(normalizeRetailScan(']C1O100001'),'O100001');
  assert.equal(normalizeRetailScan('b0123456789abcdef'),'B0123456789ABCDEF');
  assert.equal(normalizeRetailScan(']C1B0123456789ABCDEF'),'B0123456789ABCDEF');
  assert.equal(normalizeRetailScan(']Q3B0123456789ABCDEF'),'B0123456789ABCDEF');
});
test('Rejects unverified numeric labels, random keystrokes, malformed AIM and bad checksums',()=>{
  for(const invalid of ['12345678','4006381333932','036000291453','123','TEST-001','https://evil.com','000123456789012345',' ]X0O100001','O1234']){
    assert.equal(normalizeRetailScan(invalid),null,invalid);
  }
});
test('Manufacturer alias list enforces canonical uniqueness and max count',()=>{
  assert.equal(validatedManufacturerBarcodes(['036000291452','96385074']).length,2);
  assert.throws(()=>validatedManufacturerBarcodes(['036000291452','0036000291452']),/ডুপ্লিকেট/);
  assert.throws(()=>validatedManufacturerBarcodes(['invalid']),/চেক ডিজিট/);
  assert.throws(()=>validatedManufacturerBarcodes(Array(6).fill('96385074')),/সর্বোচ্চ/);
});
