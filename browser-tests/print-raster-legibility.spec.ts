import {test,expect} from '@playwright/test';

test('Android Classic photo receipts render legibly at actual printer-dot resolution',async({page})=>{
  // Use the dedicated receipt-only harness; the login route can trigger
  // unrelated API requests and cold Vite dependency optimization during QA.
  await page.goto('/qa-thermal-single-source.html');
  const report=await page.evaluate(async()=>{
    const {renderThermalReceipt}=await import(/* @vite-ignore */ '/thermal-receipt.ts');
    const sample={
      number:'000014',issuedAt:'2026-11-13T18:48:00+06:00',status:'POSTED',
      storeName:'Demo Store',storeAddress:'Dkp Road',storePhone:'01700000000',
      customerName:'Synthetic Customer Long Name',customerPhone:'01700000000',
      cashierName:'QA Cashier',storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন!',
      totalMinor:101330,lines:[
        {description:'Brick',quantity:'1',unitPriceMinor:1330,lineTotalMinor:1330},
        {description:'Synthetic Demo Product',quantity:'1',unitPriceMinor:100000,lineTotalMinor:100000}],
      payments:[{method:'CASH',amountMinor:101330}]
    };
    const records=[];
    for(const paper of ['POS58','POS80'] as const){
      for(const template of ['premium','clean','bilingual'] as const){
        const variants=[...['premium','clean','bilingual']];
        const textFonts:{text:string;size:number}[]=[];
        const origin=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
          textFonts.push({text:String(text),size:Number(/(\d+)px/.exec(this.font)?.[1]??0)});
          if(maxWidth===undefined)return origin.call(this,text,x,y);
          return origin.call(this,text,x,y,maxWidth);
        };
        let canvas:HTMLCanvasElement;
        try{canvas=await renderThermalReceipt(sample,paper,paper.toLowerCase()+'_photo_'+template);}
        finally{CanvasRenderingContext2D.prototype.fillText=origin;}
        const amounts=textFonts.filter(x=>x.text.includes('1,013.30'));
        const products=textFonts.filter(x=>x.text.includes('Brick'));
        // 58mm receipts wrap a long name into multiple fillText calls. Assert
        // every word survives in draw order rather than requiring one draw run.
        const renderedText=textFonts.map(x=>x.text).join(' ');
        const r={
          paper,template,width:canvas.width,height:canvas.height,
          minItemSize:Math.min(...products.map(x=>x.size)),
          maxTotalSize:Math.max(...amounts.map(x=>x.size)),
          customer:renderedText.includes('Synthetic Customer Long Name'),
          cashier:renderedText.includes('QA Cashier'),
          png:canvas.toDataURL('image/png')
        };
        records.push(r);
      }
    }
    return records;
  });
  expect(report).toHaveLength(6);
  for(const x of report){
    expect(x.width).toBe(x.paper==='POS80'?576:384);
    expect(x.height).toBeGreaterThan(x.paper==='POS80'?550:460);
    expect(x.minItemSize).toBeGreaterThanOrEqual(x.paper==='POS80'?25:21);
    expect(x.maxTotalSize).toBeGreaterThanOrEqual(x.paper==='POS80'?36:29);
    expect(x.customer).toBe(true);
    expect(x.cashier).toBe(true);
  }
  for(const paper of ['POS58','POS80']){
    const matching=report.filter(x=>x.paper===paper);
    expect(new Set(matching.map(x=>x.png)).size).toBe(3);
  }
  for(const item of report){
    await page.evaluate(src=>{
      const canvas=document.createElement('img');
      canvas.src=src;
      document.body.replaceChildren(canvas);
    },item.png);
    await page.locator('img').screenshot({path:'docs/visual-evidence/raster-parity-'+item.paper.toLowerCase()+'-'+item.template+'.png'});
  }
});
