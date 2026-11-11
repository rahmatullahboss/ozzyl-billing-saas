import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from '@playwright/test';

const assetDir=resolve('dist/web/assets');
const cssFile=readdirSync(assetDir).find(name=>/^index-.*\.css$/.test(name));
if(!cssFile)throw Error('Built application CSS not found. Run npm run build first.');
const css=readFileSync(resolve(assetDir,cssFile),'utf8');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  await page.setContent(`<!doctype html><html data-ozzyl-theme="dark"><head></head><body>
    <div class="app billing-fullscreen"><header class="topbar"><button class="billing-back-button">ড্যাশবোর্ডে ফিরুন</button><button class="billing-logout-button">লগআউট</button></header><main class="pos-workspace">
      <section class="panel pos-customer-panel"><div class="customer-picker">
        <div class="customer-picker-heading"><strong>গ্রাহকের তথ্য</strong><small>নাম ও নম্বর</small></div>
        <div class="customer-picker-fields"><label>গ্রাহকের নাম<input placeholder="নাম লিখুন"></label></div>
        <p class="customer-hint">আগের গ্রাহক খুঁজুন</p>
      </div></section>
      <div class="pos-barcode-box"><button disabled>যোগ করুন</button></div>
      <section class="panel pos-quick-panel">
        <div class="pos-products-heading"><span>দ্রুত যোগ করুন</span></div>
        <button class="pos-product-card"><span class="pos-product-detail"><strong>Product</strong><small>SKU</small></span></button>
      </section>
      <section class="panel pos-bill-items"><div class="pos-line-head"><span>পণ্য / সেবা</span></div></section>
      <aside class="panel pos-checkout"><div class="pos-checkout-content">
        <div class="pos-discount"><div class="pos-discount-heading"><strong>ডিসকাউন্ট</strong><small>যেকোনো একটি ঘরে লিখুন</small></div>
        <div class="pos-discount-direct"><label>শতাংশ (%)<input placeholder="০.০০"></label></div></div>
        <button class="primary submit pos-checkout-button" disabled>বিল কনফার্ম করুন</button>
        <button class="secondary tracked-option-button" disabled>বাকি / পরে ডেলিভারি</button>
      </div></aside>
      <div class="print-only receipt-paper">Printed receipt sample</div>
    </main></div></body></html>`);
  await page.addStyleTag({content:css});
  const checks=await page.evaluate(()=>{
    const rgb=(color)=>{
      const match=color.match(/rgba?\(([^)]+)\)/);
      if(!match)throw Error('Unexpected color: '+color);
      return match[1].split(',').slice(0,3).map(Number);
    };
    const linear=n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;};
    const luma=c=>{const [r,g,b]=rgb(c).map(linear);return .2126*r+.7152*g+.0722*b;};
    const contrast=(a,b)=>{const x=luma(a),y=luma(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
    const color=(sel,pseudo)=>getComputedStyle(document.querySelector(sel),pseudo).color;
    const bg=sel=>getComputedStyle(document.querySelector(sel)).backgroundColor;
    const cases=[
      ['Customer title','.customer-picker-heading strong','.pos-customer-panel',4.5],
      ['Customer label','.customer-picker-fields label','.pos-customer-panel',4.5],
      ['Customer hint','.customer-hint','.pos-customer-panel',4.5],
      ['Customer input','.customer-picker-fields input','.customer-picker-fields input',4.5],
      ['Quick-add heading','.pos-products-heading span','.pos-quick-panel',4.5],
      ['Discount title','.pos-discount-heading strong','.pos-checkout',4.5],
      ['Discount label','.pos-discount-direct label','.pos-checkout',4.5],
      ['Discount input','.pos-discount-direct input','.pos-discount-direct input',4.5],
      ['Bill table header','.pos-line-head span','.pos-line-head',4.5],
      ['Disabled confirm','.pos-checkout-button','.pos-checkout-button',3],
      ['Disabled later delivery','.tracked-option-button','.tracked-option-button',3],
      ['Back navigation','.billing-back-button','.billing-back-button',4.5],
      ['Logout navigation','.billing-logout-button','.billing-logout-button',4.5],
      ['Disabled barcode action','.pos-barcode-box button','.pos-barcode-box button',3],
      ['Printed receipt','.receipt-paper','.receipt-paper',4.5],
    ];
    const results=cases.map(([name,selector,surface,min])=>({name,foreground:color(selector),background:bg(surface),contrast:contrast(color(selector),bg(surface)),minimum:min}));
    for(const [name,selector] of [['Customer placeholder','.customer-picker-fields input'],['Discount placeholder','.pos-discount-direct input']]){
      const foreground=getComputedStyle(document.querySelector(selector),'::placeholder').color;
      const background=bg(selector);
      results.push({name,foreground,background,contrast:contrast(foreground,background),minimum:4.5});
    }
    return results;
  });
  for(const check of checks){console.log(`${check.contrast.toFixed(2)}:1 ${check.name} (min ${check.minimum}:1) ${check.foreground} on ${check.background}`);}
  if(checks.some(check=>check.contrast<check.minimum)){process.exitCode=1;console.error('FAIL: one or more contrast samples below target');}
  else console.log('PASS: all '+checks.length+' dark Billing Counter contrast samples');
}finally{await browser.close();}
