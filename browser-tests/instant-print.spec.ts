import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {mailLink} from '../tests/mailpit.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('same POS app prints bilingual doctor tokens without posting a sale or persisting patient identity',async({page})=>{
  test.setTimeout(90_000);
  // Same mocked BLE ESC/POS transport used by the existing receipt printer suite.
  await page.addInitScript(()=>{
    const state={packets:[] as number[][],connected:false};
    (window as Window & {__instantBleQa?:typeof state}).__instantBleQa=state;
    const characteristic={
      uuid:'0000ffe1-0000-1000-8000-00805f9b34fb',
      properties:{write:true,writeWithoutResponse:false},
      async writeValueWithResponse(data:BufferSource){
        const v=data instanceof ArrayBuffer?new Uint8Array(data):new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
        state.packets.push(Array.from(v));
      }
    };
    const device={
      id:'instant-print-qa',name:'Instant POS Test Printer',
      gatt:{connected:false,
        async connect(){this.connected=true;state.connected=true;return {async getPrimaryService(uuid:string){
          if(uuid!=='0000ffe0-0000-1000-8000-00805f9b34fb')throw Error('Unknown service');
          return {async getCharacteristics(){return [characteristic];}};
        }};},
        disconnect(){this.connected=false;state.connected=false;}
      }
    };
    Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{
      requestDevice:async()=>device
    }});
  });
  const id=randomUUID().slice(0,9),email='ticket-'+id+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Instant Print QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Instant Print '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('qa-ticket-strong-password-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'ইনস্ট্যান্ট প্রিন্ট'}).click();
  await expect(page.getByRole('heading',{name:'টিকিট ও ইনস্ট্যান্ট প্রিন্ট'})).toBeVisible();

  await page.getByLabel('ডাক্তার / চেম্বারের নাম').fill('Dr. Ticket QA');
  await page.getByLabel('সার্ভিস / বিভাগ').fill('Room 4');
  await page.getByLabel('কাউন্টার / রুম / ঠিকানা').fill('Chamber A');
  await page.getByRole('button',{name:'সেভ',exact:true}).click();
  await page.getByLabel('সিরিয়াল নং').fill('A-101');
  await page.getByLabel('রোগীর নাম').fill('Synthetic Patient QA');
  await page.getByLabel('কাগজের মাপ').selectOption('POS58');
  const preview=page.locator('.instant-print-preview');
  // The Android OS print control is feature-detected, not exposed in browser BLE mode.
  await expect(page.getByRole('button',{name:'Android সিস্টেম প্রিন্ট'})).toHaveCount(0);
  await expect(preview).toContainText('Synthetic Patient QA');
  await expect(preview).toContainText('A-101');
  await expect(preview).toContainText('Dr. Ticket QA');

  const saved=await page.evaluate(()=>{
    const values=Object.entries(localStorage).filter(([key])=>key.startsWith('ozzyl.instant-print.profile.v1:'));
    return {values,patientPersisted:values.some(([,value])=>value.includes('Synthetic Patient QA'))};
  });
  expect(saved.values).toHaveLength(1);
  expect(saved.patientPersisted).toBe(false);

  await page.evaluate(()=>{(window as Window & {__ticketPrints?:number}).__ticketPrints=0;window.print=()=>{(window as Window & {__ticketPrints?:number}).__ticketPrints!++;};});
  await preview.getByRole('button',{name:'প্রিন্ট / PDF'}).click();
  expect(await page.evaluate(()=>(window as Window & {__ticketPrints?:number}).__ticketPrints)).toBe(1);
  await expect(page.locator('.quick-ticket-output')).toContainText('A-101');
  const posPdf=await PDFDocument.load(await page.pdf({printBackground:true,preferCSSPageSize:true}));
  const posWidth=posPdf.getPage(0).getWidth();
  expect(posWidth,'POS58 print page width').toBeGreaterThan(150);
  expect(posWidth,'POS58 print page width').toBeLessThan(190);
  await preview.getByRole('button',{name:'BLE কানেক্ট করুন'}).click();
  await expect(preview.getByRole('button',{name:'BLE POS প্রিন্ট'})).toBeEnabled();
  // Two presses in one event tick must enqueue only one ticket write.
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('.instant-print-actions button')]
      .find(item=>item.textContent?.includes('BLE POS প্রিন্ট'));
    if(!button)throw new Error('BLE print button missing');
    button.click();button.click();
  });
  await expect(preview).toContainText('প্রিন্টারকে ডেটা পাঠানো হয়েছে');
  const sent=await page.evaluate(()=>{
    const qa=(window as Window & {__instantBleQa?:{packets:number[][]}}).__instantBleQa!;
    const bytes=qa.packets.flat(), widths:number[]=[];
    for(let i=0;i<bytes.length-8;i++){
      if(bytes[i]===0x1d&&bytes[i+1]===0x76&&bytes[i+2]===0x30&&bytes[i+3]===0)
        widths.push(bytes[i+4]+256*bytes[i+5]);
    }
    const resetPackets=qa.packets.filter(p=>p.length===2&&p[0]===27&&p[1]===64).length;
    return {packets:qa.packets.length,start:bytes.slice(0,2),widths:[...new Set(widths)],resetPackets};
  });
  expect(sent.start).toEqual([27,64]);
  expect(sent.resetPackets,'rapid double-click must print once').toBe(1);
  expect(sent.widths).toContain(48); // Existing POS58 raster width, not a second printer driver.
  expect(sent.packets).toBeGreaterThan(100);
  await page.reload();
  await expect(page.getByLabel('ডাক্তার / চেম্বারের নাম')).toHaveValue('Dr. Ticket QA');
  await expect(page.getByLabel('সিরিয়াল নং')).toHaveValue('');
  await expect(page.getByLabel('রোগীর নাম')).toHaveValue('');
  // Ephemeral recipient/reference fields are intentionally cleared after reload;
  // create a fresh valid ticket before taking the A4 PDF sample.
  await page.getByLabel('সিরিয়াল নং').fill('A-102');
  await page.getByLabel('রোগীর নাম').fill('Synthetic Second Patient');

  await page.getByLabel('কাগজের মাপ').selectOption('A4');
  await expect.poll(()=>page.locator('style[media="print"]').evaluate(node=>node.textContent)).toContain('@page{size:a4;');
  await expect(page.locator('.quick-ticket-output')).toHaveClass(/print-A4/);
  const a4Pdf=await PDFDocument.load(await page.pdf({printBackground:true,preferCSSPageSize:true}));
  const a4Width=a4Pdf.getPage(0).getWidth();
  expect(a4Width,'A4 print page width').toBeGreaterThan(590);
  expect(a4Width,'A4 print page width').toBeLessThan(600);
  await page.locator('.instant-print-workspace').getByLabel('ভাষা',{exact:true}).selectOption('en');
  await page.getByLabel('Ticket type').selectOption('PICKUP');
  await page.getByLabel('Order No.').fill('ORD-101');
  await page.getByLabel('Customer name').fill('Synthetic Customer');
  await expect(preview).toContainText('Order Pickup Slip');
  await page.setViewportSize({width:390,height:844});
  const width=await page.evaluate(()=>({whole:document.documentElement.scrollWidth,screen:document.documentElement.clientWidth}));
  expect(width.whole).toBeLessThanOrEqual(width.screen+1);
});
