import test from 'node:test';
import assert from 'node:assert/strict';
import {KeyboardBarcodeCollector} from '../web/retail/barcode-capture.js';

function scan(collector:KeyboardBarcodeCollector,code:string){
  let at=1000;
  for(const ch of code){assert.equal(collector.feed(ch,at),null);at+=10;}
  return collector.feed('Enter',at+10);
}

test('A00: configured unit mode recognizes Code128 unit identity',()=>{
  assert.equal(scan(new KeyboardBarcodeCollector(true),'MUS-BOX_12'),'MUS-BOX_12');
  assert.equal(scan(new KeyboardBarcodeCollector(false),'MUS-BOX_12'),null);
});

test('A00: configured unit scanner rejects ambiguous characters and stale HID timing',()=>{
  const detector=new KeyboardBarcodeCollector(true);
  assert.equal(scan(detector,'MUS@BOX'),null);
  assert.equal(detector.feed('M',1000),null);
  assert.equal(detector.feed('U',1250),null);
  assert.equal(detector.feed('Enter',1260),null);
  assert.equal(scan(detector,'CARTON120'),'CARTON120');
});

test('A00: legacy mode preserves existing internal barcode scanning',()=>{
  assert.equal(scan(new KeyboardBarcodeCollector(),'O100001'),
    scan(new KeyboardBarcodeCollector(true),'O100001'));
});
