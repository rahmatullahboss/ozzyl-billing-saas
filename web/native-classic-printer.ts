import {Capacitor,registerPlugin} from '@capacitor/core';
import type {PrintableInvoice} from './InvoiceTemplates.js';
import type {ReceiptTemplate} from '../shared/print-profile-contract.js';
import {renderThermalReceipt,receiptEscPosCommands,type ReceiptCutMode} from './thermal-receipt.js';

export type PairedClassicPrinter={name:string;address:string};

/** In-session receipt identity for explicit reprint confirmation; no customer data. */
export function classicReceiptPrintKey(bill:Pick<PrintableInvoice,'number'|'issuedAt'|'storeName'>|undefined,printerAddress:string|null):string|null{
  if(!bill||!printerAddress)return null;
  return JSON.stringify([printerAddress.toUpperCase(),bill.number,bill.issuedAt,bill.storeName]);
}
export function requiresClassicReprintConfirmation(lastSentKey:string|null,currentKey:string|null):boolean{
  return Boolean(lastSentKey&&currentKey&&lastSentKey===currentKey);
}

type NativeClassicPrinterPlugin={
  listPaired:()=>Promise<{printers:PairedClassicPrinter[]}>;
  connect:(options:{address:string})=>Promise<PairedClassicPrinter>;
  write:(options:{base64:string})=>Promise<void>;
  disconnect:()=>Promise<void>;
};
const printer=registerPlugin<NativeClassicPrinterPlugin>('OzzylClassicPrinter');
export const hasNativeClassicPrinter=()=>Capacitor.getPlatform()==='android';

export function encodeClassicPrinterChunk(chunk:Uint8Array):string{
  if(!chunk.length||chunk.length>4096)throw new Error('Classic printer packet must be 1–4096 bytes');
  let binary='';
  for(const byte of chunk)binary+=String.fromCharCode(byte);
  return btoa(binary);
}
export function listPairedClassicPrinters():Promise<{printers:PairedClassicPrinter[]}>{
  if(!hasNativeClassicPrinter())throw new Error('Only the Android app can use Bluetooth Classic');
  return printer.listPaired();
}
export async function connectClassicPrinter(address:string):Promise<PairedClassicPrinter>{
  if(!hasNativeClassicPrinter())throw new Error('Android app is required');
  if(!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(address))throw new Error('Invalid paired printer');
  return printer.connect({address});
}
export async function disconnectClassicPrinter():Promise<void>{
  if(!hasNativeClassicPrinter())return;
  await printer.disconnect();
}
/** Shared bounded ESC/POS packets for native Bluetooth Classic and Android USB. */
export function* nativeEscPosChunks(canvas:HTMLCanvasElement,cutMode:ReceiptCutMode='OFF'):Generator<Uint8Array>{
  for(const command of receiptEscPosCommands(canvas,cutMode)){
    for(let offset=0;offset<command.length;offset+=4096){
      yield command.subarray(offset,offset+4096);
    }
  }
}

/** Each packet is sent exactly once; never retry a failed receipt automatically. */
export async function printClassicReceipt(bill:PrintableInvoice,paper:'POS58'|'POS80',
  options:{template?:ReceiptTemplate;cutMode?:ReceiptCutMode;onProgress?:(sent:number,total:number)=>void}={}):Promise<void>{
  if(!hasNativeClassicPrinter())throw new Error('Android app is required');
  const canvas=await renderThermalReceipt(bill,paper,options.template);
  await printClassicCanvas(canvas,options);
}
/** Reuse the same bounded Classic SPP packets for non-financial ticket canvases. */
export async function printClassicCanvas(
  canvas:HTMLCanvasElement,
  options:{cutMode?:ReceiptCutMode;onProgress?:(sent:number,total:number)=>void}={}
):Promise<void>{
  if(!hasNativeClassicPrinter())throw new Error('Android app is required');
  const chunks=[...nativeEscPosChunks(canvas,options.cutMode)];
  for(let i=0;i<chunks.length;i++){
    await printer.write({base64:encodeClassicPrinterChunk(chunks[i])});
    options.onProgress?.(i+1,chunks.length);
  }
}
