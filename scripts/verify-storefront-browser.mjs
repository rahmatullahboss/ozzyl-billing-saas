/**
 * Public buyer journey browser QA without production data or external calls.
 * Starts only a local Vite dev server and mocks only the public store API.
 */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from '@playwright/test';

const server=net.createServer();
await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>resolve(undefined));
});
const address=server.address();
if(!address||typeof address==='string')throw Error('NO_LOCAL_PORT');
const port=address.port;
await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve(undefined)));
const origin='http://127.0.0.1:'+port;
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{
  cwd:process.cwd(),env:{...process.env,NODE_ENV:'test'},
  stdio:['ignore','pipe','pipe']
});
let logs='';
vite.stdout.on('data',b=>{logs+=String(b).slice(0,1500);});
vite.stderr.on('data',b=>{logs+=String(b).slice(0,1500);});
let browser;
try{
  let ready=false;
  for(let attempt=0;attempt<80;attempt++){
    if(vite.exitCode!==null)throw Error('LOCAL_VITE_EXITED: '+logs);
    try{const response=await fetch(origin+'/store/demo-qa-shop');if(response.ok){ready=true;break;}}
    catch{/* starting */}
    await sleep(125);
  }
  if(!ready)throw Error('LOCAL_VITE_NOT_READY: '+logs.slice(-900));
  const systemChrome=['/usr/bin/google-chrome','/usr/bin/chromium-browser','/opt/google/chrome/chrome'].find(existsSync);
  browser=await chromium.launch({headless:true,...(systemChrome?{executablePath:systemChrome}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  let submissions=0;
  let body=null;
  await page.route('**/api/storefront/demo-qa-shop?*',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shop:{id:'b0b83c5a-6935-4f87-990b-b68da8d1a582',slug:'demo-qa-shop',
        name:'QA Demo Store',phone:'01712345678',tagline:'একই পণ্য অনলাইনে',logoDataUrl:null},
      products:[{
        id:'08b55cc5-2b4e-4f5a-8e2e-adcb0935d8df',name:'QA Test Bag',
        sku:'QA-BAG-01',unitPriceMinor:149900,availablePieces:7,
        categoryName:'Bags',categoryId:null,imageUrl:null
      }],hasMore:false,page:1
    })});
  });
  await page.route('**/api/storefront/demo-qa-shop/orders',async route=>{
    submissions++;
    const request=route.request();
    body=request.postDataJSON();
    assert.equal(request.headers()['x-ozzyl-client'],'1');
    assert.ok(request.headers()['idempotency-key']);
    await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({
      reference:'2a64c745-5d54-41b4-80cd-34585072c60d',status:'REQUESTED',replayed:false
    })});
  });
  await page.goto(origin+'/store/demo-qa-shop',{waitUntil:'domcontentloaded'});
  await page.getByText('QA Demo Store').first().waitFor({timeout:10000});
  await page.getByText('QA Test Bag').waitFor({timeout:10000});
  await page.getByRole('button',{name:'কার্টে যোগ করুন'}).click();
  await page.locator('.oz-store-cart-launch').click();
  await page.getByRole('dialog',{name:'শপিং কার্ট'}).waitFor();
  await page.getByRole('button',{name:/অর্ডার অনুরোধ করুন/}).click();
  await page.getByRole('dialog',{name:'অর্ডার তথ্য'}).waitFor();
  await page.getByPlaceholder('সম্পূর্ণ নাম').fill('QA Browser Buyer');
  await page.getByPlaceholder('01XXXXXXXXX').fill('01712345678');
  await page.getByPlaceholder('বাড়ি, সড়ক, এলাকা, জেলা').fill('QA Barguna Road');
  await page.getByRole('button',{name:/অর্ডার রিকোয়েস্ট পাঠান/}).click();
  await page.getByText('আপনার অর্ডার অনুরোধ গ্রহণ করা হয়েছে').waitFor({timeout:10000});
  assert.equal(submissions,1);
  assert.deepEqual(body?.items,[{productId:'08b55cc5-2b4e-4f5a-8e2e-adcb0935d8df',quantity:1}]);
  assert.equal(body?.customer?.address,'QA Barguna Road');
  const horizontalOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  assert.ok(horizontalOverflow<=2,'Mobile storefront overflows width by '+horizontalOverflow+'px');
  await context.close();
  process.stdout.write('STOREFRONT_MOBILE_BROWSER_QA_PASS: public product, cart, COD checkout, receipt, responsive width\n');
}finally{
  if(browser)await browser.close().catch(()=>undefined);
  vite.kill('SIGTERM');
  await sleep(100);
  if(vite.exitCode===null)vite.kill('SIGKILL');
}
