/**
 * Local, operator-reported physical device checklist. This is NOT an automatic
 * certification, and no device ID, barcode, invoice, customer or shop is stored.
 */
import type {PrintPaper} from '../../shared/print-profile-contract.js';

export const HARDWARE_CHECKS=['scanner','paper','bangla','margins','feed','cutter','reconnect'] as const;
export type HardwareCheck=typeof HARDWARE_CHECKS[number];
export type HardwareCheckState=Record<HardwareCheck,boolean>;
export const EMPTY_HARDWARE_CHECKS:HardwareCheckState={
  scanner:false,paper:false,bangla:false,margins:false,feed:false,cutter:false,reconnect:false
};
const PAPER:ReadonlySet<string>=new Set(['POS58','POS80','A4','A5','LETTER']);
export function hardwareOperatorReport({
  paper,checks,scanCount,repeatCount,usbPrinters,when=new Date()
}:{
  paper:PrintPaper;checks:HardwareCheckState;scanCount:number;
  repeatCount:number;usbPrinters:number|null;when?:Date
}):string{
  if(!PAPER.has(paper)||!Number.isSafeInteger(scanCount)||scanCount<0||
    !Number.isSafeInteger(repeatCount)||repeatCount<0||repeatCount>scanCount||
    usbPrinters!==null&&(!Number.isSafeInteger(usbPrinters)||usbPrinters<0)||
    !Number.isFinite(when.getTime()))
    throw Error('INVALID_LOCAL_DEVICE_CHECK');
  const rows=HARDWARE_CHECKS.map(key=>
    key+': '+(checks[key]===true?'OPERATOR_REPORTED_CHECKED':'NOT_CHECKED'));
  return [
    'POS LOCAL DEVICE CHECK — OPERATOR REPORTED, NOT HARDWARE CERTIFIED',
    'Time (UTC): '+when.toISOString(),
    'Configured print paper: '+paper,
    'HID input events (does not prove scanner identity): '+scanCount,
    'Consecutive repeated input count: '+repeatCount,
    'Android USB attached printer discovery: '+
      (usbPrinters===null?'NOT_ATTEMPTED':String(usbPrinters)+' FOUND (NOT PRINT VERIFIED)'),
    ...rows,
    'No invoice, payment, customer, barcode value, or stock data included.',
    'A printed sample and actual physical device test remain required.'
  ].join('\n');
}
