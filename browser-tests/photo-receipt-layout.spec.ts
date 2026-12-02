import {test,expect} from '@playwright/test';

const receiptTemplates={
  POS58:['pos58_photo_premium','pos58_photo_clean','pos58_photo_bilingual'],
  POS80:['pos80_photo_premium','pos80_photo_clean','pos80_photo_bilingual']
} as const;

// No signup, real customer, or financial posting. Every value is synthetic.
test('photo-derived receipt templates render customer details, hide zero due, and preserve positive due',async({page})=>{
  await page.goto('/login');
  await page.evaluate(async()=>{
    const path='/photo-receipt-qa-harness.tsx';
    const {mountPhotoReceipt}=await import(/* @vite-ignore */path);
    (window as any).__receiptMount=mountPhotoReceipt;
  });
  for(const [paper,templates] of Object.entries(receiptTemplates)){
    await page.setViewportSize({width:paper==='POS58'?390:768,height:930});
    for(const template of templates){
      await page.evaluate(([p,t])=>(window as any).__receiptMount(p,t,0),[paper,template]);
      const el=page.locator('#photo-thermal-test-root .invoice-thermal');
      await expect(el).toHaveClass(new RegExp('template-'+template));
      await expect(el.locator('.invoice-customer-info')).toContainText('Synthetic Customer');
      await expect(el.locator('.invoice-customer-info')).toContainText('01700000000');
      await expect(el.locator('.photo-receipt-cashier')).toContainText('Cashier QA');
      await expect(el.locator('.thermal-due')).toHaveCount(0);
      const checks=await el.evaluate(root=>{
        const info=root.querySelector<HTMLElement>('.invoice-customer-info')!;
        const lines=Array.from(info.querySelectorAll<HTMLElement>('span'));
        const paperBox=root.getBoundingClientRect();
        return {lines:lines.map(x=>({y:x.getBoundingClientRect().top,
          right:x.getBoundingClientRect().right,display:getComputedStyle(x).display})),
          right:paperBox.right};
      });
      expect(checks.lines.length).toBe(3);
      expect(checks.lines.every(x=>x.display==='block'&&x.right<=checks.right+1)).toBe(true);
      expect(checks.lines[1].y).toBeGreaterThan(checks.lines[0].y);
      await el.evaluate(node=>{const parent=node.closest<HTMLElement>('.receipt-preview');if(parent){parent.style.maxHeight='none';parent.style.overflow='visible';}});
      await el.screenshot({path:test.info().outputPath('verified-'+template+'.png')});
      await page.evaluate(([p,t])=>(window as any).__receiptMount(p,t,1200),[paper,template]);
      await expect(el.locator('.thermal-due')).toHaveCount(1);
      await expect(el.locator('.thermal-due')).toContainText('12.00');
    }
  }
});

test('Bluetooth Classic raster for all six photo receipts includes actual customer and only non-zero due',async({page})=>{
  await page.goto('/login');
  const report=await page.evaluate(async()=>{
    const path='/thermal-receipt.ts';
    const {renderThermalReceipt}=await import(/* @vite-ignore */path);
    const templateIds=['pos58_photo_premium','pos58_photo_clean','pos58_photo_bilingual',
      'pos80_photo_premium','pos80_photo_clean','pos80_photo_bilingual'];
    const records=[];
    for(const template of templateIds){
      const paper=template.startsWith('pos58')?'POS58':'POS80';
      for(const due of [0,1200]){
        const bill={
          number:'000014',issuedAt:'2026-11-13T18:48:00+06:00',status:'POSTED',
          storeName:'Demo Store',storeAddress:'Sample Road, Bangladesh',storePhone:'01700000000',
          storeLogoDataUrl:null,footer:'ধন্যবাদ, আবার আসবেন!',
          customerName:'Synthetic Customer Long Name',customerPhone:'01700000000',
          cashierName:'Test Cashier',totalMinor:101330,dueMinor:due,
          lines:[{description:'Brick',quantity:'1',unitPriceMinor:1330,lineTotalMinor:1330},
            {description:'Demo',quantity:'1',unitPriceMinor:100000,lineTotalMinor:100000}],
          payments:[{method:'CASH',amountMinor:101330-due}]
        };
        const recorded:string[]=[];
        const original=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,x,y,maxWidth){
          recorded.push(String(text));
          return maxWidth===undefined?original.call(this,text,x,y):
            original.call(this,text,x,y,maxWidth);
        };
        let canvas;
        try{canvas=await renderThermalReceipt(bill,paper,template);}
        finally{CanvasRenderingContext2D.prototype.fillText=original;}
        const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
        const pixel=ctx.getImageData(0,0,canvas.width,canvas.height);
        let lastInk=-1;
        for(let y=canvas.height-1;y>=0&&lastInk<0;y--){
          for(let x=0;x<canvas.width;x++){
            const o=(y*canvas.width+x)*4;
            if(pixel.data[o]<170){lastInk=y;break;}
          }
        }
        records.push({paper,template,due,width:canvas.width,
          customer:recorded.some(t=>t.includes('Synthetic Customer')),
          mobile:recorded.some(t=>t.includes('01700000000')),
          dueLabel:recorded.some(t=>t==='বাকি'||t==='বাকি (Due)'||t==='Due'),
          bottomGap:canvas.height-1-lastInk});
      }
    }
    return records;
  });
  expect(report).toHaveLength(12);
  for(const result of report){
    expect(result.width).toBe(result.paper==='POS58'?384:576);
    expect(result.customer).toBe(true);
    expect(result.mobile).toBe(true);
    expect(result.dueLabel).toBe(result.due>0);
    expect(result.bottomGap).toBeGreaterThanOrEqual(10);
    expect(result.bottomGap).toBeLessThanOrEqual(90);
  }
});

test('receipt modal action buttons are legible in dark mode at mobile width',async({page})=>{
  await page.goto('/login');
  await page.setViewportSize({width:390,height:844});
  const contrast=await page.evaluate(()=>{
    document.documentElement.dataset.ozzylTheme='dark';
    const wrap=document.createElement('div');
    wrap.className='modal-wrap';
    wrap.innerHTML='<div class="modal receipt-modal"><div class="modal-actions">'+
      '<button class="secondary">Close</button><button class="danger-btn">Refund</button>'+
      '<button class="primary">Print</button><button class="secondary" disabled>Unavailable</button>'+
      '</div></div>';
    document.body.append(wrap);
    const read=(b:Element)=>{
      const s=getComputedStyle(b);
      return {label:b.textContent,fg:s.color,bg:s.backgroundColor,opacity:Number(s.opacity)};
    };
    const values=Array.from(wrap.querySelectorAll('button')).map(read);
    wrap.remove();
    return values;
  });
  expect(contrast).toHaveLength(4);
  for(const b of contrast){
    expect(b.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(b.opacity).toBeGreaterThanOrEqual(.6);
    expect(b.fg).not.toBe(b.bg);
  }
});
