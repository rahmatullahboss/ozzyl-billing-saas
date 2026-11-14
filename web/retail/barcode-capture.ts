/** Fast USB HID scanners may send Ozzyl product, Smart Pack, or valid GTIN.
 * The shop-authorized server remains the only product/group resolver.
 */
import {normalizeRetailScan,SCANNABLE_INTERNAL_BARCODE} from '../../shared/barcode-standards.js';
export const INTERNAL_PRODUCT_BARCODE=SCANNABLE_INTERNAL_BARCODE;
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
    // B-box, O-product and scanner AIM prefixes (plus verified GTIN digits).
    // Only a complete, normalized value survives the final Enter/Tab.
    if(/[A-Z0-9\]]/.test(char)&&this.buffer.length<20)this.buffer+=char;
    else this.reset();
    return null;
  }
}
