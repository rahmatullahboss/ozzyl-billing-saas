/**
 * Local isolated Chromium: original return owner-signed EMI intent component.
 * All transport is mocked; actual authenticated PG18 proof is in
 * agent2-active-g16-exchange-boundary-pg18-qa.ts.
 */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const uuid=n=>'33333333-3333-4333-8333-'+String(n).padStart(12,'0');
const shop=uuid(1),activeInvoice=uuid(2),noPlanInvoice=uuid(3),
  failedInvoice=uuid(4),plan=uuid(5);
const src=`import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReturnEmiApproval} from './web/retail/ReturnEmiApproval.tsx';
function Harness(){
 const [invoice,setInvoice]=useState('${activeInvoice}');
 const [credit,setCredit]=useState(5000);
 const [selection,setSelection]=useState(undefined);
 return <main>
  <button id="whole" onClick={()=>setCredit(8000)}>Full credit</button>
  <button id="other" onClick={()=>setInvoice('${noPlanInvoice}')}>No EMI invoice</button>
  <button id="failed" onClick={()=>setInvoice('${failedInvoice}')}>Unavailable EMI invoice</button>
  <output data-testid="selection">{JSON.stringify(selection??null)}</output>
  <ReturnEmiApproval open={true} shopId="${shop}" invoiceId={invoice}
    creditMinor={credit} refundMinor={0} disabled={false} language="en"
    onChange={setSelection}/>
 </main>;
}
createRoot(document.getElementById('root')).render(<Harness/>);`;
const bundle=await build({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',
  loader:{'.css':'empty'},logLevel:'silent'});
const browser=await chromium.launch({channel:'chrome',headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(8000);
  let requests=0;
  const url='http://127.0.0.1:51841';
  await page.route(url+'/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'});
    if(path.endsWith('/return-emi')){
      requests++;
      if(path.includes(failedInvoice))
        return route.fulfill({status:503,json:{code:'EMI_HISTORY_UNAVAILABLE',message:'Original owner history unavailable'}});
      if(path.includes(noPlanInvoice))
        return route.fulfill({json:{schemaReady:true,active:false}});
      assert.ok(path.includes(activeInvoice));
      return route.fulfill({json:{schemaReady:true,active:true,
        planId:plan,revisionNo:1,remainingDueMinor:8000,effectiveStatus:'ACTIVE',
        terms:{frequency:'MONTHLY',firstDueOn:'2026-12-25',installmentCount:3}}});
    }
    throw Error('Unexpected browser request: '+path);
  });
  await page.goto(url);
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const selection=async()=>JSON.parse(await page.getByTestId('selection').innerText());
  await page.getByText(/Estimated due after return:/).waitFor();
  assert.match(await page.locator('body').innerText(),/30\.00/);
  assert.equal((await selection()).ready,false);
  await page.getByLabel('First due date').fill('2027-01-15');
  await page.getByLabel('Reason for signed EMI change').fill('Owner approves original due after physical return');
  await page.getByRole('checkbox',{name:/As owner/}).check();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid="selection"]').textContent).ready===true);
  let s=await selection();
  assert.equal(s.active,true);
  assert.equal(s.intent.action,'RESCHEDULE');
  assert.equal(s.intent.planId,plan);
  assert.equal(s.intent.expectedRevision,1);
  assert.equal(s.intent.ownerConfirmed,true);
  assert.equal(s.intent.expectedRemainingDueMinor,3000);
  assert.deepEqual(s.intent.terms,{frequency:'MONTHLY',firstDueOn:'2027-01-15',
    installmentCount:3,reason:'Owner approves original due after physical return'});

  // Changing the verified return credit invalidates an earlier signature.
  await page.locator('#whole').click();
  await page.getByText(/Estimated due after return:/).waitFor();
  assert.match(await page.locator('body').innerText(),/0\.00/);
  assert.equal((await selection()).ready,false);
  assert.equal(await page.getByRole('checkbox',{name:/As owner/}).isChecked(),false);
  await page.getByRole('checkbox',{name:/As owner/}).check();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid="selection"]').textContent).ready===true);
  s=await selection();
  assert.equal(s.intent.action,'CANCEL');
  assert.equal(s.intent.expectedRemainingDueMinor,0);
  assert.equal(s.intent.reason,'Owner approves original due after physical return');
  assert.equal(s.intent.expectedRevision,1);

  // No active original plan must not fabricate one.
  await page.locator('#other').click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('[data-testid="selection"]').textContent)?.active===false&&
    JSON.parse(document.querySelector('[data-testid="selection"]').textContent)?.ready===true);
  s=await selection();
  assert.equal(s.intent,undefined);
  assert.equal(await page.getByText(/Original EMI revision and owner authorization/).count(),0);

  // A failed owner-plan read fails closed, never posts without the signature.
  await page.locator('#failed').click();
  await page.getByRole('alert').waitFor();
  s=await selection();
  assert.equal(s.ready,false);
  assert.ok(s.error);
  assert.equal(requests,3);
  console.log('AGENT2_ORIGINAL_RETURN_EMI_CHROMIUM 4/4 PASS: owner signed partial/full, invalidated stale approval, no-plan, failed-read');
}finally{await browser.close();}
