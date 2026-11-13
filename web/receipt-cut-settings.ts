import type {ReceiptCutMode} from './thermal-receipt.js';

/**
 * Cutter capability is printer-specific: never infer it from POS58/POS80 paper.
 * The user enables it once for a paired printer; an unknown printer starts OFF.
 */
export function storedReceiptCutMode(printerId:string):ReceiptCutMode{
  if(!printerId||typeof localStorage==='undefined')return 'OFF';
  try{
    const mode=localStorage.getItem('ozzyl:escpos-cut:'+printerId);
    return mode==='FULL'||mode==='PARTIAL'?mode:'OFF';
  }catch{return 'OFF';}
}
export function saveReceiptCutMode(printerId:string,mode:ReceiptCutMode):void{
  if(!printerId||typeof localStorage==='undefined')return;
  if(mode!=='OFF'&&mode!=='FULL'&&mode!=='PARTIAL')throw Error('Unsupported cutter mode');
  try{localStorage.setItem('ozzyl:escpos-cut:'+printerId,mode);}catch{
    // Storage may be disabled; the selected mode still works for this session.
  }
}

/** BLE write size is paired-device specific; default 20 bytes avoids MTU assumptions. */
export type SavedBlePacketSize=20|64|128|188|256;
const BLE_PACKETS=[20,64,128,188,256] as const;
export function storedBlePacketSize(printerId:string):SavedBlePacketSize{
  if(!printerId||typeof localStorage==='undefined')return 20;
  try{
    const raw=localStorage.getItem('ozzyl:ble-packet:'+printerId);
    const size=raw===null?20:Number(raw);
    return BLE_PACKETS.some(n=>n===size)?size as SavedBlePacketSize:20;
  }catch{return 20;}
}
export function saveBlePacketSize(printerId:string,size:SavedBlePacketSize):void{
  if(!printerId||typeof localStorage==='undefined')return;
  if(!BLE_PACKETS.some(n=>n===size))throw Error('Unsupported BLE packet size');
  try{localStorage.setItem('ozzyl:ble-packet:'+printerId,String(size));}catch{
    // No persistent storage is needed for printing in the current session.
  }
}
