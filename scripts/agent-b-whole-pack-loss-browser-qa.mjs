/** Shared browser picker verification; mocked HTTP, no native device certification. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',tr='22222222-2222-4222-8222-222222222222',line='33333333-3333-4333-8333-333333333333',root='44444444-4444-4444-8444-444444444444',old='55555555-5555-4555-8555-555555555555',members=['66666666-6666-4666-8666-666666666666','77777777-7777-4777-8777-777777777777'];
const pack={id:root,serialNumber:root,packKind:'BOX',memberIds:members,lossAllowed:true};
const unsupported={...pack,id:old,serialNumber:old,lossAllowed:false};
const src=`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {G16TransferSerialPicker} from './web/retail/G16TransferSerialPicker.tsx';function App(){const [s,setS]=useState<string[]>([]);return <><G16TransferSerialPicker shopId="${shop}" transferId="${tr}" lineId="${line}" revision="3" lane="lost" options={[${JSON.stringify(unsupported)}]} selected={s} expected={2} disabled={false} onChange={setS}/><output data-testid="picked">{JSON.stringify(s)}</output></>;}createRoot(document.getElementById('root')!).render(<App/>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),url='http://127.0.0.1:51811';
 await page.route(url+'/**',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
  assert.ok(u.pathname.endsWith('/serial-scan'));assert.equal(u.searchParams.get('lane'),'forward');assert.equal(u.searchParams.get('expectedRevision'),'3');
  return route.fulfill({json:{transferId:tr,lineId:line,revision:'3',lane:'forward',units:u.searchParams.get('serialNumber')===root?[pack]:[unsupported]}});
 });
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const scan=page.getByLabel('Scan / IMEI / pack ID');
 await scan.waitFor();assert.equal(await page.locator('select option').count(),0);
 await scan.fill(old);await scan.press('Enter');await page.getByRole('alert').waitFor();
 assert.equal(await page.getByTestId('picked').textContent(),'[]');
 await scan.fill(root);await scan.press('Enter');
 await page.waitForFunction(expected=>document.querySelector('[data-testid="picked"]')?.textContent===expected,JSON.stringify(members));
 assert.equal(await page.locator('select option').count(),1);
 assert.equal(await page.getByRole('button',{name:'Add exact serial'}).isDisabled(),true);
 console.log('WHOLE_PACK_LOSS_PICKER_CHROMIUM PASS capability-gated exact whole group and no over-selection');
}finally{await browser.close();}
