import {normalizeProductBarcode} from './barcode-capture.js';

/** Normalize internal Code128/QR identities and checksum-valid manufacturer GTIN.
 * The server authorizes every resolved identity within the active shop; untrusted
 * URLs, arbitrary text, contact QR and invalid EAN must never enter a bill.
 */
export function approvedCameraCode(values:readonly string[]):string|null {
  for(const value of values){
    if(typeof value!=='string'||value.length>128)continue;
    const normalized=normalizeProductBarcode(value);
    if(normalized)return normalized;
  }
  return null;
}
