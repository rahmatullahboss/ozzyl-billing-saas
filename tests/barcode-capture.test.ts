import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KeyboardBarcodeCollector,normalizeProductBarcode} from '../web/retail/barcode-capture.js';

test('scanner collects a rapid Code 128 HID sequence terminated with Enter',()=>{
  const detector=new KeyboardBarcodeCollector();
  let result:string|null=null;
  [...'O100001','Enter'].forEach((key,i)=>{result=detector.feed(key,100+i*12)??result;});
  assert.equal(result,'O100001');
  assert.equal(detector.feed('Enter',500),null);
});

test('consecutive scans and optional scanner Tab suffix remain separate',()=>{
  const detector=new KeyboardBarcodeCollector();
  let result:string|null=null;
  for(let n=0;n<2;n++){
    for(const [i,key] of [...'O100001',n===0?'Enter':'Tab'].entries()){
      const candidate=detector.feed(key,100+n*250+i*14);
      if(candidate)result=candidate;
    }
    assert.equal(result,'O100001');
    result=null;
  }
});

test('slow typing, incomplete IDs, ordinary keyboard shortcuts, stray suffix rejected',()=>{
  const detector=new KeyboardBarcodeCollector();
  for(const [i,key] of [...'O100001'].entries())detector.feed(key,i*180);
  assert.equal(detector.feed('Enter',1500),null);
  for(const [i,key] of [...'O100'].entries())detector.feed(key,2000+i*10);
  assert.equal(detector.feed('Enter',2070),null);
  for(const key of ['/', 'F8','ArrowDown','Enter'])assert.equal(detector.feed(key,2500),null);
});

test('HID keeps box QR AIM and manufacturer UPC scans distinct',()=>{
  const collector=new KeyboardBarcodeCollector();
  for(const [i,key] of [...']Q3B0123456789ABCDEF'].entries())
    assert.equal(collector.feed(key,100+i*10),null);
  assert.equal(collector.feed('Enter',310),'B0123456789ABCDEF');
  for(const [i,key] of [...'036000291452'].entries())
    assert.equal(collector.feed(key,450+i*10),null);
  assert.equal(collector.feed('Enter',585),'00036000291452');
});
test('internal scan normalization supports uppercase and an optional AIM Code128 prefix',()=>{
  assert.equal(normalizeProductBarcode(' o100001 '),'O100001');
  assert.equal(normalizeProductBarcode(']C0O100001'),'O100001');
  assert.equal(normalizeProductBarcode(']C1O100001'),'O100001');
  assert.equal(normalizeProductBarcode('036000291452'),'00036000291452');
  assert.equal(normalizeProductBarcode(']E0036000291452'),'00036000291452');
  assert.equal(normalizeProductBarcode(']C1B0123456789ABCDEF'),'B0123456789ABCDEF');
  assert.equal(normalizeProductBarcode(']Q3B0123456789ABCDEF'),'B0123456789ABCDEF');
  assert.equal(normalizeProductBarcode('01234567'),null);
  assert.equal(normalizeProductBarcode('O100001extra'),null);
  assert.equal(normalizeProductBarcode('O1234567890123'),null);
});
