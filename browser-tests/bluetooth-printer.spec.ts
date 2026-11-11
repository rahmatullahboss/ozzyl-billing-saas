import {exitBillingForNavigation} from './helpers/billing-navigation.js';
import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('Android-style mocked BLE 58/80mm invoice transmission, manual retry, disconnect',async({page})=>{
  test.setTimeout(90_000);
  await page.addInitScript(()=>{
    const state={
      chooserCount:0,connected:false,packets:[] as number[][],failAfter:null as number|null,
      connectionCount:0,disconnects:0
    };
    (window as Window & {__bleQa?:typeof state}).__bleQa=state;
    const characteristic={
      uuid:'0000ffe1-0000-1000-8000-00805f9b34fb',
      properties:{write:true,writeWithoutResponse:false},
      async writeValueWithResponse(v:BufferSource){
        if(state.failAfter!==null&&state.packets.length>=state.failAfter)throw new Error('QA simulated packet failure');
        state.packets.push(Array.from(new Uint8Array(v instanceof ArrayBuffer?v:v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength))));
      }
    };
    const device={
      name:'Ozzyl QA BLE Printer',id:'ble-test',
      gatt:{
        connected:false,
        async connect(){this.connected=true;state.connected=true;state.connectionCount++;return {
          async getPrimaryService(uuid:string){
            if(uuid!=='0000ffe0-0000-1000-8000-00805f9b34fb')throw new Error('Service not found');
            return {async getCharacteristics(){return [characteristic];}};
          }
        };},
        disconnect(){this.connected=false;state.connected=false;state.disconnects++;}
      }
    };
    Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{
      requestDevice:async (_options:unknown)=>{state.chooserCount++;return device;}
    }});
  });

  const tag=randomUUID().replaceAll('-','').slice(0,10),email='ble-'+tag+'@example.invalid';
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('BLE QA Owner');
  await page.getByLabel('দোকানের নাম').fill('BLE QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('qa-ble-testing-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS58');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();

  await page.getByLabel('পণ্যের নাম').fill('বাংলা প্রিন্ট পরীক্ষার পণ্য');
  await page.getByLabel('দাম').fill('42.50');
  await page.getByLabel('গ্রাহকের নাম').fill('Bluetooth Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','45326984'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const dialog=page.getByRole('dialog',{name:'রসিদ'});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('প্রিন্টের কাগজ')).toHaveCount(0);
  const connect=dialog.getByRole('button',{name:'Bluetooth প্রিন্টার কানেক্ট করুন'});
  await expect(connect).toBeEnabled();
  // Two clicks before React commits state must open only one chooser.
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('.ble-controls button')]
      .find(el=>el.textContent?.includes('Bluetooth প্রিন্টার কানেক্ট করুন'));
    if(!button)throw Error('BLE connect button missing');
    button.click();button.click();
  });
  await expect(dialog.getByText('কানেক্টেড: Ozzyl QA BLE Printer')).toBeVisible();
  await dialog.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect(dialog.getByText(/প্রিন্টের ডেটা Bluetooth-এ পাঠানো হয়েছে/)).toBeVisible();

  const measure=()=>page.evaluate(()=>{
    const state=(window as Window & {__bleQa?:{packets:number[][];chooserCount:number;disconnects:number;connected:boolean}}).__bleQa!;
    const payload=state.packets.flat();
    const headers:number[]=[];
    for(let i=0;i<payload.length-8;i++){
      if(payload[i]===0x1d&&payload[i+1]===0x76&&payload[i+2]===0x30&&payload[i+3]===0){
        headers.push(payload[i+4]+256*payload[i+5]);
      }
    }
    return {bytes:payload.length,packets:state.packets.length,
      maxChunk:Math.max(...state.packets.map(x=>x.length)),
      startsWithReset:payload[0]===0x1b&&payload[1]===0x40,
      stripWidths:[...new Set(headers)],chooserCount:state.chooserCount,
      disconnects:state.disconnects,connected:state.connected};
  });
  const small=await measure();
  expect(small.chooserCount).toBe(1);
  expect(small.stripWidths).toEqual([48]);
  expect(small.startsWithReset).toBe(true);
  expect(small.maxChunk).toBeLessThanOrEqual(20);
  expect(small.bytes).toBeGreaterThan(1500);

  // Rapid print clicks must enqueue one more receipt, not two overlapping streams.
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('.ble-controls button')]
      .find(el=>el.textContent?.includes('Bluetooth-এ প্রিন্ট করুন'));
    if(!button)throw Error('BLE receipt print button missing');
    button.click();button.click();
  });
  const resetCount=()=>page.evaluate(()=>{
    const state=(window as Window & {__bleQa?:{packets:number[][]}}).__bleQa!;
    return state.packets.filter(packet=>packet.length===2&&packet[0]===0x1b&&packet[1]===0x40).length;
  });
  await expect.poll(resetCount).toBe(2); // first receipt + exactly one manual reprint
  await expect(dialog.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'})).toBeEnabled();
  expect(await resetCount()).toBe(2);

  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS80');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await page.locator('.tablepanel').getByRole('button',{name:'রসিদ'}).first().click();
  await dialog.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect(dialog.getByText(/প্রিন্টের ডেটা Bluetooth-এ পাঠানো হয়েছে/)).toBeVisible();
  const large=await measure();
  expect(large.stripWidths).toContain(72);
  expect(large.bytes).toBeGreaterThan(small.bytes);
  expect(large.chooserCount).toBe(1); // no extra pairing required
  await dialog.getByRole('button',{name:'ডিসকানেক্ট'}).click();
  await expect(dialog.getByText('প্রিন্টার কানেক্ট করা নেই')).toBeVisible();
  const final=await measure();
  expect(final.disconnects).toBe(1);
  expect(final.connected).toBe(false);
  // Reconnection and reprint are explicit; no job is sent automatically on reconnect.
  const sentBeforeReconnect=await resetCount();
  await dialog.getByRole('button',{name:'Bluetooth প্রিন্টার কানেক্ট করুন'}).click();
  await expect(dialog.getByText('কানেক্টেড: Ozzyl QA BLE Printer')).toBeVisible();
  expect(await resetCount()).toBe(sentBeforeReconnect);
  await dialog.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect(dialog.getByText(/প্রিন্টের ডেটা Bluetooth-এ পাঠানো হয়েছে/)).toBeVisible();
  await expect.poll(resetCount).toBe(sentBeforeReconnect+1);
  const recovered=await measure();
  expect(recovered.chooserCount).toBe(2); // original connect + explicit reconnect

  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('প্রিন্টারের ধরন',{exact:true}).selectOption('PAGE');
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('A5');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'আমার আজকের হিসাব'}).click();
  await page.locator('.tablepanel').getByRole('button',{name:'রসিদ'}).first().click();
  await expect(dialog.getByRole('region',{name:'Bluetooth POS প্রিন্টার'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'প্রিন্ট / PDF'})).toBeVisible();
});

