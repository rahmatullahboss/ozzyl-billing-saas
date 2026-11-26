import {Capacitor,registerPlugin} from '@capacitor/core';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {renderThermalReceipt,type ReceiptCutMode} from './thermal-receipt.js';
import {encodeClassicPrinterChunk,nativeEscPosChunks} from './native-classic-printer.js';

export type AttachedUsbPrinter={
  name:string;deviceId:number;vendorId:number;productId:number;interfaceClass:number;
};
type UsbPlugin={
  listAttached:()=>Promise<{printers:AttachedUsbPrinter[]}>;
  connect:(options:{deviceId:number})=>Promise<AttachedUsbPrinter>;
  write:(options:{base64:string})=>Promise<void>;
  disconnect:()=>Promise<void>;
};
const usb=registerPlugin<UsbPlugin>('OzzylUsbPrinter');
export const hasNativeUsbPrinter=()=>Capacitor.getPlatform()==='android';

export function usbReceiptPrintKey(
  printer:AttachedUsbPrinter|null,
  bill?:Pick<PrintableInvoice,'number'|'issuedAt'|'storeName'>,
  printIdentity?:string
):string|null{
  if(!printer||(!bill&&!printIdentity))return null;
  return JSON.stringify(['usb',printer.deviceId,printer.vendorId,printer.productId,
    printIdentity??[bill?.number,bill?.issuedAt,bill?.storeName]]);
}

/** A transport acknowledgment is not proof of printed paper. Even after a failed
 * or partial send, the UI must ask before attempting the same receipt again. */
export const usbReprintNeedsConsent=(previous:string|null,next:string|null)=>
  Boolean(previous&&next&&previous===next);

export async function listAttachedUsbPrinters():Promise<AttachedUsbPrinter[]>{
  if(!hasNativeUsbPrinter())throw Error('Android USB Host required');
  return (await usb.listAttached()).printers;
}
export async function connectUsbPrinter(deviceId:number):Promise<AttachedUsbPrinter>{
  if(!hasNativeUsbPrinter()||!Number.isSafeInteger(deviceId)||deviceId<0)
    throw Error('Select an attached Android USB printer');
  return await usb.connect({deviceId});
}
export async function disconnectUsbPrinter():Promise<void>{
  if(hasNativeUsbPrinter())await usb.disconnect();
}

/** Pure send loop. Every bounded packet is sent at most once; any uncertain
 * failure is terminal and must never trigger an automatic retry. */
export async function sendUsbPackets(
  packets:readonly Uint8Array[],
  write:(base64:string)=>Promise<void>,
  onProgress?:(sent:number,total:number)=>void
):Promise<void>{
  for(let i=0;i<packets.length;i++){
    const bytes=packets[i];
    if(bytes.length<1||bytes.length>4096)throw Error('USB print packet outside safe bounds');
    await write(encodeClassicPrinterChunk(bytes));
    onProgress?.(i+1,packets.length);
  }
}

export async function printUsbCanvas(
  canvas:HTMLCanvasElement,
  options:{cutMode?:ReceiptCutMode;onProgress?:(sent:number,total:number)=>void}={}
):Promise<void>{
  if(!hasNativeUsbPrinter())throw Error('Android USB Host required');
  const packets=[...nativeEscPosChunks(canvas,options.cutMode)];
  await sendUsbPackets(packets,base64=>usb.write({base64}),options.onProgress);
}
export async function printUsbReceipt(
  bill:PrintableInvoice,paper:'POS58'|'POS80',
  options:{template?:ReceiptTemplate;cutMode?:ReceiptCutMode;onProgress?:(sent:number,total:number)=>void}={}
):Promise<void>{
  if(!hasNativeUsbPrinter())throw Error('Android USB Host required');
  const canvas=await renderThermalReceipt(bill,paper,options.template);
  await printUsbCanvas(canvas,options);
}
