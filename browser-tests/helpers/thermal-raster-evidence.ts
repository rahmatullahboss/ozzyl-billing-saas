import {expect,type Page} from '@playwright/test';

/** Capture only actual text drawn into the canvas used by the receipt image. */
export async function observeThermalRaster(page:Page){
  await page.evaluate(()=>{
    const entries=new WeakMap<HTMLCanvasElement,string[]>();
    const fill=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
      const drawn=entries.get(this.canvas)??[];
      drawn.push(String(text));entries.set(this.canvas,drawn);
      if(maxWidth===undefined)fill.call(this,text,x,y);else fill.call(this,text,x,y,maxWidth);
    };
    const encode=HTMLCanvasElement.prototype.toDataURL;
    const evidence:Record<string,string>={};
    HTMLCanvasElement.prototype.toDataURL=function(type?,quality?){
      const src=encode.call(this,type,quality);
      if((this.width===384||this.width===576)&&entries.has(this))evidence[src]=entries.get(this)!.join(' ');
      return src;
    };
    Object.assign(window,{__thermalReceiptEvidence:evidence});
  });
}
export async function expectThermalRaster(page:Page,expected:string[]){
  const image=page.getByRole('dialog',{name:'রসিদ'}).locator('img.thermal-raster-preview');
  await expect(image).toBeVisible();
  await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
  const text=()=>image.evaluate(img=>(window as unknown as {__thermalReceiptEvidence:Record<string,string>}).__thermalReceiptEvidence[img.getAttribute('src')!]??'');
  for(const value of expected)await expect.poll(text).toContain(value);
  await expect(page.locator('.print-only img.thermal-raster-paper')).toHaveAttribute('src',(await image.getAttribute('src'))!);
}
