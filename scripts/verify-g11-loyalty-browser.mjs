import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const port=58647;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port)],{
  cwd:process.cwd(),env:{...process.env,WEB_PORT:String(port),API_PORT:'1'},stdio:'ignore'
});
let browser;
const uuid='30000000-0000-4000-8000-000000000001';
const product='60000000-0000-4000-8000-000000000001';
let membership={customerId:uuid,tier:'SILVER',customerGroup:'RETAIL',
  pointsMultiplierBps:10000,tierDiscountBps:0};
const policy={enabled:true,earnUnitMinor:'10000',redeemMinorPerPoint:'100',
  referralBonusPoints:'10',referralMinInvoiceMinor:'10000',expiryDays:365};
const status={schemaPresent:true,managementEnabled:true,postingEnabled:true};
const history=[{kind:'EARN',pointsDelta:'100',invoiceId:null,
  recordedAt:'2026-11-12T10:00:00.000Z',expiresAt:'2027-11-12T10:00:00.000Z'}];
let updates=0,quotes=0;
function reply(route,obj,statusCode=200){
  return route.fulfill({status:statusCode,contentType:'application/json',body:JSON.stringify(obj)});
}
try{
  for(let i=0;i<50;i++){
    try{const r=await fetch('http://127.0.0.1:'+port+'/qa-g11-loyalty.html');
      if(r.ok)break;}catch{}
    if(i===49)throw Error('Agent09-L isolated Vite QA server did not boot');
    await delay(200);
  }
  browser=await chromium.launch({executablePath:process.env.G11_LOYALTY_CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
  for(const width of [390,768,1280]){
    const page=await browser.newPage({viewport:{width,height:880}});
    page.on('pageerror',error=>{throw error;});
    await page.route('**/api/**',async route=>{
      const url=new URL(route.request().url());
      const pathname=url.pathname;
      const method=route.request().method();
      if(pathname.endsWith('/loyalty/status'))return reply(route,status);
      if(pathname.endsWith('/loyalty/benefits/'+uuid))return reply(route,{
        membership,policy:{enabled:true,redeemMinorPerPoint:'100'},
        availablePoints:'80',debtPoints:'0'});
      if(pathname.endsWith('/loyalty/customers/'+uuid)){
        if(method==='PUT'){
          const body=route.request().postDataJSON();
          membership={...membership,...body};updates++;
          return reply(route,{membership});
        }
        return reply(route,{membership,policy,
          balance:{availablePoints:'80',debtPoints:'0',expiredUnpostedPoints:'0'},
          history,referralCode:'REFERRA2A3B4'});
      }
      if(pathname.endsWith('/loyalty/policy')){
        if(method==='PUT')Object.assign(policy,route.request().postDataJSON());
        return reply(route,{policy});
      }
      if(pathname.endsWith('/loyalty/prices/quote')){
        quotes++;
        return reply(route,{lines:[{
          productId:product,listUnitPriceMinor:'20000',appliedUnitPriceMinor:'18000',
          pricingMode:'TIER',tier:'GOLD',customerGroup:'RETAIL'
        }]});
      }
      if(pathname.endsWith('/loyalty/prices')){
        if(method==='PUT')return reply(route,{rule:route.request().postDataJSON()});
        return reply(route,{rules:[]});
      }
      if(pathname.endsWith('/products'))return reply(route,{
        products:[{id:product,name:'Synthetic product',unitPriceMinor:20000,active:true}]
      });
      return reply(route,{message:'Unmocked URL'},404);
    });
    await page.goto('http://127.0.0.1:'+port+'/qa-g11-loyalty.html',{
      waitUntil:'networkidle',timeout:15000});
    await page.getByTestId('g11-loyalty-panel').waitFor({timeout:15000});
    assert.equal((await page.getByTestId('g11-points-balance').innerText()).trim(),'80');
    if(width===390){
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      assert.equal(overflow,false,'390px mobile horizontal overflow');
      await page.getByTestId('g11-loyalty-panel').locator('select').first().selectOption('GOLD');
      await page.getByTestId('g11-loyalty-panel').locator('button[type="submit"]').click();
      await page.getByTestId('g11-loyalty-panel').getByRole('status').waitFor({timeout:10000});
      assert.equal(membership.tier,'GOLD');
      await page.getByLabel('Loyalty pricing mode').selectOption('TIER');
      await page.getByTestId('g11-loyalty-checkout').locator('button.secondary').click();
      await page.getByTestId('loyalty-qa-prices').getByText(/appliedUnitPriceMinor/).waitFor({timeout:10000});
      assert.equal(quotes,1);
      await page.getByLabel('Loyalty pricing mode').selectOption('POINTS');
      await page.getByLabel('Redeem loyalty points').fill('5');
      await page.waitForFunction(()=>document.querySelector('[data-testid="loyalty-qa-discount"]')?.textContent==='500');
      await page.getByLabel('Manual discount active').check();
      assert.equal(await page.getByLabel('Loyalty pricing mode').isDisabled(),true);
    }
    await page.close();
  }
  assert.equal(updates,1);
  console.log(JSON.stringify({status:'G11_LOYALTY_BROWSER_PASS',viewports:[390,768,1280],
    ownerUpdates:updates,pricingQuotes:quotes,pointsDiscountMinor:500,
    client:'Chromium Playwright mocked isolated QA',realHardware:false,liveApi:false}));
}finally{
  if(browser)await browser.close();
  server.kill('SIGTERM');
}
