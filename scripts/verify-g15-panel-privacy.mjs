/** Browser-level regression for G15 cross-actor React state isolation. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const source=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {G15OfflineDraftPanel} from './web/commerce/G15OfflineDraftPanel.tsx';
const a={shopId:'11111111-1111-4111-8111-111111111111',actorId:'33333333-3333-4333-8333-333333333333'};
const b={shopId:'22222222-2222-4222-8222-222222222222',actorId:'44444444-4444-4444-8444-444444444444'};
const opA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const opB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const make=(who,identity)=>({
 version:1,operationId:who==='A'?opA:opB,shopId:identity.shopId,actorId:identity.actorId,
 revision:1,createdAt:'2026-11-15T12:00:00Z',updatedAt:'2026-11-15T12:00:00Z',
 lines:[{rowId:'66666666-6666-4666-8666-666666666666',productId:'55555555-5555-4555-8555-555555555555',quantity:'2',unitCode:'PCS'}],
 state:'UNSYNCED'
});
const heldEditor={rows:[{id:'66666666-6666-4666-8666-666666666666',
 productId:'55555555-5555-4555-8555-555555555555',description:'Demo rice',quantity:'2',price:'125.00'}],
 customer:{name:'',phone:'',address:''},discountMode:'NONE',discountValue:'',method:'CASH'};
let current='A',slowA=false,slowReview=false,wrongListForA=false,revision=0;
const fake={
 list:()=>new Promise(resolve=>{
   const who=current,delay=who==='A'&&slowA?200:0;
   const actual=who==='A'&&wrongListForA?'B':who;
   setTimeout(()=>resolve([make(actual,actual==='A'?a:b)]),delay);
 }),
 prepareReview:async id=>{
   if(slowReview)await new Promise(resolve=>setTimeout(resolve,200));
   return {operationId:id,localRevision:1,reviewToken:'token',issues:[],blocking:false,
     editor:heldEditor,postingAllowed:false,requiresFreshCheckoutQuote:true};
 },
 discard:async()=>undefined
};
const root=createRoot(document.querySelector('#app'));
window.__slowReview=flag=>{slowReview=flag;};
window.__wrongListForA=flag=>{wrongListForA=flag;};
window.__notifyDraftSaved=()=>{revision++;window.__switchUser(current);};
window.__switchUser=(who,slow=false)=>{
 current=who;slowA=slow;
 root.render(<G15OfflineDraftPanel coordinator={fake} refreshRevision={revision}
    identity={who==='A'?a:b} catalog={null} catalogStale={true}
    online={true} language="en"/>);
};
window.__switchUser('A');
`;
const built=await build({stdin:{contents:source,resolveDir:process.cwd(),
  sourcefile:'g15-test-harness.tsx',loader:'tsx'},bundle:true,
  platform:'browser',format:'iife',write:false,loader:{'.css':'empty'},logLevel:'silent'});
const bundle=built.outputFiles[0].text;
const server=createServer((req,res)=>{
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  res.end('<!doctype html><html><body><div id="app"></div></body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({headless:true,
    executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.addScriptTag({content:bundle});
  await page.getByText('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').waitFor();
  await page.getByRole('button',{name:'Review'}).click();
  await page.locator('aside.g15-review').waitFor();
  await page.evaluate(()=>window.__switchUser('B'));
  await page.getByText('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').waitFor();
  assert.equal(await page.getByText('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').count(),0);
  assert.equal(await page.locator('aside.g15-review').count(),0);
  await page.evaluate(()=>window.__switchUser('A',true));
  await page.waitForTimeout(40);
  await page.evaluate(()=>window.__switchUser('B'));
  await page.waitForTimeout(240);
  assert.equal(await page.getByText('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').count(),0);
  assert.equal(await page.getByText('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').count(),1);
  // An A action finishing after A→B→A must never resurrect the old review.
  await page.evaluate(()=>window.__switchUser('A'));
  await page.getByText('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').waitFor();
  await page.evaluate(()=>window.__slowReview(true));
  await page.getByRole('button',{name:'Review'}).click();
  await page.evaluate(()=>window.__switchUser('B'));
  await page.getByText('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').waitFor();
  await page.evaluate(()=>window.__switchUser('A'));
  await page.waitForTimeout(240);
  assert.equal(await page.locator('aside.g15-review').count(),0);
  // Even a mistakenly bound coordinator returning B while A is selected cannot leak B.
  await page.evaluate(()=>window.__wrongListForA(true));
  await page.evaluate(()=>window.__switchUser('B'));
  await page.getByText('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').waitFor();
  await page.evaluate(()=>window.__switchUser('A'));
  await page.waitForTimeout(80);
  assert.equal(await page.getByText('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb').count(),0);
  await page.evaluate(()=>window.__wrongListForA(false));
  await page.evaluate(()=>window.__notifyDraftSaved());
  await page.getByText('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').waitFor();
  console.log('G15 Chromium React account-switch/review-clear/stale-response/scope and same-page refresh: 7/7 PASS');
}finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
