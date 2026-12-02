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
    await page.locator('img').screenshot({path:test.info().outputPath('raster-parity-'+item.paper.toLowerCase()+'-'+item.template+'.png')});
  }
});

test('Classic thermal receipt raster includes customer name, mobile and address',async({page})=>{
  await page.goto('/qa-thermal-single-source.html');
  const result=await page.evaluate(async()=>{
    const {renderThermalReceipt}=await import(/* @vite-ignore */ '/thermal-receipt.ts');
    const sample={
      number:'000015',issuedAt:'2026-12-01T18:48:00+06:00',status:'POSTED',
      storeName:'Demo Store',storeAddress:'Dkp Road',storePhone:'01700000000',
      customerName:'QA Buyer',customerPhone:'+8801735246879',customerAddress:'QA Road',
      cashierName:'QA Cashier',storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন!',
      subtotalMinor:16950,discountMinor:1050,discountMode:'FIXED',totalMinor:16950,
      lines:[{description:'QA Customer Product',quantity:'1',unitPriceMinor:18000,lineTotalMinor:18000}],
      payments:[{method:'CASH',amountMinor:16950}]
    };
    const drawn:string[]=[];
    const origin=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
      drawn.push(String(text));
      if(maxWidth===undefined)return origin.call(this,text,x,y);
      return origin.call(this,text,x,y,maxWidth);
    };
    let canvas:HTMLCanvasElement;
    try{canvas=await renderThermalReceipt(sample,'POS80','pos80_classic');}
    finally{CanvasRenderingContext2D.prototype.fillText=origin;}
    return {width:canvas.width,height:canvas.height,text:drawn.join(' ')};
  });
  expect(result.width).toBe(576);
  expect(result.height).toBeGreaterThan(400);
  expect(result.text).toContain('QA Buyer');
  expect(result.text).toContain('+8801735246879');
  expect(result.text).toContain('QA Road');
  expect(result.text).toContain('ডিসকাউন্ট');
  expect(result.text).toContain('−৳10.50');
  expect(result.text).toContain('৳169.50');
});

test('all fourteen thermal profiles preserve recorded refund and credit evidence in the raster',async({page})=>{
  await page.goto('/qa-thermal-single-source.html');
  const report=await page.evaluate(async()=>{
    const {renderThermalReceipt}=await import(/* @vite-ignore */ '/thermal-receipt.ts');
    const sample={
      number:'QA-REFUND',issuedAt:'2026-12-01T12:00:00+06:00',status:'REFUNDED',
      storeName:'QA Store',storeAddress:'QA Road',storePhone:'',storeLogoDataUrl:null,footer:'',
      subtotalMinor:18000,totalMinor:18500,taxMinor:500,discountMinor:2000,discountMode:'PERCENT',discountRateBps:1000,
      lines:[{description:'QA Item',quantity:'1',unitPriceMinor:20000,lineTotalMinor:20000}],
      payments:[{method:'CASH',amountMinor:18500}],
      refundRecordedMinor:15000,creditAdjustedMinor:3500,netReceivedMinor:3500,dueMinor:0,
      refunds:[{id:'qa',amountMinor:15000,method:'CASH',reason:'QA return reason',reference:null,recordedAt:'2026-12-01T13:00:00+06:00',recordedOnly:true}],
      creditEvents:[{amountMinor:3500,reason:'QA credit reason',recordedAt:'2026-12-01T13:00:00+06:00',nonCash:true}]
    };
    const profiles={POS58:['compact','minimal','dense','bold','photo_premium','photo_clean','photo_bilingual'],POS80:['classic','brand','modern','itemized','photo_premium','photo_clean','photo_bilingual']};
    const results=[];
    for(const paper of ['POS58','POS80'] as const){
      for(const profile of profiles[paper]){
        const drawn:{text:string;y:number}[]=[];
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
          drawn.push({text:String(text),y});
          if(maxWidth===undefined)return original.call(this,text,x,y);
          return original.call(this,text,x,y,maxWidth);
        };
        let canvas:HTMLCanvasElement;
        try{canvas=await renderThermalReceipt(sample,paper,paper.toLowerCase()+'_'+profile);}
        finally{CanvasRenderingContext2D.prototype.fillText=original;}
        results.push({paper,profile,width:canvas.width,text:drawn.map(x=>x.text).join(' '),fits:drawn.every(x=>x.y>0&&x.y<canvas.height)});
      }
    }
    return results;
  });
  expect(report).toHaveLength(14);
  for(const row of report){
    expect(row.width,row.profile).toBe(row.paper==='POS58'?384:576);
    expect(row.fits,row.profile).toBe(true);
    for(const value of ['রিফান্ডের মোট রেকর্ড','৳150.00','QA return reason','স্বয়ংক্রিয়ভাবে ফেরত যায়নি','QA credit reason','৳35.00','10.00%','রিফান্ডকৃত']){
      expect(row.text,row.profile).toContain(value);
    }
  }
});
