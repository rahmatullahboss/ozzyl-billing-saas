/** Scoped responsive Web/Capacitor shared-component QA. No backend or native device claims. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
const shop='11111111-1111-4111-8111-111111111111',loc='22222222-2222-4222-8222-222222222222',tr='33333333-3333-4333-8333-333333333333',line='44444444-4444-4444-8444-444444444444',unit='55555555-5555-4555-8555-555555555555',origin='66666666-6666-4666-8666-666666666666';
const src=`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {G16TransferSerialPicker} from './web/retail/G16TransferSerialPicker.tsx';import {G16NonstockSerials} from './web/retail/G16NonstockSerials.tsx';import {G16SerialInspection} from './web/retail/G16SerialInspection.tsx';import {LanguageProvider} from './web/i18n.tsx';function App(){const [s,setS]=useState<string[]>([]);return <LanguageProvider><G16TransferSerialPicker shopId="${shop}" transferId="${tr}" lineId="${line}" revision="2" lane="dispatch" options={[]} selected={s} expected={2} disabled={false} onChange={setS}/><G16NonstockSerials shopId="${shop}" locationId="${loc}"/><G16SerialInspection shopId="${shop}" source={{id:"${loc}",branchId:"branch",name:"Quarantine",kind:"QUARANTINE",active:true}} locations={[]} onReleased={async()=>{}}/></LanguageProvider>}createRoot(document.getElementById('root')!).render(<App/>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});let physical='UNVERIFIED_LOCATION',posts=0,stockDisposed=false;const url='http://127.0.0.1:51689';
 await page.route(url+'/**',async route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.pathname==='/')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
   if(u.pathname.endsWith('/serial-scan')){
    assert.equal(u.searchParams.get('expectedRevision'),'2');assert.equal(u.searchParams.get('lineId'),line);
    return route.fulfill({json:{transferId:tr,lineId:line,revision:'2',lane:'dispatch',units:u.searchParams.get('serialNumber')==='OUTSIDE-LIST'?[{id:unit,serialNumber:'OUTSIDE-LIST'}]:[]}});
   }
   if(u.pathname.endsWith('/quarantined-serials'))return route.fulfill({json:{enabled:true,disposalAvailable:true,units:stockDisposed?[]:[{id:unit,productId:line,serialNumber:'STOCKED-SERIAL',expectedTransferId:origin,stockRevision:'8'}]}});
   if(u.pathname.endsWith('/dispose-serial')){
     const b=request.postDataJSON();assert.equal(b.unitId,unit);assert.equal(b.productId,line);assert.equal(b.stockRevision,8);assert.equal(b.confirmed,true);assert.ok(request.headers()['idempotency-key']);stockDisposed=true;
     return route.fulfill({json:{eventId:origin,serialUnitId:unit,stockMovementId:tr,action:'DISPOSE',quantityBase:1,moneyPosted:false,valuationStatus:'REVIEW_REQUIRED'}});
   }
   if(u.pathname.endsWith('/nonstock-serials')){
    if(request.method()==='GET')return route.fulfill({json:{enabled:true,units:u.searchParams.has('serialNumber')?[{id:unit,serialNumber:'DAMAGED-SERIAL',originalReturnEventId:origin,physicalStatus:physical,verifiedLocationId:physical==='UNVERIFIED_LOCATION'?null:loc}]:[]}});
    const b=request.postDataJSON();assert.equal(b.unitId,unit);assert.equal(b.originalReturnEventId,origin);assert.equal(b.confirmed,true);
    assert.ok(request.headers()['idempotency-key']);posts++;assert.equal(b.action,physical==='UNVERIFIED_LOCATION'?'HOLD':'DISPOSE');physical=b.action==='HOLD'?'HELD':'DISPOSED';
    return route.fulfill({json:{eventId:origin,unitId:unit,originalReturnEventId:origin,locationId:loc,action:b.action,globalStockChanged:false,moneyChanged:false}});
   }
   return route.fulfill({status:404,body:'unknown route'});
 });
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const scan=page.locator('.g16-serial-picker input');await scan.fill('OUTSIDE-LIST');await scan.press('Enter');
 await page.waitForFunction(()=>document.querySelector('.g16-serial-picker select')?.selectedOptions.length===1);
 await scan.fill('OUTSIDE-LIST');await scan.press('Enter');await page.getByText('Serial already selected').waitFor();
 const section=page.getByRole('region',{name:'Nonstock serial custody'});
 await section.locator('input').first().fill('DAMAGED-SERIAL');
 await section.locator('input').first().press('Enter');await section.locator('select').locator('option[value="'+unit+'"]').waitFor({state:'attached'});
 for(let i=0;i<2;i++){
   await section.locator('input[required]').fill('Evidence receipt '+i);
   await section.locator('textarea').fill('Physical inspection confirms exact item identity');
   await section.locator('input[type=checkbox]').check();
   await section.locator('button[type=submit]').click();
   await page.waitForFunction((expected)=>document.querySelector('[aria-label="Nonstock serial custody"] select option:checked')?.textContent.includes(expected),i===0?'HELD':'DISPOSED');
 }
 assert.equal(posts,2);
 const stocked=page.getByRole('region',{name:'Serial quarantine inspection'});
 await stocked.locator('input').first().fill('STOCKED-SERIAL');await stocked.locator('input').first().press('Enter');
 await stocked.locator('select').first().locator('option:checked').filter({hasText:'STOCKED-SERIAL'}).waitFor({state:'attached'});
 await stocked.locator('select').nth(1).selectOption('dispose');
 await stocked.locator('textarea').fill('Physical completed disposal evidence 001');
 assert.equal(await stocked.getByRole('button',{name:'Confirm permanent disposal'}).isDisabled(),true);
 await stocked.locator('input[type=checkbox]').check();await stocked.getByRole('button',{name:'Confirm permanent disposal'}).click();
 await stocked.getByText('স্টক ১ কমেছে',{exact:false}).waitFor();
 assert.equal(stockDisposed,true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),true);
 console.log('AGENT_B_SERIAL_CUSTODY_CHROMIUM PASS exact scan + duplicate + physical hold/disposal + mobile width');
 await page.close();
}finally{await browser.close();}
