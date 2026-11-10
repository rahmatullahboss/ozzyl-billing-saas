/** USB HID keyboard-wedge scanners type much faster than humans and usually send Enter.
 * Capture only strict, shop-generated O-prefixed codes. Never route ordinary prose,
 * partial keystrokes, or unrelated UPC/EAN codes to the POS API.
 */
export const INTERNAL_PRODUCT_BARCODE=/^O[0-9]{6,12}$/;

export function normalizeProductBarcode(raw:string):string|null {
  const text=raw.trim().toUpperCase().replace(/^\]C0/,'');
  return INTERNAL_PRODUCT_BARCODE.test(text)?text:null;
}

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
    if(!this.buffer){
      if(char==='O')this.buffer='O';
    }else if(/[0-9]/.test(char)&&this.buffer.length<13){
      this.buffer+=char;
    }else{
      this.reset();
      if(char==='O'){this.buffer='O';this.lastKeyAt=at;}
    }
    return null;
  }
}
