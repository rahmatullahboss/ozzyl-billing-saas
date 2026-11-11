import {test,expect} from '@playwright/test';

/**
 * Isolated, signup-free controller test. Does not create a shop, session, sale,
 * invoice, payment, printer pairing, or database row. The BLE device is mocked.
 * This remains runnable while authenticated account writes are fail-closed.
 */
test('public-page BLE receipt control: same-tick single-flight, reconnect and no auto retry',async({page})=>{
  test.setTimeout(60_000);
  await page.addInitScript(()=>{
    const state={
      chooserCount:0,disconnects:0,packets:[] as number[][],
      failAfter:null as number|null
    };
    (window as Window & {__bleSingleFlight?:typeof state}).__bleSingleFlight=state;
    const characteristic={
      uuid:'0000ffe1-0000-1000-8000-00805f9b34fb',
      properties:{write:true,writeWithoutResponse:false},
      async writeValueWithResponse(data:BufferSource){
        if(state.failAfter!==null&&state.packets.length>=state.failAfter)
          throw Error('Synthetic BLE packet loss');
        const bytes=data instanceof ArrayBuffer
          ?new Uint8Array(data):new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
        state.packets.push(Array.from(bytes));
      }
    };
    const device={
      id:'qa-synthetic-ble',name:'QA Mock Thermal Printer',
      gatt:{connected:false,
        async connect(){this.connected=true;return {
          async getPrimaryService(uuid:string){
            if(uuid!=='0000ffe0-0000-1000-8000-00805f9b34fb')
              throw Error('No mocked service');
            return {async getCharacteristics(){return [characteristic];}};
          }
        };},
        disconnect(){this.connected=false;state.disconnects++;}
      }
    };
    Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{
      requestDevice:async()=>{state.chooserCount++;return device;}
    }});
  });
  await page.goto('/');
  await page.evaluate(async()=>{
    const moduleUrl='/__qa__/ble-singleflight-harness.tsx';
    const {mountSyntheticBleReceiptController}=await import(/* @vite-ignore */ moduleUrl);
    mountSyntheticBleReceiptController();
  });
  const panel=page.getByRole('region',{name:'Bluetooth POS প্রিন্টার'});
  await expect(panel).toBeVisible();
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('#issue11-ble-controller-harness button')]
      .find(el=>el.textContent?.includes('Bluetooth প্রিন্টার কানেক্ট করুন'));
    if(!button)throw Error('Missing BLE chooser');
    button.click();button.click();
  });
  await expect(panel.getByText('কানেক্টেড: QA Mock Thermal Printer')).toBeVisible();
  const read=()=>page.evaluate(()=>{
    const state=(window as Window & {
      __bleSingleFlight?:{chooserCount:number;disconnects:number;packets:number[][];failAfter:number|null}
    }).__bleSingleFlight!;
    return {
      chooserCount:state.chooserCount,disconnects:state.disconnects,
      sent:state.packets.length,
      resetCount:state.packets.filter(p=>p.length===2&&p[0]===27&&p[1]===64).length
    };
  });
  expect((await read()).chooserCount).toBe(1);
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll<HTMLButtonElement>('#issue11-ble-controller-harness button')]
      .find(el=>el.textContent?.includes('Bluetooth-এ প্রিন্ট করুন'));
    if(!button)throw Error('Missing BLE print');
    button.click();button.click();
  });
  await expect.poll(async()=>(await read()).resetCount).toBe(1);
  await expect(panel.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'})).toBeEnabled();
  expect((await read()).resetCount).toBe(1);
  await panel.getByRole('button',{name:'ডিসকানেক্ট'}).click();
  await expect(panel.getByText('প্রিন্টার কানেক্ট করা নেই')).toBeVisible();
  const beforeReconnect=await read();
  expect(beforeReconnect.disconnects).toBe(1);
  await panel.getByRole('button',{name:'Bluetooth প্রিন্টার কানেক্ট করুন'}).click();
  await expect(panel.getByText('কানেক্টেড: QA Mock Thermal Printer')).toBeVisible();
  expect((await read()).resetCount).toBe(beforeReconnect.resetCount);
  await panel.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect.poll(async()=>(await read()).resetCount).toBe(2);
  await expect(panel.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'})).toBeEnabled();
  expect((await read()).chooserCount).toBe(2);
  const afterReconnect=await read();
  await page.evaluate((stop)=>{
    (window as Window & {__bleSingleFlight?:{failAfter:number|null}}).__bleSingleFlight!.failAfter=stop;
  },afterReconnect.sent+5);
  await panel.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'}).click();
  await expect(panel.getByRole('alert')).toContainText('আংশিক রসিদ');
  const afterFailure=await read();
  expect(afterFailure.sent).toBe(afterReconnect.sent+5);
  await expect(panel.getByRole('button',{name:'Bluetooth-এ প্রিন্ট করুন'})).toBeEnabled();
  expect((await read()).sent).toBe(afterFailure.sent); // no unattended retry
});
