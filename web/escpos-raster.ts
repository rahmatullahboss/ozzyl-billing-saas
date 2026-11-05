/**
 * Device-independent ESC/POS raster codec.
 * Raster strips keep GS v 0 image height small for generic thermal printers.
 * No billing calculations happen here.
 */
export type RasterPixels = {width:number;height:number;data:Uint8ClampedArray};
export const THERMAL_DOTS = {POS58:384,POS80:576} as const;

export function* escPosRasterStrips(pixels:RasterPixels,stripHeight=48):Generator<Uint8Array>{
  const {width,height,data}=pixels;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>2048||height>30000){
    throw new Error('Invalid receipt raster dimensions');
  }
  if(data.length!==width*height*4)throw new Error('Invalid RGBA raster buffer');
  if(!Number.isInteger(stripHeight)||stripHeight<1||stripHeight>255)throw new Error('Invalid raster strip height');
  const bytesPerRow=Math.ceil(width/8);
  for(let top=0;top<height;top+=stripHeight){
    const h=Math.min(stripHeight,height-top);
    const out=new Uint8Array(8+h*bytesPerRow);
    // GS v 0 m xL xH yL yH
    out.set([0x1d,0x76,0x30,0x00,bytesPerRow&255,bytesPerRow>>8,h&255,h>>8],0);
    for(let y=0;y<h;y++){
      for(let x=0;x<width;x++){
        const at=((top+y)*width+x)*4;
        // Blend onto white and use high-contrast monochrome luminance.
        const alpha=data[at+3]/255;
        const luminance=(data[at]*299+data[at+1]*587+data[at+2]*114)/1000*alpha+255*(1-alpha);
        if(luminance<155)out[8+y*bytesPerRow+(x>>3)]|=0x80>>(x&7);
      }
    }
    yield out;
  }
}
