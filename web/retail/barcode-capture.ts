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
  constructor(private readonly allowSellingUnit=false){}
  private buffer='';
  private invalidBurst=false;
  private lastKeyAt:number|null=null;
  reset(){this.buffer='';this.lastKeyAt=null;this.invalidBurst=false;}
  feed(key:string,at:number):string|null {
    if(key==='Enter'||key==='Tab'){
      const code=this.buffer;
      const recent=this.lastKeyAt!==null&&at-this.lastKeyAt<=250&&!this.invalidBurst;
      this.reset();
      return recent?(this.allowSellingUnit&&/^[A-Z0-9_-]{1,128}$/.test(code)
        ?code:normalizeProductBarcode(code)):null;
    }
    if(this.allowSellingUnit&&this.invalidBurst)return null;
    if(key.length!==1||!Number.isFinite(at)){
      if(this.allowSellingUnit){this.buffer='';this.invalidBurst=true;}
      else this.reset();
      return null;
    }
    if(this.lastKeyAt!==null&&(at<this.lastKeyAt||at-this.lastKeyAt>100)){
      if(this.allowSellingUnit){this.buffer='';this.invalidBurst=true;return null;}
      this.reset();
    }
    this.lastKeyAt=at;
    const char=key.toUpperCase();
    // B-box, O-product and scanner AIM prefixes (plus verified GTIN digits).
    // Only a complete, normalized value survives the final Enter/Tab.
    if((this.allowSellingUnit?/[A-Z0-9\]_-]/:/[A-Z0-9\]]/).test(char)&&
      this.buffer.length<(this.allowSellingUnit?128:20))this.buffer+=char;
    else if(this.allowSellingUnit){this.buffer='';this.invalidBurst=true;}
    else this.reset();
    return null;
  }
}
