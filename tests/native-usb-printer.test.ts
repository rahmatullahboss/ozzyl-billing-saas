import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {nativeEscPosChunks} from '../web/native-classic-printer.js';
import {
  hasNativeUsbPrinter,sendUsbPackets,usbReceiptPrintKey,usbReprintNeedsConsent
} from '../web/native-usb-printer.js';

const printer={name:'USB 1234:5678',deviceId:7,vendorId:1234,productId:5678,interfaceClass:7};

test('USB receipt key retains exact device and invoice identity; uncertain attempt requires consent',()=>{
  const bill={number:'INV001',issuedAt:'2026-11-26',storeName:'Ozzyl'};
  const key=usbReceiptPrintKey(printer,bill);
  assert.ok(key);
  assert.equal(usbReprintNeedsConsent(key,key),true);
  assert.equal(usbReprintNeedsConsent(key,usbReceiptPrintKey(printer,{...bill,number:'INV002'})),false);
  assert.equal(usbReprintNeedsConsent(key,usbReceiptPrintKey({...printer,deviceId:8},bill)),false);
  assert.equal(usbReceiptPrintKey(printer,undefined,'ticket:123'),
    usbReceiptPrintKey(printer,undefined,'ticket:123'));
  assert.equal(usbReceiptPrintKey(null,bill),null);
  assert.equal(usbReceiptPrintKey(printer),null);
  assert.equal(hasNativeUsbPrinter(),false);
});

test('USB sends bounded ESC/POS packet once, in order, and never automatically retries after failure',async()=>{
  const sent:string[]=[];
  const progress:number[]=[];
  const packets=[Uint8Array.from([0x1b,0x40]),new Uint8Array(4096).fill(127),new Uint8Array(12).fill(55)];
  await assert.rejects(
    sendUsbPackets(packets,async base64=>{
      sent.push(base64);
      if(sent.length===2)throw Error('uncertain USB transfer');
    },n=>progress.push(n)),
    /uncertain USB transfer/
  );
  assert.equal(sent.length,2,'failed packet never resent and next packet not sent');
  assert.deepEqual(progress,[1]);
  assert.deepEqual([...Buffer.from(sent[0],'base64')],[0x1b,0x40]);
  await assert.rejects(sendUsbPackets([new Uint8Array(4097)],async()=>{}),/safe bounds/);
  await assert.rejects(sendUsbPackets([new Uint8Array(0)],async()=>{}),/safe bounds/);
});

test('USB and Classic reuse exact raster ESC/POS packet boundaries',()=>{
  const image={width:384,height:2,data:new Uint8ClampedArray(384*2*4).fill(255)};
  const canvas={width:384,height:2,getContext:()=>({getImageData:()=>image})} as unknown as HTMLCanvasElement;
  const packets=[...nativeEscPosChunks(canvas,'OFF')];
  assert.ok(packets.length>=3);
  assert.ok(packets.every(p=>p.length>=1&&p.length<=4096));
  assert.deepEqual([...packets[0]],[0x1b,0x40]);
  assert.deepEqual([...packets.at(-1)!],[10,10,10]);
  const cut=[...nativeEscPosChunks(canvas,'FULL')];
  assert.ok(cut.length>packets.length);
  assert.deepEqual([...cut.at(-1)!],[0x1d,0x56,0x00]);
});

test('Android USB Host, explicit non-exported permission receiver and Bluetooth coexist',()=>{
  const manifest=readFileSync('android/app/src/main/AndroidManifest.xml','utf8');
  const activity=readFileSync('android/app/src/main/java/com/ozzyl/billing/MainActivity.java','utf8');
  assert.match(manifest,/android.hardware.usb.host[^>]+android:required="false"/);
  assert.match(manifest,/OzzylUsbPermissionReceiver"[\s\S]*?android:exported="false"/);
  for(const name of ['OzzylClassicPrinterPlugin','OzzylUsbPrinterPlugin','OzzylSystemPrintPlugin'])
    assert.ok(activity.includes('registerPlugin('+name+'.class)'));
});
