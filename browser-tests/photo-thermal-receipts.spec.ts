import {test,expect} from '@playwright/test';

test('three photo-derived styles on each POS paper render real customer and accurate balance',async({page})=>{
  await page.goto('/login');
  const checks=await page.evaluate(async()=>{
    const {renderThermalReceipt}=await import(/* @vite-ignore */ '/thermal-receipt.ts');
    const bill={
      number:'000014',issuedAt:'2026-11-13T18:15:00+06:00',
      status:'POSTED',totalMinor:101330,
      customerName:'Rahmatullah Zisan',customerPhone:'01739416661',
      storeName:'Demo',storeAddress:'Dkp Road',storePhone:'01700000000',
      cashierName:'Test Cashier',storeLogoDataUrl:null,
      footer:'ধন্যবাদ, আবার আসবেন।',
      lines:[{description:'Brick',quantity:'1',unitPriceMinor:1330,lineTotalMinor:1330},
        {description:'Demo',quantity:'1',unitPriceMinor:100000,lineTotalMinor:100000}],
      payments:[{method:'CASH',amountMinor:101330}]
    };
    const original=CanvasRenderingContext2D.prototype.fillText;
    let rendered:string[]=[];
    CanvasRenderingContext2D.prototype.fillText=function(value,...args){
      rendered.push(String(value));
      return original.call(this,value,...args);
    };
    const results=[];
    try {
      for(const paper of ['POS58','POS80'] as const){
        for(const kind of ['premium','clean','bilingual'] as const){
          rendered=[];
          const canvas=await renderThermalReceipt(bill,paper,paper.toLowerCase()+'_photo_'+kind);
          const texts=[...rendered];
          const image=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height);
          let lastInk=-1;
          for(let y=canvas.height-1;y>=0;y--){
            let ink=false;
            for(let x=0;x<canvas.width;x++){
              const off=(y*canvas.width+x)*4;
              if(image.data[off]<200){ink=true;break;}
            }
            if(ink){lastInk=y;break;}
          }
          results.push({
            paper,kind,width:canvas.width,height:canvas.height,lastInk,
            trailing:canvas.height-lastInk,
            hasCustomer:texts.some(x=>x.includes('Rahmatullah Zisan')),
            hasMobile:texts.some(x=>x.includes('01739416661')),
            hasCashier:texts.some(x=>x.includes('Test Cashier')),
            hasInvoice:texts.some(x=>x.includes('#000014')),
            hasTotal:texts.some(x=>x.includes('1,013.30')),
            zeroDueAbsent:!texts.some(x=>/\bDue\b|বাকি/.test(x))
          });
        }
      }
      rendered=[];
      await renderThermalReceipt({...bill,dueMinor:500,payments:[{method:'CASH',amountMinor:100830}]},'POS80','pos80_photo_premium');
      const showsDue=rendered.some(s=>s.includes('বাকি'))&&rendered.some(s=>s.includes('5.00'));
      return {results,showsDue};
    } finally{CanvasRenderingContext2D.prototype.fillText=original;}
  });
  expect(checks.results).toHaveLength(6);
  for(const r of checks.results){
    expect(r.width).toBe(r.paper==='POS58'?384:576);
    expect(r.height).toBeGreaterThan(220);
    expect(r.trailing).toBeGreaterThanOrEqual(8);
    expect(r.trailing).toBeLessThanOrEqual(65);
    expect(r.hasCustomer).toBe(true);
    expect(r.hasMobile).toBe(true);
    expect(r.hasCashier).toBe(true);
    expect(r.hasInvoice).toBe(true);
    expect(r.hasTotal).toBe(true);
    expect(r.zeroDueAbsent).toBe(true);
  }
  expect(checks.showsDue).toBe(true);
});
test('receipt modal dark buttons are visible and selected template controls remain readable',async({page})=>{
  await page.goto('/login');
  const styles=await page.evaluate(()=>{
    const old=document.documentElement.getAttribute('data-ozzyl-theme');
    document.documentElement.setAttribute('data-ozzyl-theme','dark');
    const panel=document.createElement('div');
    panel.className='modal-wrap';
    panel.innerHTML='<section class="modal receipt-modal">'+
      '<label class="receipt-quick-template">Template<select><option>Bangla Premium</option></select></label>'+
      '<div class="modal-actions"><button class="danger-btn">রসিদ রিফান্ড</button>'+
      '<button class="secondary">পরের বিল</button><button class="primary">প্রিন্ট / PDF</button></div></section>';
    document.body.append(panel);
    const style=(selector:string)=>({
      foreground:getComputedStyle(panel.querySelector(selector)!).color,
      background:getComputedStyle(panel.querySelector(selector)!).backgroundColor
    });
    const result={
      danger:style('.danger-btn'),secondary:style('.secondary'),primary:style('.primary'),
      picker:style('.receipt-quick-template select')
    };
    panel.remove();
    if(old===null)document.documentElement.removeAttribute('data-ozzyl-theme');
    else document.documentElement.setAttribute('data-ozzyl-theme',old);
    return result;
  });
  expect(styles.danger.foreground).toBe('rgb(255, 255, 255)');
  expect(styles.secondary.foreground).toBe('rgb(255, 255, 255)');
  expect(styles.primary.foreground).toBe('rgb(7, 60, 53)');
  expect(styles.picker.foreground).toBe('rgb(234, 248, 244)');
});

