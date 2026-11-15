/**
 * Retail checkout barcode contract. Independent implementation; no vendor GPL code.
 * Keep a shop's existing O-prefixed Code 128 identity separate from manufacturer GTINs.
 * All numeric identities compare as canonical GTIN-14, retaining leading zeroes.
 */
export const INTERNAL_BARCODE=/^O[0-9]{6,12}$/;
export const SMART_GROUP_BARCODE=/^B[0-9A-F]{16}$/;
export const SCANNABLE_INTERNAL_BARCODE=/^(?:O[0-9]{6,12}|B[0-9A-F]{16}|U[0-9A-F]{16})$/;
export type ManufacturerBarcode={code:string;gtin14:string;format:'EAN8'|'UPCA'|'EAN13'|'GTIN14'};

function stripScannerPrefix(raw:string):string {
  const text=raw.trim();
  // Common AIM symbology identifiers for Code 128/GS1-128 or EAN/UPC.
  return /^\](?:C[01]|E[0-4]|A0|Q[0-4])/i.test(text)?text.slice(3):text;
}

export function gtinCheckDigit(body:string):number{
  if(!/^[0-9]{7,13}$/.test(body))throw Error('GTIN body must contain 7–13 digits');
  let weighted=0;
  for(let i=body.length-1,m=3;i>=0;i--,m=m===3?1:3)weighted+=(body.charCodeAt(i)-48)*m;
  return (10-weighted%10)%10;
}
export function manufacturerBarcode(raw:string):ManufacturerBarcode|null{
  const code=stripScannerPrefix(raw);
  if(!/^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$/.test(code))return null;
  if(gtinCheckDigit(code.slice(0,-1))!==Number(code.at(-1)))return null;
  const format=code.length===8?'EAN8':code.length===12?'UPCA':code.length===13?'EAN13':'GTIN14';
  return {code,gtin14:code.padStart(14,'0'),format};
}
export function normalizeRetailScan(raw:string):string|null{
  const text=stripScannerPrefix(raw).toUpperCase();
  if(SCANNABLE_INTERNAL_BARCODE.test(text))return text;
  return manufacturerBarcode(text)?.gtin14??null;
}
export function validatedManufacturerBarcodes(raw:readonly string[]):ManufacturerBarcode[]{
  if(raw.length>5)throw Error('একটি পণ্যে সর্বোচ্চ ৫টি প্রস্তুতকারকের বারকোড রাখা যাবে');
  const unique=new Map<string,ManufacturerBarcode>();
  for(const candidate of raw){
    const parsed=manufacturerBarcode(candidate);
    if(!parsed)throw Error('EAN/UPC/GTIN বারকোডের সংখ্যা বা চেক ডিজিট সঠিক নয়');
    if(unique.has(parsed.gtin14))throw Error('একই পণ্যে ডুপ্লিকেট বারকোড দেওয়া হয়েছে');
    unique.set(parsed.gtin14,parsed);
  }
  return [...unique.values()];
}
