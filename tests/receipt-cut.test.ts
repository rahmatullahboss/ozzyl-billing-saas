import assert from 'node:assert/strict';
import test from 'node:test';
import {receiptCutCommand,receiptEscPosCommands} from '../web/thermal-receipt.js';
import {storedReceiptCutMode,saveReceiptCutMode} from '../web/receipt-cut-settings.js';

function tinyCanvas():HTMLCanvasElement{
  const data=new Uint8ClampedArray(8*2*4).fill(255);
  return {width:8,height:2,
    getContext:()=>({getImageData:()=>({width:8,height:2,data})})} as unknown as HTMLCanvasElement;
}
const bytes=(packet:Uint8Array)=>Array.from(packet);

test('ESC/POS cutter full and partial use supported GS V bytes, OFF sends no cut',()=>{
  assert.equal(receiptCutCommand('OFF'),null);
  assert.deepEqual(bytes(receiptCutCommand('FULL')!),[0x1d,0x56,0x00]);
  assert.deepEqual(bytes(receiptCutCommand('PARTIAL')!),[0x1d,0x56,0x01]);
  assert.throws(()=>receiptCutCommand('BAD' as never),/Unsupported receipt cut mode/);
});
test('receipt sends cutter command once AFTER raster and feed, never for OFF',()=>{
  const noCut=[...receiptEscPosCommands(tinyCanvas())];
  const full=[...receiptEscPosCommands(tinyCanvas(),'FULL')];
  const partial=[...receiptEscPosCommands(tinyCanvas(),'PARTIAL')];
  assert.equal(noCut.length,3);
  assert.deepEqual(bytes(noCut[0]),[0x1b,0x40]);
  assert.deepEqual(bytes(noCut.at(-1)!),[0x0a,0x0a,0x0a]);
  assert.deepEqual(full.slice(0,-1).map(bytes),noCut.map(bytes));
  assert.deepEqual(bytes(full.at(-1)!),[0x1d,0x56,0x00]);
  assert.deepEqual(bytes(partial.at(-1)!),[0x1d,0x56,0x01]);
  assert.equal(full.filter(p=>p.length===3&&p[0]===0x1d&&p[1]===0x56).length,1);
});
test('printer-specific cut preferences persist and unknown printers remain OFF',()=>{
  const store=new Map<string,string>();
  const storage={
    getItem:(key:string)=>store.get(key)??null,
    setItem:(key:string,value:string)=>{store.set(key,value);}
  };
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
  try{
    assert.equal(storedReceiptCutMode('printer-a'),'OFF');
    saveReceiptCutMode('printer-a','FULL');
    saveReceiptCutMode('printer-b','PARTIAL');
    assert.equal(storedReceiptCutMode('printer-a'),'FULL');
    assert.equal(storedReceiptCutMode('printer-b'),'PARTIAL');
    assert.equal(storedReceiptCutMode('new-printer'),'OFF');
    saveReceiptCutMode('printer-a','OFF');
    assert.equal(storedReceiptCutMode('printer-a'),'OFF');
  }finally{
    if(old)Object.defineProperty(globalThis,'localStorage',old);
    else Reflect.deleteProperty(globalThis,'localStorage');
  }
});

test('BLE transport sends selected cut command last and never cuts by default',async()=>{
  const {printBleCanvas}=await import('../web/bluetooth-printer.js');
  const writes:number[][]=[];
  const connection={
    device:{id:'bluetooth-printer-test',gatt:{connected:true}},
    serviceUuid:'0000ffe0-test',
    characteristic:{
      uuid:'0000ffe1-test',properties:{write:true,writeWithoutResponse:false},
      writeValueWithResponse:async(data:BufferSource)=>{
        writes.push(Array.from(data as Uint8Array));
      }
    }
  } as Parameters<typeof printBleCanvas>[0];
  const progress:number[]=[];
  await printBleCanvas(connection,tinyCanvas(),{
    cutMode:'FULL',chunkSize:20,onProgress:(done,total)=>progress.push(done/total)
  });
  assert.deepEqual(writes.at(-1),[0x1d,0x56,0x00]);
  assert.deepEqual(writes.at(-2),[0x0a,0x0a,0x0a]);
  assert.equal(writes.filter(w=>w[0]===0x1d&&w[1]===0x56).length,1);
  assert.equal(progress.at(-1),1);
  writes.length=0;
  await printBleCanvas(connection,tinyCanvas());
  assert.deepEqual(writes.at(-1),[0x0a,0x0a,0x0a]);
  assert.equal(writes.filter(w=>w[0]===0x1d&&w[1]===0x56).length,0);
});
