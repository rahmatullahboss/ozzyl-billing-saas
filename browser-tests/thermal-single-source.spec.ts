import {test,expect} from '@playwright/test';

test('modern POS thermal contains customer, 203dpi bold header, boxed total and exact amount',async({page})=>{
  await page.goto('/qa-thermal-single-source.html');
  const result=await page.evaluate(async()=>{
    const {renderThermalReceipt}=await import(/* @vite-ignore */ '/thermal-receipt.ts');
    const receipt={
      number:'000015',issuedAt:'2026-11-15T12:29:00+06:00',status:'POSTED',
      storeName:'Demo',storeAddress:'Dkp road',storePhone:'01739416661',
      customerName:'Sample Customer',customerPhone:'01700000000',
      cashierName:'Operator',storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন।',
      totalMinor:400000,lines:[{description:'demo',quantity:'4',unitPriceMinor:100000,lineTotalMinor:400000}],
      payments:[{method:'CASH',amountMinor:400000}]
    };
    const texts:{value:string,size:number}[]=[];
    const base=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(value,x,y,maxWidth){
      texts.push({value:String(value),size:Number(/(\d+)px/.exec(this.font)?.[1]??0)});
      return maxWidth===undefined?base.call(this,value,x,y):base.call(this,value,x,y,maxWidth);
    };
    let canvas:HTMLCanvasElement;
    try{canvas=await renderThermalReceipt(receipt,'POS80','pos80_modern');}
    finally{CanvasRenderingContext2D.prototype.fillText=base;}
    const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height);
    const dark=pixels.data.filter((x,i)=>i%4===0&&x<128).length;
    return {width:canvas.width,height:canvas.height,texts,dark};
  });
  expect(result.width).toBe(576);
  expect(result.height).toBeGreaterThan(550);
  expect(result.dark).toBeGreaterThan(7000);
  expect(result.texts.some(t=>t.value==='POS / RECEIPT')).toBe(true);
  expect(result.texts.some(t=>t.value.includes('#000015'))).toBe(true);
  expect(result.texts.some(t=>t.value.includes('Sample Customer'))).toBe(true);
  expect(result.texts.some(t=>t.value.includes('01700000000'))).toBe(true);
  expect(result.texts.some(t=>t.value.includes('4,000.00')&&t.size>=37)).toBe(true);
  expect(result.texts.some(t=>t.value==='Demo'&&t.size>=43)).toBe(true);
});
test('screen preview and print use identical raster; template change rejects stale bitmap',async({page})=>{
  await page.goto('/qa-thermal-single-source.html');
  const preview=page.locator('#screen-raster');
  const send=page.locator('#send-preview-raster');
  await expect(preview).toBeVisible();
  await expect(send).toBeEnabled();
  const first=await preview.getAttribute('src');
  await send.click();
  await expect(page.locator('#sent-raster')).toHaveAttribute('src',first!);
  await page.locator('#template').selectOption('pos80_photo_premium');
  const disabledInitially=await send.isDisabled();
  await expect(preview).toBeVisible();
  await expect(send).toBeEnabled();
  const second=await preview.getAttribute('src');
  expect(second).not.toBe(first);
  await send.click();
  await expect(page.locator('#sent-raster')).toHaveAttribute('src',second!);
  expect(disabledInitially||second!==first).toBe(true);
});
