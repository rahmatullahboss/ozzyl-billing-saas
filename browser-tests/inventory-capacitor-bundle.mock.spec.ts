/** Chromium check of the actual Capacitor bundled web assets; synthetic API only.
 * Not native WebView/emulator/hardware certification. No network or real account. */
import {test,expect} from '@playwright/test';
import {existsSync,readFileSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';

const root=resolve('android/app/src/main/assets/public');
const shop='11111111-1111-4111-8111-111111111111';
const product='22222222-2222-4222-8222-222222222222';
const mime:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
for(const width of [390,1280])test('bundled catalog honors authenticated feature readback at '+width,async({page})=>{
  expect(existsSync(resolve(root,'index.html'))).toBe(true);
  let access={g07:true,g08:true},failed=false;
  await page.setViewportSize({width,height:844});
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!=='http://127.0.0.1:5248')return route.abort();
    const path=url.pathname,send=(json:unknown,status=200)=>route.fulfill({status,json});
    if(path.startsWith('/api/')){
      if(req.method()!=='GET')return send({code:'UNEXPECTED_WRITE'},405);
      if(path==='/api/me')return send({user:{id:'11111111-1111-4111-8111-111111111112',name:'QA Owner',email:'qa@example.invalid',hasPassword:true,googleConnected:false},shops:[{id:shop,name:'QA Shop',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
      if(path.endsWith('/inventory/pilot-modules'))return failed?send({code:'UNAVAILABLE'},503):send(access);
      if(path.endsWith('/products'))return send({products:[{id:product,name:'QA Stock Product',sku:'QA-001',active:true,trackStock:true,stockOnHand:10,reservedPieces:0,availablePieces:10,unitPriceMinor:1000,costPriceMinor:500,unitCode:'PCS',barcodeCode:'QA-001'}],hasMore:false,totalCount:1,activeCount:1,trackedCount:1,matchingCount:1});
      if(path.endsWith('/retail/categories'))return send({categories:[]});
      if(path.endsWith('/storefront/settings'))return send({autoPublish:false,enabled:false});
      if(path.endsWith('/walk-in-policy'))return send({enabled:false});
      if(path.endsWith('/commerce/capabilities'))return send({schemaReady:true,capabilities:[]});
      if(path.endsWith('/onboarding/business-focus'))return send({focus:'GENERAL',version:0,advisoryOnly:true});
      return send({code:'FIXTURE_NOT_DEFINED'},404);
    }
    const file=path==='/'||path.startsWith('/app/')?resolve(root,'index.html'):resolve(root,'.'+path);
    if(!file.startsWith(root+sep)||!existsSync(file))return route.fulfill({status:404,body:''});
    return route.fulfill({status:200,contentType:mime[extname(file)]??'application/octet-stream',body:readFileSync(file)});
  });
  await page.goto('http://127.0.0.1:5248/app/catalog');
  const g07=page.getByRole('button',{name:/^স্টক গণনা$|^Cycle Count$/});
  const g08=page.getByRole('button',{name:/সাইজ \/ রঙের ভ্যারিয়েন্ট|Manage Size \/ Color Variants/});
  await expect(g07).toBeVisible();
  await expect(g08).toBeVisible();
  access={g07:false,g08:true};
  await page.reload();
  await expect(g08).toBeVisible();
  await expect(g07).toHaveCount(0);
  access={g07:true,g08:false};
  await page.reload();
  await expect(g07).toBeVisible();
  await expect(g08).toHaveCount(0);
  failed=true;
  await page.reload();
  await expect(page.getByText('QA Stock Product',{exact:true}).first()).toBeVisible();
  await expect(g07).toHaveCount(0);
  await expect(g08).toHaveCount(0);
});
