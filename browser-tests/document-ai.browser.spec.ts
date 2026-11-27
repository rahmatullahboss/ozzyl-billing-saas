import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';
import {PNG} from 'pngjs';

let vite:ViteDevServer;
let base='';
const jobId='t'.repeat(32);
const shopId='11111111-1111-4111-8111-111111111111';
function photo(){
 const png=new PNG({width:400,height:200});
 png.data.fill(255);
 return PNG.sync.write(png);
}

test.beforeAll(async()=>{
 vite=await createServer({configFile:false,root:process.cwd(),server:{
  host:'127.0.0.1',port:0,strictPort:false
 }});
 await vite.listen();
 const address=vite.httpServer?.address() as AddressInfo;
 base='http://127.0.0.1:'+address.port;
});
test.afterAll(async()=>{await vite?.close();});

test('photo selection never uploads; OCR only edits the form after operator review + Apply',async({page})=>{
 let posted=0,polled=0;
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs',async route=>{
   posted++;
   expect(route.request().method()).toBe('POST');
   const body=route.request().postDataJSON() as {imageDataUrl:string};
   expect(body.imageDataUrl).toMatch(/^data:image\/webp;base64,/);
   await route.fulfill({status:202,contentType:'application/json',
     body:JSON.stringify({version:1,status:'processing',jobId})});
 });
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs/'+jobId,async route=>{
   polled++;
   await route.fulfill({status:200,contentType:'application/json',
    body:JSON.stringify({version:1,status:'ready',
     text:'Amount: BDT 75000.00\nReference: TEST-004821',
     suggestions:{amount:'75000.00',reference:'TEST-004821',unsafe:'reject'},
     reviewRequired:true,authoritative:false})});
 });
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/browser-tests/document-ai-harness.html');
 await expect(page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/})).toBeVisible();
 await expect(page.getByLabel('Form টাকার পরিমাণ')).toHaveValue('');
 await page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/}).click();
 await page.getByLabel('OCR document photo').setInputFiles({
    name:'synthetic.png',mimeType:'image/png',buffer:photo()
 });
 expect(posted).toBe(0);
 expect(polled).toBe(0);
 expect(await page.evaluate(()=>window.__businessSubmitted.length)).toBe(0);
 await page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'}).click();
 await expect(page.getByRole('status')).toContainText('OCR সম্পন্ন',{timeout:30000});
 expect(posted).toBe(1);
 expect(polled).toBe(1);
 await expect(page.getByLabel('OCR টাকার পরিমাণ')).toHaveValue('75000.00');
 await expect(page.getByLabel('OCR রেফারেন্স')).toHaveValue('TEST-004821');
 await expect(page.getByLabel('Form টাকার পরিমাণ')).toHaveValue('');
 expect(await page.evaluate(()=>window.__ocrApplied.length)).toBe(0);
 await page.getByLabel('OCR টাকার পরিমাণ').fill('75000.50');
 await page.getByRole('button',{name:'যাচাই করা তথ্য ফর্মে বসান'}).click();
 await expect(page.getByLabel('Form টাকার পরিমাণ')).toHaveValue('75000.50');
 await expect(page.getByLabel('Form রেফারেন্স')).toHaveValue('TEST-004821');
 expect(await page.evaluate(()=>window.__businessSubmitted.length)).toBe(0);
 expect(await page.evaluate(()=>window.__ocrApplied[0].unsafe)).toBeUndefined();
 await page.getByRole('button',{name:'মূল ফর্ম Save'}).click();
 expect(await page.evaluate(()=>window.__businessSubmitted.length)).toBe(1);
 expect(errors).toEqual([]);
});

test('untrusted authoritative response and failed OCR cannot apply business fields',async({page})=>{
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs',route=>route.fulfill({
  status:202,contentType:'application/json',body:JSON.stringify({version:1,status:'processing',jobId})
 }));
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs/'+jobId,route=>route.fulfill({
  status:200,contentType:'application/json',body:JSON.stringify({version:1,status:'ready',
   text:'Amount: 5000',suggestions:{amount:'5000'},reviewRequired:true,authoritative:true})
 }));
 await page.goto(base+'/browser-tests/document-ai-harness.html');
 await page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/}).click();
 await page.getByLabel('OCR document photo').setInputFiles({
  name:'test.png',mimeType:'image/png',buffer:photo()
 });
 await page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'}).click();
 await expect(page.getByRole('alert')).toContainText('OCR ফল যাচাই করা যায়নি',{timeout:30000});
 await expect(page.getByRole('button',{name:'যাচাই করা তথ্য ফর্মে বসান'})).toHaveCount(0);
 await expect(page.getByLabel('Form টাকার পরিমাণ')).toHaveValue('');
 expect(await page.evaluate(()=>window.__ocrApplied.length)).toBe(0);
});

