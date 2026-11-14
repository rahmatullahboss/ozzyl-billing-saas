import {normalizeProductBarcode} from './barcode-capture.js';

/** Accept only complete, normalized internal product/box labels or verified GTIN.
 * Third-party URLs, contacts, bad check digits and arbitrary QR text are rejected.
 * The server still authorizes the current shop and product for every scan.
 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
