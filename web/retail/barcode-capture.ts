/** Fast USB HID scanners may send internal Code128 or valid manufacturer GTIN labels.
 * Full manufacturer lookup remains restricted to the signed-in shop by the API.
 */
import {normalizeRetailScan,INTERNAL_BARCODE} from '../../shared/barcode-standards.js';
export const INTERNAL_PRODUCT_BARCODE=INTERNAL_BARCODE;
export const normalizeProductBarcode=normalizeRetailScan;

/** Isolated per-page collector for scans made while no editable field has focus.
 * A 100 ms inter-key budget tolerates common USB HID delays; Enter/Tab suffix
 * finalizes the scan. It never infers a scan from slow manual typing.
 */
export class KeyboardBarcodeCollector {
  private buffer='';
  private lastKeyAt:number|null=null;
  reset(){this.buffer='';this.lastKeyAt=null;}
  feed(key:string,at:number):string|null {
    if(key==='Enter'||key==='Tab'){
      const code=this.buffer;
      const recent=this.lastKeyAt!==null&&at-this.lastKeyAt<=250;
      this.reset();
      return recent?normalizeProductBarcode(code):null;
    }
    if(key.length!==1||!Number.isFinite(at)){this.reset();return null;}
    if(this.lastKeyAt!==null&&(at<this.lastKeyAt||at-this.lastKeyAt>100))this.reset();
    this.lastKeyAt=at;
    const char=key.toUpperCase();
    // Collect scanner AIM prefixes and digits; only fully validated codes survive Enter/Tab.
    if(/[A-Z0-9\]]/.test(char)&&this.buffer.length<18)this.buffer+=char;
    else this.reset();
    return null;
  }
}