test('five form variants expose a consistent opt-in control on narrow mobile widths',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(base+'/browser-tests/document-ai-harness.html');
 for(const kind of ['billing','catalog','supplier','expense','customer']){
  await page.getByLabel('OCR form kind').selectOption(kind);
  const button=page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/});
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const width=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
  expect(width.scroll).toBeLessThanOrEqual(width.client+1);
 }
 expect(await page.evaluate(()=>window.__ocrApplied.length)).toBe(0);
 expect(await page.evaluate(()=>window.__businessSubmitted.length)).toBe(0);
});


test('shop change purges a completed OCR draft without mounting a second scanner',async({page})=>{
 let uploads=0;
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs',route=>{
  uploads++;
  return route.fulfill({status:202,contentType:'application/json',
   body:JSON.stringify({version:1,status:'processing',jobId})});
 });
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs/'+jobId,route=>route.fulfill({
  status:200,contentType:'application/json',body:JSON.stringify({version:1,status:'ready',
   text:'Amount: BDT 1500.00',suggestions:{amount:'1500.00'},
   reviewRequired:true,authoritative:false})
 }));
 await page.goto(base+'/browser-tests/document-ai-harness.html');
 await page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/}).click();
 await page.getByLabel('OCR document photo').setInputFiles({
  name:'sample.png',mimeType:'image/png',buffer:photo()
 });
 await page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'}).click();
 await expect(page.getByLabel('OCR টাকার পরিমাণ')).toHaveValue('1500.00',{timeout:30000});
 expect(uploads).toBe(1);
 await page.getByLabel('OCR shop context').selectOption('22222222-2222-4222-8222-222222222222');
 await expect(page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/})).toHaveAttribute('aria-expanded','false');
 await expect(page.getByLabel('OCR টাকার পরিমাণ')).toHaveCount(0);
 await page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/}).click();
 await expect(page.getByLabel('OCR document photo')).toHaveValue('');
 await expect(page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'})).toBeDisabled();
 expect(await page.evaluate(()=>window.__ocrApplied.length)).toBe(0);
 expect(await page.evaluate(()=>window.__businessSubmitted.length)).toBe(0);
});

test('shop change aborts a pending OCR job before cross-shop result polling',async({page})=>{
 let posted=0,polled=0;
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs',route=>{
  posted++;
  return route.fulfill({status:202,contentType:'application/json',
   body:JSON.stringify({version:1,status:'processing',jobId})});
 });
 await page.route('**/api/shops/'+shopId+'/document-ai/jobs/'+jobId,route=>{
  polled++;
  return route.fulfill({status:200,contentType:'application/json',
   body:JSON.stringify({version:1,status:'ready',text:'Amount: BDT 777.00',
    suggestions:{amount:'777.00'},reviewRequired:true,authoritative:false})});
 });
 await page.goto(base+'/browser-tests/document-ai-harness.html');
 await page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/}).click();
 await page.getByLabel('OCR document photo').setInputFiles({
  name:'pending.png',mimeType:'image/png',buffer:photo()
 });
 await page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'}).click();
 await expect(page.getByRole('status')).toContainText('ছবির লেখা পড়া হচ্ছে',{timeout:15000});
 expect(posted).toBe(1);
 await page.getByLabel('OCR shop context').selectOption('22222222-2222-4222-8222-222222222222');
 await page.waitForTimeout(4700);
 expect(polled).toBe(0);
 await expect(page.getByLabel('Form টাকার পরিমাণ')).toHaveValue('');
 await expect(page.getByRole('button',{name:'যাচাই করা তথ্য ফর্মে বসান'})).toHaveCount(0);
 expect(await page.evaluate(()=>window.__ocrApplied.length)).toBe(0);
});
