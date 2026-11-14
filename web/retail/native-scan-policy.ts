import {normalizeProductBarcode} from './barcode-capture.js';

/** Accept internal Ozzyl Code128/QR product and Smart Pack box labels,
 * or checksum-valid manufacturer EAN/UPC/GTIN. Third-party URLs, contacts,
 * bad check digits and arbitrary text are rejected; signed-in shop-scoped
 * server lookup remains authoritative before billing.

 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
