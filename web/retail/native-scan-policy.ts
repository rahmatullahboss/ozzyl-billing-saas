import {normalizeProductBarcode} from './barcode-capture.js';

/** Accept internal Ozzyl Code128/QR labels and checksum-valid manufacturer EAN/UPC/GTIN.
 * Third-party URLs, contact QR codes and arbitrary text are rejected; the signed-in
 * shop's server-side product lookup remains authoritative before billing.
 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