test('mock Bluetooth packet failure stops sending and requires manual action',async({page})=>{
  // Codec and transport unit tests cover packing; this test validates failure semantics without touching real hardware.
  const url='/signup#signup';
  await page.addInitScript(()=>{
    const state={sent:0};
    (window as Window & {__failQa?:typeof state}).__failQa=state;
    const device={name:'Faulty QA Printer',id:'qa-fail',gatt:{
      connected:false,
      async connect(){this.connected=true;return {getPrimaryService:async()=>({
        getCharacteristics:async()=>[{uuid:'ffe1',properties:{write:true,writeWithoutResponse:false},
          writeValueWithResponse:async (_data:BufferSource)=>{state.sent++;if(state.sent===5)throw Error('Simulated disconnect');}
        }]
      })};},
      disconnect(){this.connected=false;}
    }};
    Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{requestDevice:async()=>device}});
  });
  const tag=randomUUID().replaceAll('-','').slice(0,10),email='blefail-'+tag+'@example.invalid';
  await page.goto(url);
  await page.getByLabel('নাম',{exact:true}).fill('BLE QA');
  await page.getByLabel('দোকানের নাম').fill('Fail QA '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('qa-ble-fault-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'দোকান ও বিল ডিজাইন'}).click();
  await page.getByLabel('কাগজের মাপ',{exact:true}).selectOption('POS58');
  await page.getByRole('button',{name:'ডিফল্ট হিসেবে সেভ করুন'}).click();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'নতুন বিল'}).click();
  await page.getByLabel('পণ্যের নাম').fill('Fault QA Item');
  await page.getByLabel('দাম').fill('25');
  await page.getByLabel('গ্রাহকের নাম').fill('Bluetooth Failure Buyer');
  await page.getByLabel('গ্রাহকের মোবাইল নম্বর').fill(['017','83276495'].join(''));
  await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
  const dialog=page.getByRole('dialog',{name:'রসিদ'});
  await dialog.getByRole('button',{name:'Bluetooth প্রিন্টার কানেক্ট করুন'}).click();
  await expect(dialog.getByText('কানেক্টেড: Faulty QA Printer')).toBeVisible();
  await dialog.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect(dialog.getByRole('alert')).toContainText('আংশিক রসিদ');
  const sent=await page.evaluate(()=>(window as Window&{__failQa?:{sent:number}}).__failQa!.sent);
  expect(sent).toBe(5); // no automatic resend or duplicate receipt
});
