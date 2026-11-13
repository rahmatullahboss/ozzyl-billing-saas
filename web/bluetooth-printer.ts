import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {renderThermalReceipt,receiptEscPosCommands,type ReceiptCutMode} from './thermal-receipt.js';

const BASE='-0000-1000-8000-00805f9b34fb';
/** Known BLE serial/printer services. An arbitrary writable GATT device is never used. */
export const BLE_PRINTER_SERVICES=[
  '0000ffe0'+BASE,
  '0000ff00'+BASE,
  '0000fff0'+BASE,
  '000018f0'+BASE,
  '000018f1'+BASE,
  // Proprietary AE30 mini-printers are not assumed to speak ESC/POS.
  '49535343-fe7d-4ae5-8fa9-9fafd205e455'
] as const;

/**
 * BLE GATT write size depends on the negotiated MTU and printer firmware.
 * 188/256 are manual high-throughput options, not a claimed safe universal MTU.
 */
export const BLE_CHUNK_SIZES=[20,64,128,188,256] as const;
export type BleChunkSize=(typeof BLE_CHUNK_SIZES)[number];
export function isBleChunkSize(value:number):value is BleChunkSize{
  return BLE_CHUNK_SIZES.some(size=>size===value);
}
type WriteProperties={write:boolean;writeWithoutResponse:boolean};
export type PrinterCharacteristic={
  uuid:string;properties:WriteProperties;
  writeValueWithResponse?:(data:BufferSource)=>Promise<void>;
  writeValueWithoutResponse?:(data:BufferSource)=>Promise<void>;
  writeValue?:(data:BufferSource)=>Promise<void>;
};
type PrinterService={getCharacteristics:()=>Promise<PrinterCharacteristic[]>};
export type PrinterDevice={
  name?:string;id:string;
  gatt?:{connected:boolean;connect:()=>Promise<{getPrimaryService:(uuid:string)=>Promise<PrinterService>}>;disconnect:()=>void};
  addEventListener?:(type:string,listener:()=>void)=>void;
};
type BluetoothNavigator={requestDevice:(options:{acceptAllDevices:true;optionalServices:readonly string[]})=>Promise<PrinterDevice>};
export type PrinterConnection={device:PrinterDevice;characteristic:PrinterCharacteristic;serviceUuid:string};

export function hasWebBluetooth():boolean{
  return typeof navigator!=='undefined'&&!!(navigator as Navigator & {bluetooth?:BluetoothNavigator}).bluetooth&&
    typeof window!=='undefined'&&window.isSecureContext;
}
export async function connectBlePrinter():Promise<PrinterConnection>{
  const bluetooth=(navigator as Navigator & {bluetooth?:BluetoothNavigator}).bluetooth;
  if(!bluetooth||!window.isSecureContext)throw new Error('Android Chrome ও HTTPS-এ Web Bluetooth চালু থাকতে হবে।');
  // Must be invoked directly by the user's button click; do not put await before requestDevice.
  const device=await bluetooth.requestDevice({acceptAllDevices:true,optionalServices:BLE_PRINTER_SERVICES});
  if(!device.gatt)throw new Error('এই ডিভাইসটি BLE GATT connection দেয় না।');
  const server=await device.gatt.connect();
  for(const uuid of BLE_PRINTER_SERVICES){
    try{
      const service=await server.getPrimaryService(uuid);
      const characteristics=await service.getCharacteristics();
      const candidates=characteristics.filter(c=>c.properties.write||c.properties.writeWithoutResponse);
      // Prefer common printer data-write endpoints if several writable characteristics are present.
      candidates.sort((a,b)=>(
        /(ffe1|ff02|fff1|2af1)/i.test(b.uuid)?1:0)-
        (/(ffe1|ff02|fff1|2af1)/i.test(a.uuid)?1:0)
      );
      if(candidates.length)return {device,characteristic:candidates[0],serviceUuid:uuid};
    }catch{
      // Device may not expose this allowed service; continue looking for a printer data service.
    }
  }
  device.gatt.disconnect();
  throw new Error('এই প্রিন্টারে সমর্থিত BLE ESC/POS write service পাওয়া যায়নি। Bluetooth Classic/SPP হলে Android printer app ব্যবহার করুন।');
}
export function disconnectBlePrinter(connection:PrinterConnection|null):void{
  if(connection?.device.gatt?.connected)connection.device.gatt.disconnect();
}

/**
 * Receipt data stays in the browser and is sent only to the paired printer.
 * No automatic retry: a failed write may already have printed a partial receipt.
 */
export async function printBleReceipt(
  connection:PrinterConnection,
  bill:PrintableInvoice,
  paper:'POS58'|'POS80',
  options:{chunkSize?:BleChunkSize;template?:ReceiptTemplate;cutMode?:ReceiptCutMode;onProgress?:(done:number,total:number)=>void}={}
):Promise<void>{
  if(!connection.device.gatt?.connected)throw new Error('Bluetooth connection বিচ্ছিন্ন হয়েছে। আবার কানেক্ট করুন।');
  const canvas=await renderThermalReceipt(bill,paper,options.template);
  return printBleCanvas(connection,canvas,options);
}

/** Shared transport for authenticated receipts and independent information tickets. */
export async function printBleCanvas(
  connection:PrinterConnection,
  canvas:HTMLCanvasElement,
  options:{chunkSize?:BleChunkSize;cutMode?:ReceiptCutMode;onProgress?:(done:number,total:number)=>void}={}
):Promise<void>{
  if(!connection.device.gatt?.connected)throw new Error('Bluetooth connection বিচ্ছিন্ন হয়েছে। আবার কানেক্ট করুন।');
  const commandCount=Math.ceil(canvas.height/48)+2+(options.cutMode&&options.cutMode!=='OFF'?1:0);
  let done=0;
  const chunkSize=options.chunkSize??20;
  if(!isBleChunkSize(chunkSize))throw new Error('Unsupported BLE packet size');
  for(const packet of receiptEscPosCommands(canvas,options.cutMode)){
    for(let start=0;start<packet.length;start+=chunkSize){
      if(!connection.device.gatt.connected)throw new Error('প্রিন্ট চলাকালে Bluetooth বিচ্ছিন্ন হয়েছে। আংশিক রসিদ বের হতে পারে।');
      const chunk=new Uint8Array(packet.subarray(start,start+chunkSize));
      const characteristic=connection.characteristic;
      if(characteristic.properties.write&&characteristic.writeValueWithResponse){
        await characteristic.writeValueWithResponse(chunk);
      }else if(characteristic.properties.writeWithoutResponse&&characteristic.writeValueWithoutResponse){
        await characteristic.writeValueWithoutResponse(chunk);
        await new Promise<void>(resolve=>setTimeout(resolve,12));
      }else if(characteristic.writeValue){
        await characteristic.writeValue(chunk);
      }else throw new Error('Printer write characteristic is not usable.');
    }
    done++;
    options.onProgress?.(done,commandCount);
  }
}
