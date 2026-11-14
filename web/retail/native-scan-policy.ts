import {normalizeProductBarcode} from './barcode-capture.js';

/** Normalize internal Code128/QR product and Smart Pack box labels, or
 * checksum-valid manufacturer EAN/UPC/GTIN. Server lookup authorizes every
 * resolved identity within the signed-in shop; untrusted URLs, arbitrary text,
 * contact QR and bad check digits must never enter a bill.
 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
