/**
 * G16 focused Chromium/Web and Capacitor-responsive UI smoke, synthetic
 * mocked requests. This does NOT certify live Fastify or native Android.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const shop='11111111-1111-4111-8111-111111111111';
const branchA='22222222-2222-4222-8222-222222222222';
const branchB='33333333-3333-4333-8333-333333333333';
const from='44444444-4444-4444-8444-444444444444';
const to='55555555-5555-4555-8555-555555555555';
const quarantine='66666666-6666-4666-8666-666666666666';
const transfer='77777777-7777-4777-8777-777777777777';
const line='88888888-8888-4888-8888-888888888888';
const product='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
// Loopback is a trustworthy context; Crypto.randomUUID is intentionally used
// for real idempotency keys in the browser, including Capacitor WebView.
const fakeUrl='http://127.0.0.1:51688';
const apiPrefix='/api/shops/'+shop;
const bundle=await build({
  entryPoints:['scripts/g16-ui-harness.tsx'],bundle:true,write:false,
  platform:'browser',format:'iife',loader:{'.css':'empty'},
  target:'chrome120',logLevel:'silent'
});
const js=bundle.outputFiles[0]?.text;
if(!js)throw Error('G16_CHROMIUM_BUNDLE_MISSING');
const css=await readFile('web/retail/g16-branch-workspace.css','utf8');
const calls=[];
let quarantinePosts=0,disposalPosts=0;
const returns={
  branches:{branches:[
    {id:branchA,code:'A',name:'Main branch',active:true,revision:'1'},
    {id:branchB,code:'B',name:'Second branch',active:true,revision:'1'}
  ]},
  locations:{locations:[
    {id:from,branchId:branchA,code:'A-SALE',name:'Sales floor',kind:'SALEABLE',active:true},
    {id:to,branchId:branchB,code:'B-SALE',name:'Second floor',kind:'SALEABLE',active:true},
    {id:quarantine,branchId:branchB,code:'B-Q',name:'Quarantine',kind:'QUARANTINE',active:true}
  ]},
  transfers:{transfers:[{
    id:transfer,status:'REQUESTED',revision:'1',
    sourceCode:'A-SALE',destinationCode:'B-SALE',inTransitBase:'0',
    requestedAt:'2026-11-17T06:00:00Z'
  }]},
  detail:{transfer:{id:transfer,status:'REQUESTED',revision:'1',reason:'Synthetic test'},
    lines:[{id:line,productId:product,unitCode:'PCS',inTransitBase:0,
      progress:{requestedBase:5,approvedBase:0,dispatchedBase:0,
        acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:0}}],
    events:[]},
  grants:{grants:[{userId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',active:true,revision:'4'}]},
  emptyGrants:{grants:[]},
  stock:{stock:[{productId:product,productName:'Test product',
    physicalBase:'20',reservedBase:'2',availableBase:'18',revision:'7'}]},
  reconcile:{productName:'Test product',unitCode:'PCS',authorityMode:'ACTIVE',epoch:'1',
    balanced:false,issues:['ORIGINAL_MOVEMENT_MISMATCH'],globalPhysicalBase:'22',globalReservedBase:'2',
    originalMovementBase:'21',locationPhysicalBase:'20',locationReservedBase:'2',inTransitBase:'2',
    claimedBase:'2',originalReservedBase:'2',reservationMismatchCount:'0',transferMismatchCount:'0',orphanTransferEventCount:'0',
    locations:[{locationId:from,locationName:'Sales floor',kind:'SALEABLE',physicalBase:'20',reservedBase:'2',
      eventPhysicalBase:'20',eventReservedBase:'2',claimedBase:'2',balanced:true}]},
  quarantineHistory:{available:true,disposalAvailable:true,events:[{id:line,productId:product,sourceLocationId:to,destinationLocationId:quarantine,action:'HOLD_EXPIRY',quantityBase:'2',remainingBase:'2',inspectionEvidence:'Synthetic original expired hold',recordedAt:'2026-11-17T06:00:00Z'}]},
  report:{authority:{mode:'ACTIVE',certified:true},
    stockByKind:[{kind:'SALEABLE',physicalBase:'20',reservedBase:'2',availableBase:'18'}],
    transfers:{openCount:'1',outboundInTransitBase:'0',inboundInTransitBase:'0'},
    finance:{issuedMinor:'1000',collectedMinor:'900',refundedMinor:'0',
      cashDrawerCollectedMinor:'500'},
    unapportionedHistory:{historicInvoices:'3',historicCollections:'3',historicRefunds:'0'}}
};
const browser=await chromium.launch({channel:'chrome',headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage']});
let passed=0;
async function test(name,fn){await fn();console.log('G16 Chromium PASS',++passed,name);}
async function makePage(role='owner',viewport={width:1280,height:800}){
  const page=await browser.newPage({viewport});
  page.on('pageerror',e=>{calls.push({error:e.message});});
  await page.route(fakeUrl+'/**',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(path==='/')return route.fulfill({
      status:200,contentType:'text/html',
      body:'<!doctype html><html lang="bn"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'
    });
    if(!path.startsWith(apiPrefix))return route.fulfill({status:404,body:'not found'});
    calls.push({method:req.method(),url:path,key:req.headers()['idempotency-key']??null,
      payload:req.postDataJSON?.()??null});
    if(req.method()==='POST'&&path.endsWith('/inventory-quarantine')){
      quarantinePosts++;
      if(quarantinePosts===1)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'QA_LOST_ACK'})});
      const body=req.postDataJSON();
      if(body.action==='DISPOSE'){
        disposalPosts++;
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({eventId:transfer,action:body.action,quantityBase:body.quantityBase,...(disposalPosts>1?{stockMovementId:transfer,valuationStatus:'REVIEW_REQUIRED',moneyPosted:false}:{})})});
      }
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({eventId:transfer,action:body.action,quantityBase:body.quantityBase})});
    }
    if(req.method()!=='GET'){
      return route.fulfill({status:200,contentType:'application/json',
        body:JSON.stringify({branchId:branchA,status:'APPROVED',revision:2})});
    }
    const answer=path.endsWith('/branches')?returns.branches
      :path.endsWith('/inventory-locations')?returns.locations
      :path.endsWith('/inventory-transfers')?returns.transfers
      :path.endsWith('/inventory-transfers/'+transfer)?returns.detail
      :path.endsWith('/branches/'+branchA+'/grants')?returns.grants
      :path.endsWith('/branches/'+branchB+'/grants')?returns.emptyGrants
      :path.endsWith('/stock')?returns.stock
      :path.endsWith('/branch-summary')?returns.report
      :path.endsWith('/inventory-reconciliation/'+product)?returns.reconcile
      :path.endsWith('/inventory-quarantine')?returns.quarantineHistory:null;
    return route.fulfill({status:answer?200:404,
      contentType:'application/json',body:JSON.stringify(answer??{code:'NOT_MOCKED'})});
  });
  await page.goto(fakeUrl+'/?role='+role);
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:js});
  await page.getByRole('heading',{name:'শাখা ও গুদাম ব্যবস্থাপনা'}).waitFor();
  await page.getByRole('heading',{name:'স্টক লোকেশন'}).waitFor();
  return page;
}
try{
  const owner=await makePage();
  await test('desktop owner location, stock, financial attribution and history',async()=>{
    await owner.getByText('Test product').first().waitFor();
    await owner.getByText('পূর্ববর্তী শাখা-অজ্ঞাত রেকর্ড:').waitFor();
    await owner.getByRole('heading',{name:'নতুন শাখা'}).waitFor();
    await owner.getByRole('heading',{name:'ক্যাশিয়ার অ্যাক্সেস'}).waitFor();
  });
  await test('create branch sends idempotent JSON and stays on common React page',async()=>{
    const form=owner.locator('form').filter({has:owner.getByRole('heading',{name:'নতুন শাখা'})});
    await form.getByRole('textbox',{name:'কোড'}).fill('NEW');
    await form.getByRole('textbox',{name:'নাম'}).fill('Test new branch');
    await form.getByRole('button',{name:'শাখা তৈরি'}).click();
    await owner.getByRole('status',{name:''}).first().waitFor().catch(()=>{});
    assert.ok(calls.some(call=>call.method==='POST'&&
      call.url.endsWith('/branches')&&/^[a-f0-9]{32}$/i.test(call.key??'')),JSON.stringify(calls));
  });
  await test('owner approval includes expected revision and idempotency',async()=>{
    await owner.getByRole('button',{name:'অনুমোদন দিন'}).click();
    await owner.waitForTimeout(150);
    assert.ok(calls.some(call=>call.method==='POST'&&
      call.url.endsWith('/approve')&&call.payload?.expectedRevision===1
      &&call.payload?.lines?.[0]?.approvedBase===5));
  });
  await test('owner grant/revoke reads authoritative revision; never requires manual input',async()=>{
    const form=owner.locator('form').filter({has:owner.getByRole('heading',{name:'ক্যাশিয়ার অ্যাক্সেস'})});
    await form.getByRole('combobox',{name:'ক্যাশিয়ার'}).selectOption('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    await form.getByText('Grant revision: 4 (স্বয়ংক্রিয়)').waitFor();
    assert.equal(await form.getByRole('textbox',{name:'বর্তমান grant revision'}).count(),0);
    await form.getByRole('checkbox',{name:'অনুমতি সক্রিয়'}).uncheck();
    await form.getByRole('button',{name:'Grant / Revoke'}).click();
    assert.ok(calls.some(call=>call.method==='PUT' &&
      call.url.endsWith('/branches/'+branchA+'/grants/cccccccc-cccc-4ccc-8ccc-cccccccccccc') &&
      call.payload?.expectedRevision===4 && call.payload?.active===false &&
      /^[a-f0-9]{32}$/i.test(call.key??'')));
  });
  await test('owner reconciliation reads original movement mismatch without mutation',async()=>{
    const panel=owner.getByRole('region',{name:'Stock reconciliation'});
    await panel.getByRole('combobox',{name:'পণ্য নির্বাচন'}).selectOption(product);
    await panel.getByRole('button',{name:'স্টক মিলিয়ে দেখুন'}).click();
    await panel.getByText('Original stock movement অমিল').waitFor();
    assert.ok(calls.some(call=>call.method==='GET'&&call.url.endsWith('/inventory-reconciliation/'+product)));
    assert.equal(calls.filter(call=>call.url.includes('/inventory-reconciliation/')&&call.method!=='GET').length,0);
  });
  await test('owner quarantine filters same branch and submits observed revisions',async()=>{
    const panel=owner.getByRole('region',{name:'PCS quarantine management'});
    await panel.getByRole('combobox',{name:'কোয়ারেন্টাইন পণ্য'}).selectOption(product);
    await panel.getByRole('combobox',{name:'মূল স্টক লোকেশন'}).selectOption(from);
    assert.equal(await panel.getByRole('combobox',{name:'আটক স্টক লোকেশন'}).locator('option').count(),1);
    await panel.getByRole('combobox',{name:'মূল স্টক লোকেশন'}).selectOption(to);
    await panel.getByRole('combobox',{name:'আটক স্টক লোকেশন'}).selectOption(quarantine);
    await panel.getByRole('textbox',{name:'আটক / মুক্ত পরিমাণ'}).fill('2');
    await panel.getByRole('textbox',{name:'পরিদর্শনের প্রমাণ'}).fill('Synthetic physical damage inspection');
    await panel.getByRole('button',{name:'কোয়ারেন্টাইনে রাখুন'}).click();
    await panel.getByRole('button',{name:'একই অনুরোধ পুনরায় পাঠান'}).click();
    await panel.getByRole('status').waitFor();
    const posts=calls.filter(c=>c.method==='POST'&&c.url.endsWith('/inventory-quarantine'));
    assert.equal(posts.length,2);assert.equal(posts[0].key,posts[1].key);assert.deepEqual(posts[0].payload,posts[1].payload);
    assert.ok(calls.some(c=>c.method==='POST'&&c.url.endsWith('/inventory-quarantine')&&
      c.payload.sourceRevision===7&&c.payload.destinationRevision===7&&c.payload.quantityBase===2&&
      c.payload.sourceLocationId===to&&c.payload.destinationLocationId===quarantine&&/^[a-f0-9]{32}$/.test(c.key)));
  });
  await test('owner disposal requires explicit confirmation and retries missing original movement receipt',async()=>{
    const panel=owner.getByRole('region',{name:'PCS quarantine management'});
    await panel.getByRole('combobox',{name:'কোয়ারেন্টাইন কার্যক্রম'}).selectOption('DISPOSE');
    await panel.getByRole('combobox',{name:'মূল hold নির্বাচন'}).selectOption('HOLD_EXPIRY:'+line+':'+product);
    await panel.getByRole('textbox',{name:'আটক / মুক্ত পরিমাণ'}).fill('1');
    await panel.getByRole('textbox',{name:'পরিদর্শনের প্রমাণ'}).fill('Synthetic permanent physical disposal');
    const button=panel.getByRole('button',{name:'স্থায়ীভাবে স্টক বাতিল করুন'});
    assert.equal(await button.isDisabled(),true);
    await panel.getByRole('checkbox').check();await button.click();
    await panel.getByRole('button',{name:'একই অনুরোধ পুনরায় পাঠান'}).click();
    await panel.getByText(/Cost valuation review প্রয়োজন/).waitFor();
    const posts=calls.filter(c=>c.payload?.action==='DISPOSE');
    assert.equal(posts.length,2);assert.equal(posts[0].key,posts[1].key);assert.deepEqual(posts[0].payload,posts[1].payload);
    assert.equal(posts[0].payload.originHoldId,line);
    assert.equal(posts[0].payload.sourceLocationId,quarantine);assert.equal(posts[0].payload.destinationLocationId,quarantine);
  });
  await owner.close();
  const cashier=await makePage('cashier');
  await test('cashier cannot see owner-only branch create, grants or financial details',async()=>{
    await cashier.getByRole('heading',{name:'শাখা ও গুদাম ব্যবস্থাপনা'}).waitFor();
    assert.equal(await cashier.getByRole('region',{name:'Stock reconciliation'}).count(),0);
    assert.equal(await cashier.getByRole('region',{name:'PCS quarantine management'}).count(),0);
    assert.equal(await cashier.getByRole('heading',{name:'নতুন শাখা'}).count(),0);
    assert.equal(await cashier.getByRole('heading',{name:'ক্যাশিয়ার অ্যাক্সেস'}).count(),0);
    assert.equal(await cashier.getByText('বিল ইস্যু',{exact:true}).count(),0);
    assert.equal(await cashier.getByRole('button',{name:'অনুমোদন দিন'}).count(),0);
  });
  await cashier.close();
  const mobile=await makePage('owner',{width:390,height:844});
  await test('Capacitor-sized viewport has no horizontal root overflow',async()=>{
    await mobile.getByRole('heading',{name:'শাখা ও গুদাম ব্যবস্থাপনা'}).waitFor();
    const panel=mobile.getByRole('region',{name:'Stock reconciliation'});
    await panel.getByRole('combobox',{name:'পণ্য নির্বাচন'}).selectOption(product);
    await panel.getByRole('button',{name:'স্টক মিলিয়ে দেখুন'}).click();
    await panel.getByText('Original stock movement অমিল').waitFor();
    await mobile.getByRole('region',{name:'PCS quarantine management'}).waitFor();
    const dims=await mobile.evaluate(()=>({
      pageWidth:document.documentElement.scrollWidth,viewport:window.innerWidth
    }));
    assert.ok(dims.pageWidth<=dims.viewport+2,
      'root width '+dims.pageWidth+' > viewport '+dims.viewport);
    assert.equal(await mobile.getByRole('heading',{name:'স্টক লোকেশন'}).count(),1);
  });
  await mobile.close();
  assert.equal(calls.filter(c=>c.error).length,0,
    'React runtime errors: '+calls.filter(c=>c.error).map(c=>c.error).join('; '));
  console.log('G16 Chromium synthetic UI',passed,'/',passed,'PASS');
}finally{await browser.close();}
