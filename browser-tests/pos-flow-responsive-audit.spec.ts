import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('cashier quick-add checkout is usable from 320px phone to compact desktop, with no hidden controls',async({page})=>{
  test.setTimeout(75_000);
  const token=randomUUID().slice(0,8);
  const email='responsive-pos-'+token+'@example.invalid';
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Responsive QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Responsive QA '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Responsive-2026-Password');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  const products=Array.from({length:12},(_,i)=>({
    id:'00000000-0000-4000-8000-'+String(150000000000+i),
    name:'দোকানের দৈনন্দিন পণ্য '+(i+1),sku:'P-'+(100+i),
    barcodeCode:'B'+(110000+i),unitPriceMinor:(i+1)*1230,
    trackStock:false,stockOnHand:0,availablePieces:0,active:true
  }));
  await page.route(/\/api\/shops\/[^/]+\/products(?:\?.*)?$/,async route=>{
    if(route.request().method()!=='GET'){await route.continue();return;}
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({products})});
  });
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  await page.getByRole('button',{name:'নতুন বিল'}).first().click();
  await expect(page.locator('.pos-product-card')).toHaveCount(8);
  await page.locator('.pos-product-card').first().click();
  await page.getByLabel('গ্রাহকের নাম').fill('Responsive QA Customer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');

  for(const [width,height] of [[1440,900],[1366,768],[1120,740],[1024,768],[960,740],[768,1024],[390,844],[360,740],[320,700]]){
    await page.setViewportSize({width,height});
    const metrics=await page.evaluate(()=>{
      const doc=document.documentElement;
      const customer=document.querySelector('.pos-customer-panel')!.getBoundingClientRect();
      const checkout=document.querySelector('.pos-checkout')!.getBoundingClientRect();
      const cards=[...document.querySelectorAll('.pos-product-card')].map(x=>x.getBoundingClientRect());
      const c=document.querySelector('.pos-checkout-button')!.getBoundingClientRect();
      const fixed=document.querySelector('.pos-mobile-checkout')!;
      return {horizontal:doc.scrollWidth-doc.clientWidth,bodyOverflow:doc.scrollHeight-innerHeight,
        customerLeft:customer.left,customerRight:customer.right,checkoutLeft:checkout.left,
        cardHeight:cards[0]?.height,firstRowCards:cards.filter(x=>Math.abs(x.top-cards[0].top)<2).length,
        buttonTop:c.top,buttonBottom:c.bottom,mobileVisible:getComputedStyle(fixed).display!=='none',
        mobileRect:fixed.getBoundingClientRect().toJSON()};
    });
    console.log('POS_RESPONSIVE',JSON.stringify({width,height,...metrics}));
    expect(metrics.horizontal,'horizontal overflow at '+width).toBeLessThanOrEqual(1);
    if(width>=961&&height>=740){
      expect(metrics.bodyOverflow,'body scrolling at '+width+'x'+height).toBeLessThanOrEqual(2);
      expect(metrics.buttonBottom,'checkout button clipped at '+width+'x'+height).toBeLessThanOrEqual(height+2);
    }
    if(width===1024){
      const productPane=page.locator('.pos-products-section');
      const billPane=page.locator('.pos-lines-scroll');
      await expect(productPane).toBeVisible();
      await expect(billPane).toBeVisible();
      const size=await productPane.evaluate(el=>{
        const pane=el.getBoundingClientRect();
        const first=el.querySelector('.pos-product-card')!.getBoundingClientRect();
        return {scroll:el.scrollHeight,height:el.clientHeight,cardBottom:first.bottom,paneBottom:pane.bottom};
      });
      expect(size.scroll,'product list must scroll independently').toBeGreaterThan(size.height);
      expect(size.cardBottom,'first quick-add tile must be fully visible at 1024px').toBeLessThanOrEqual(size.paneBottom+2);
      // Live customer search must overlay catalog, not grow the customer panel
      // and push the cart out of the no-scroll cashier viewport.
      const baseline=await page.locator('.pos-customer-panel').evaluate(el=>el.getBoundingClientRect().height);
      await page.route(/\/api\/shops\/[^/]+\/customers\?q=/,async route=>{
        const customers=Array.from({length:5},(_,i)=>({
          id:'00000000-0000-4000-8000-'+String(300000000000+i),
          name:'আগের গ্রাহক '+i,phone:'0179876543'+i,address:null,active:true,
          createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()
        }));
        await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({customers,total:5,page:1,limit:25})});
      });
      await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01798');
      const choices=page.getByRole('listbox',{name:'আগের গ্রাহক'});
      await expect(choices).toBeVisible();
      const after=await page.locator('.pos-customer-panel').evaluate(el=>el.getBoundingClientRect().height);
      expect(Math.abs(after-baseline),'customer suggestions must not resize cashier panels').toBeLessThan(3);
      await expect(choices.getByRole('option')).toHaveCount(5);
      await page.getByLabel('গ্রাহকের মোবাইল নম্বর').press('Escape');
      await expect(choices).toHaveCount(0);
      await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
    }
    if(width<681){
      await expect(page.locator('.pos-checkout .pos-checkout-button')).toBeHidden();
      await expect(page.locator('.pos-checkout .tracked-option-button')).toBeHidden();
      await expect(page.locator('.pos-mobile-confirm')).toBeVisible();
      expect(metrics.mobileVisible,'fixed mobile checkout missing').toBe(true);
      expect(metrics.mobileRect.bottom,'mobile checkout off screen').toBeLessThanOrEqual(height+2);
    }
    if(width===1440||width===1024||width===390||width===320){
      await page.screenshot({path:'test-results/pos-responsive-'+width+'.png',fullPage:width<1100,animations:'disabled'});
    }
  }

  // Mobile must submit through its one visible fixed action, not through a
  // hidden duplicate button in the checkout panel. Save a real manual line
  // so this proves server-side acceptance rather than a mocked product ID.
  await page.getByRole('button',{name:'নতুন করে শুরু'}).click();
  await page.getByLabel('পণ্যের নাম').fill('Mobile Cashier QA Service');
  await page.getByLabel('দাম',{exact:true}).fill('12.50');
  await page.getByLabel('গ্রাহকের নাম').fill('Mobile QA Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345678');
  const visibleConfirm=page.getByRole('button',{name:'বিল কনফার্ম করুন'});
  await expect(visibleConfirm).toHaveCount(1);
  await expect(visibleConfirm).toBeVisible();
  await visibleConfirm.click();
  await expect(page.getByRole('dialog',{name:'রসিদ'})).toBeVisible();
});
