import {normalizeProductBarcode} from './barcode-capture.js';

/** Accept only the shop's own printed O-prefixed Code128/QR stock labels.
 * Third-party URLs, EANs, contact QR codes and arbitrary values cannot create a bill.
 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
