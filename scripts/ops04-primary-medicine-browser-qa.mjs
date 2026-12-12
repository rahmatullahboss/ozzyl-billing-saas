/** Local mobile browser QA: actual shared Web components, synthetic mocked API only. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const dir=await mkdtemp(join(tmpdir(),'ops04-evidence-browser-'));
let server,browser;const shop='44444444-4444-4444-8444-444444444444';
try{
 await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {LanguageProvider} from './web/i18n.tsx';import {MedicineMasterLookup} from './web/pharmacy/MedicineMasterLookup.tsx';createRoot(document.getElementById('root')).render(<LanguageProvider><MedicineMasterLookup shopId="${shop}"/></LanguageProvider>);`,loader:'tsx',resolveDir:process.cwd()},
  bundle:true,jsx:'automatic',outfile:join(dir,'fixture.js'),platform:'browser',logLevel:'silent'});
 const html='<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}input,select,button{font:inherit}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>';
 server=createServer(async(req,res)=>{try{if(req.url==='/'){res.setHeader('content-type','text/html');res.end(html);}
  else if(['/fixture.js','/fixture.css'].includes(req.url)){res.setHeader('content-type',req.url.endsWith('.js')?'text/javascript':'text/css');res.end(await readFile(join(dir,req.url.slice(1))));}
  else{res.statusCode=404;res.end();}}catch{res.statusCode=500;res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:chromium.executablePath()});
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 let stored=null,posted=0,externalCalls=0,lookupRequests=0;
 await page.route('**/api/shops/**/pharmacy/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  const reply=(json,status=200)=>route.fulfill({status,json});
  if(url.pathname.endsWith('/medicine-evidence')&&req.method()==='POST'){
   posted++;const v=req.postDataJSON();
   assert.equal(v.brandName,'PrimaryQA');assert.equal(v.mrpMinor,'1250');assert.equal(v.priceBasis,'PACK');assert.equal(v.independentPrimaryEvidence,true);
   stored={id:'private-qa',source:'SHOP_EVIDENCE',sourceKey:'private-qa',brandName:v.brandName,genericName:v.genericName,strength:v.strength,dosageForm:v.dosageForm,manufacturer:v.manufacturer,packSize:v.packSize,mrpMinor:v.mrpMinor,priceBasis:v.priceBasis,sourceVerified:false,evidenceReference:v.evidenceReference,referenceUpdatedAt:new Date().toISOString()};
   return reply({id:stored.id,brandName:stored.brandName,genericName:stored.genericName,ownerAttested:true,sourceVerified:false,globalPublished:false,saleAllowed:false,replayed:false},201);
  }
  if(!url.pathname.endsWith('/medicines'))return reply({},404);
  lookupRequests++;const q=url.searchParams.get('q'),external=url.searchParams.get('external')==='1';
  if(external)externalCalls++;
  const hit=stored&&q.toLowerCase()===stored.brandName.toLowerCase()?[stored]:[];
  return reply({medicines:[],shopEvidence:hit,externalCandidates:[],catalogHasData:false,evidenceCaptureAvailable:true,saleAllowed:false,
   fallbackStatus:hit.length?'not_needed':q==='ExternalQA'?(external?'searched':'available'):'disabled'});
 });
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 const search=page.getByRole('searchbox',{name:'Medicine name'});await search.fill('PrimaryQA');
 await page.getByRole('link',{name:'Search DGDA registered medicines'}).waitFor();
 assert.equal(externalCalls,0);assert.equal(await page.getByRole('link',{name:'Search DGDA registered medicines'}).getAttribute('href'),'https://adr.dgdagov.info/medicines');
 await page.getByText('Add one medicine from primary evidence',{exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Save shop reference'}).isDisabled(),true);
 for(const [label,value] of [['Generic name','Generic QA'],['Strength','500 mg'],['Dosage form','Tablet'],['Manufacturer','Synthetic Ltd'],['Pack size','10 tablets'],['Evidence reference (barcode/package/document)','SYNTHETIC-PACK-01'],['Printed MRP (BDT, if known)','12.50']])await page.getByLabel(label,{exact:true}).fill(value);
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Save shop reference'}).click();
 await page.getByText('Shop reference saved.',{exact:true}).waitFor();
 await page.getByText('PrimaryQA 500 mg Tablet',{exact:true}).waitFor();
 assert.equal(posted,1);assert.equal(externalCalls,0);
 assert.equal(await page.getByText('Shop reference',{exact:true}).count(),1);
 assert.equal(await page.getByText('Owner-attested primary evidence — not independently verified.',{exact:true}).count(),1);
 assert.equal(await page.getByText('Add one medicine from primary evidence',{exact:true}).count(),0);
 console.log('PASS mobile local miss, verified form, exact minor units and saved readback');
 await page.reload();await page.getByRole('searchbox',{name:'Medicine name'}).fill('PrimaryQA');
 await page.getByText('PrimaryQA 500 mg Tablet',{exact:true}).waitFor();assert.equal(externalCalls,0);assert.equal(posted,1);
 await page.getByRole('searchbox',{name:'Medicine name'}).fill('ExternalQA');
 await page.getByRole('button',{name:'Search authorized external source'}).waitFor();assert.equal(externalCalls,0);
 await page.getByRole('button',{name:'Search authorized external source'}).click();
 await page.getByText('No candidates were returned by the authorized external source.',{exact:true}).waitFor();assert.equal(externalCalls,1);
 await page.getByRole('searchbox',{name:'Medicine name'}).fill('PrimaryQA');
 await page.getByText('PrimaryQA 500 mg Tablet',{exact:true}).waitFor();assert.equal(externalCalls,1);assert.ok(lookupRequests>=5);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 console.log('PASS mobile reload, local reuse, explicit external miss and no stale external search');
 console.log('OPS04_PRIMARY_MEDICINE_BROWSER_QA 2/2 PASS');
}finally{await browser?.close();await new Promise(r=>server?server.close(r):r());await rm(dir,{recursive:true,force:true});}