test('light receipt modal danger labels remain legible, even when disabled',async({page})=>{
  await page.goto('/login');
  const result=await page.evaluate(()=>{
    const old=document.documentElement.getAttribute('data-ozzyl-theme');
    document.documentElement.setAttribute('data-ozzyl-theme','light');
    const parent=document.createElement('div');parent.className='modal-wrap';
    parent.innerHTML='<section class="modal receipt-modal"><div class="modal-actions"><button class="danger-btn">Void</button><button class="danger-btn" disabled>Refund</button></div></section>';
    document.body.append(parent);
    const controls=[...parent.querySelectorAll('button')].map(button=>{
      const css=getComputedStyle(button);return {foreground:css.color,background:css.backgroundColor,opacity:Number(css.opacity)};
    });
    parent.remove();
    if(old===null)document.documentElement.removeAttribute('data-ozzyl-theme');
    else document.documentElement.setAttribute('data-ozzyl-theme',old);
    return controls;
  });
  for(const control of result){
    expect(control.foreground).toBe('rgb(255, 255, 255)');
    expect(control.background).toBe('rgb(146, 50, 66)');
    expect(control.opacity).toBeGreaterThanOrEqual(.8);
  }
});

test('all six photo receipt DOM layouts show customer, preserve real total and hide zero due',async({page})=>{
  for(const paper of ['POS58','POS80'] as const){
    for(const kind of ['premium','clean','bilingual'] as const){
      await page.goto('/qa-photo-thermal-receipt.html?paper='+paper+'&template='+paper.toLowerCase()+'_photo_'+kind);
      const receipt=page.locator('.invoice-thermal.thermal-redesign');
      await expect(receipt).toBeVisible();
      await expect(receipt.locator('.invoice-customer-info')).toContainText('Rahmatullah Zisan');
      await expect(receipt.locator('.invoice-customer-info')).toContainText('01711123456');
      await expect(receipt.locator('.r-total')).toContainText('1,013.30');
      await expect(receipt.locator('.thermal-due')).toHaveCount(0);
      await expect(receipt.locator('.r-th span')).toHaveCount(paper==='POS58'?2:4);
      const sizes=await receipt.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const children=[...el.querySelectorAll('.photo-item-grid > *, .thermal-line-amount,.r-total strong')];
        return {paperWidth:r.width,maxRight:Math.max(...children.map(x=>x.getBoundingClientRect().right-r.left)),minLeft:Math.min(...children.map(x=>x.getBoundingClientRect().left-r.left))};
      });
      expect(sizes.minLeft).toBeGreaterThanOrEqual(0);
      expect(sizes.maxRight).toBeLessThanOrEqual(sizes.paperWidth+1);
      await page.screenshot({path:test.info().outputPath('photo-'+paper.toLowerCase()+'-'+kind+'-coded.png')});
    }
  }
  await page.goto('/qa-photo-thermal-receipt.html?paper=POS80&template=pos80_photo_premium&due=yes');
  await expect(page.locator('.thermal-due')).toContainText('5.00');
});
