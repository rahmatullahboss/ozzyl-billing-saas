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
